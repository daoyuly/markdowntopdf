"""Anonymous, immutable client-encrypted document snapshots."""

import asyncio
import hashlib
import logging
import re
import secrets
import sqlite3
from contextlib import asynccontextmanager, closing
from pathlib import Path
from time import monotonic, time

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy.engine import make_url
from starlette.concurrency import run_in_threadpool

from app.config import settings

router = APIRouter(prefix="/shares", tags=["分享副本"])
HEADERS = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
MAX_BYTES = 5 * 1024 * 1024 + 28  # ciphertext plus AES-GCM IV and tag
DAY_MS = 86_400_000
ID = re.compile(r"[0-9a-f]{32}")


def storage_dir() -> Path:
    if settings.share_dir:
        return Path(settings.share_dir)
    # Production uses an absolute SQLite path under the writable state dir.
    # Never put local snapshots inside the release script's backend/ tree.
    url = make_url(settings.database_url)
    if (
        url.get_backend_name() == "sqlite"
        and url.database
        and Path(url.database).is_absolute()
    ):
        return Path(url.database).parent / "shares"
    return Path.home() / ".local" / "share" / "markdowntopdf" / "shares"


def now_ms():
    return int(time() * 1000)


def error(status: int, detail: str):
    return JSONResponse({"error": detail}, status_code=status, headers=HEADERS)


class ShareStore:
    def __init__(self, directory: Path):
        self.directory = directory
        directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.database = directory / "metadata.sqlite"
        with closing(sqlite3.connect(self.database)) as db:
            db.execute("""CREATE TABLE IF NOT EXISTS shares (
                id TEXT PRIMARY KEY, deletion_hash BLOB NOT NULL,
                expires_at INTEGER NOT NULL, size INTEGER NOT NULL
            )""")
        self.window = 0
        self.requests = {}

    def allow_upload(self, address: str):
        # Called on the event loop, before buffering any request bytes.
        minute = int(monotonic() // 60)
        if minute != self.window:
            self.requests.clear()
            self.window = minute
        if len(self.requests) >= 4096 or self.requests.get(address, 0) >= 10:
            return False
        self.requests[address] = self.requests.get(address, 0) + 1
        return True

    def path(self, share_id):
        return self.directory / (share_id + ".bin")

    def sweep(self):
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute("BEGIN IMMEDIATE")
            db.execute("DELETE FROM shares WHERE expires_at <= ?", (now_ms(),))
            live = {row[0] for row in db.execute("SELECT id FROM shares")}
            # Also remove incomplete uploads left by an interrupted process.
            for file in self.directory.glob("*.bin"):
                if ID.fullmatch(file.stem) and file.stem not in live:
                    file.unlink(missing_ok=True)

    def create(self, data, days):
        share_id = secrets.token_hex(16)
        token = secrets.token_urlsafe(32)
        expires_at = now_ms() + days * DAY_MS
        with closing(sqlite3.connect(self.database)) as db, db:
            # Serialize quota checks, file creation and cleanup across workers.
            db.execute("BEGIN IMMEDIATE")
            count, used = db.execute(
                "SELECT count(*), coalesce(sum(size), 0) FROM shares"
            ).fetchone()
            if count >= 50_000 or used + len(data) > settings.share_storage_limit:
                return error(507, "share_storage_full")
            db.execute(
                "INSERT INTO shares VALUES (?, ?, ?, ?)",
                (
                    share_id,
                    hashlib.sha256(token.encode()).digest(),
                    expires_at,
                    len(data),
                ),
            )
            with self.path(share_id).open("xb") as file:
                file.write(data)
        return JSONResponse(
            {"id": share_id, "deleteToken": token, "expiresAt": expires_at},
            status_code=201,
            headers=HEADERS,
        )

    def access(self, share_id: str, authorization=None):
        if not ID.fullmatch(share_id):
            return error(404, "share_not_found")
        with closing(sqlite3.connect(self.database)) as db, db:
            if authorization is not None:
                db.execute("BEGIN IMMEDIATE")
            row = db.execute(
                "SELECT deletion_hash FROM shares WHERE id = ? AND expires_at > ?",
                (share_id, now_ms()),
            ).fetchone()
            if not row:
                return error(404, "share_not_found")
            path = self.path(share_id)
            if authorization is not None:
                scheme, _, token = authorization.partition(" ")
                digest = hashlib.sha256(token.encode()).digest()
                if scheme.lower() != "bearer" or not secrets.compare_digest(
                    digest, row[0]
                ):
                    return error(403, "invalid_delete_token")
                db.execute("DELETE FROM shares WHERE id = ?", (share_id,))
                path.unlink(missing_ok=True)
                return Response(status_code=204, headers=HEADERS)
            try:
                payload = path.read_bytes()
            except FileNotFoundError:
                return error(404, "share_not_found")
            return Response(
                payload, media_type="application/octet-stream", headers=HEADERS
            )


@asynccontextmanager
async def share_lifespan(app):
    store = ShareStore(storage_dir())
    app.state.shares = store

    async def cleanup():
        while True:
            try:
                await run_in_threadpool(store.sweep)
            except (OSError, sqlite3.Error):
                logging.exception("Share cleanup failed")
            await asyncio.sleep(3600)

    task = asyncio.create_task(cleanup())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


@router.post("", status_code=201)
async def create_share(request: Request, days: str = "7"):
    store = request.app.state.shares
    if days not in ("1", "7", "30"):
        return error(400, "invalid_expiration")
    if (
        request.headers.get("content-type", "").partition(";")[0].strip().lower()
        != "application/octet-stream"
    ):
        return error(415, "expected_binary_snapshot")
    if not store.allow_upload(request.client.host if request.client else "unknown"):
        return error(429, "too_many_shares")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            return error(413, "snapshot_too_large")
        data.extend(chunk)
    if len(data) <= 28:
        return error(400, "empty_snapshot")
    return await run_in_threadpool(store.create, data, int(days))


@router.get("/{share_id}")
def read_share(request: Request, share_id: str):
    return request.app.state.shares.access(share_id)


@router.delete("/{share_id}", status_code=204)
def delete_share(request: Request, share_id: str):
    return request.app.state.shares.access(
        share_id, request.headers.get("authorization", "")
    )
