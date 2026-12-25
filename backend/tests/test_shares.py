from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient

from app import main
from app.api import shares

DATA = bytes(range(128))
HEADERS = {"Content-Type": "application/octet-stream"}


@pytest.fixture
def client(monkeypatch, tmp_path):
    # This store is independent of the user/document database.
    monkeypatch.setattr(main, "create_tables", lambda: None)
    monkeypatch.setattr(shares.settings, "share_dir", str(tmp_path / "snapshots"))
    with TestClient(main.app) as browser:
        yield browser


def upload(client, days="7", data=DATA):
    return client.post("/api/shares?days=" + days, headers=HEADERS, content=data)


@pytest.mark.parametrize("days", [1, 7, 30])
def test_lifecycle(client, days, monkeypatch):
    monkeypatch.setattr(shares, "now_ms", lambda: 1234)
    result = upload(client, str(days))
    assert result.status_code == 201
    assert result.headers["cache-control"] == "no-store"
    body = result.json()
    assert shares.ID.fullmatch(body["id"])
    assert body["expiresAt"] == 1234 + days * shares.DAY_MS
    token = body["deleteToken"]
    path = "/api/shares/" + body["id"]
    store = main.app.state.shares
    assert token.encode() not in store.database.read_bytes()
    assert store.path(body["id"]).read_bytes() == DATA
    assert client.delete(path).status_code == 403
    assert (
        client.delete(path, headers={"Authorization": "Bearer wrong"}).status_code
        == 403
    )
    for _ in range(2):
        copy = client.get(path)
        assert copy.content == DATA
        assert copy.headers["content-type"] == "application/octet-stream"
        assert copy.headers["cache-control"] == "no-store"
        assert copy.headers["x-content-type-options"] == "nosniff"
    assert (
        client.delete(path, headers={"Authorization": "Bearer " + token}).status_code
        == 204
    )
    assert not store.path(body["id"]).exists()
    missing = client.get(path)
    assert missing.status_code == 404
    assert missing.headers["cache-control"] == "no-store"


def test_expiry_and_cleanup(client, monkeypatch):
    monkeypatch.setattr(shares, "now_ms", lambda: 1000)
    expired = upload(client, "1").json()["id"]
    live = upload(client).json()["id"]
    store = main.app.state.shares
    orphan = store.path("f" * 32)
    orphan.write_bytes(DATA)
    monkeypatch.setattr(shares, "now_ms", lambda: 1000 + shares.DAY_MS)
    assert client.get("/api/shares/" + expired).status_code == 404
    store.sweep()
    assert not orphan.exists()
    assert not store.path(expired).exists()
    assert client.get("/api/shares/" + live).content == DATA


def test_input_validation(client):
    for days in ("0", "2", "365", "-1", "abc"):
        assert upload(client, days).status_code == 400
    assert client.post("/api/shares", json={}).status_code == 415
    assert client.get("/api/shares/metadata.sqlite").status_code == 404
    assert upload(client, data=b"x" * 28).status_code == 400
    assert upload(client, data=b"x" * (shares.MAX_BYTES + 1)).status_code == 413
    assert upload(client, data=b"x" * shares.MAX_BYTES).status_code == 201


def test_rate_limit(client, monkeypatch):
    monkeypatch.setattr(shares, "monotonic", lambda: 60)
    for _ in range(10):
        assert upload(client).status_code == 201
    assert upload(client).status_code == 429
    monkeypatch.setattr(shares, "monotonic", lambda: 120)
    assert upload(client).status_code == 201


def test_concurrent_storage_limit(client, monkeypatch):
    monkeypatch.setattr(shares.settings, "share_storage_limit", len(DATA))
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(upload, [client, client]))
    assert sorted(r.status_code for r in results) == [201, 507]
    assert len(list(main.app.state.shares.directory.glob("*.bin"))) == 1


def test_restart_and_default_directory(monkeypatch, tmp_path):
    monkeypatch.setattr(main, "create_tables", lambda: None)
    monkeypatch.setattr(shares.settings, "share_dir", "")
    monkeypatch.setattr(shares.settings, "database_url", f"sqlite:///{tmp_path}/app.db")
    assert shares.storage_dir() == tmp_path / "shares"
    with TestClient(main.app) as first:
        result = upload(first).json()
    with TestClient(main.app) as second:
        path = "/api/shares/" + result["id"]
        assert second.get(path).content == DATA
        headers = {"Authorization": "Bearer " + result["deleteToken"]}
        assert second.delete(path, headers=headers).status_code == 204
