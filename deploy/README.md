# Deployment assets for markdowntopdf.cn

The design and verification history are in
[`docs/deployment-plan.md`](../docs/deployment-plan.md).

## Files

| File | Installed on the server as |
|---|---|
| `nginx/markdowntopdf.cn.conf` | `/etc/nginx/markdowntopdf.cn.conf`, included inside `http {}` |
| `systemd/markdowntopdf.service` | `/etc/systemd/system/markdowntopdf.service` |
| `backend.env.example` | template for `/etc/markdowntopdf/backend.env` (never commit the real file) |
| `release.sh` | run from the local checkout to publish a release |

Facts that matter when changing these files:

- The existing `/etc/nginx/nginx.conf` has no `include /etc/nginx/conf.d/*.conf`.
  Do not add a blanket include: existing files in `conf.d` would add a conflicting
  `default_server` and a second `daoyuly.cn` vhost. The vhost is explicitly
  included as `/etc/nginx/markdowntopdf.cn.conf`.
- `https://markdowntopdf.cn` is canonical. HTTP and HTTPS `www` redirect there.
- The frontend is served from `/work/markdowntopdf.cn/current/dist`; the same
  release's FastAPI backend runs from `/work/markdowntopdf.cn/current/backend`.
- Uvicorn only binds `127.0.0.1:8000`. Nginx proxies `/api/` and `/health`.
- `/etc/letsencrypt/live/markdowntopdf.cn/` must contain a certificate covering
  both `markdowntopdf.cn` and `www.markdowntopdf.cn`.
- The Nginx 1.20 MIME table has no wasm entry; the vhost adds
  `application/wasm` for built `.wasm` assets.

## Publish a release

Commit and push first. Then, from the repository root on the local machine:

```bash
deploy/release.sh
```

`release.sh` runs `npm ci` and `npm run build`, uploads a new immutable directory
under `releases/`, backs up SQLite if it exists, syncs the locked Python
dependencies, atomically switches `current`, restarts the systemd service, and
waits for `/health`. It never changes Nginx or certificates.

After a future Nginx/config change, always run `nginx -t` before
`systemctl reload nginx`. Keep a timestamped copy of `/etc/nginx/nginx.conf`
before editing it.

## Rollback a release

Pick the previous directory under `/work/markdowntopdf.cn/releases/`, atomically
point `current` at it, then `systemctl restart markdowntopdf.service`. Verify
`curl -fsS http://127.0.0.1:8000/health`. Only restore a SQLite backup if the
bad release changed the schema or data; a code-only rollback should not replace
new user data.
