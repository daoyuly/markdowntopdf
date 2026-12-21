#!/usr/bin/env bash
#
# Publish a new frontend + backend release to the Alibaba Cloud host.
# Requirements: clean committed worktree, npm, SSH root access, tar.
#
# Usage: deploy/release.sh [release-id]
#   DEPLOY_HOST=root@8.147.135.17 deploy/release.sh
#
set -euo pipefail

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
host="${DEPLOY_HOST:-root@8.147.135.17}"
remote_root="${REMOTE_ROOT:-/work/markdowntopdf.cn}"
release_id="${1:-$(date -u +%Y%m%dT%H%M%SZ)}"
remote_venv="/opt/markdowntopdf/venv"
remote_uv="/root/.local/bin/uv"
remote_uv_cache="/tmp/markdowntopdf-uv-cache"
db_path="/var/lib/markdowntopdf/app.db"
backup_dir="/var/backups/markdowntopdf"

if [[ ! "$release_id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
    echo "release-id may only contain letters, digits, dot, underscore and hyphen" >&2
    exit 1
fi

if [ -n "$(git -C "$repo_dir" status --porcelain)" ]; then
    echo "Refusing to publish: commit or stash all local changes first." >&2
    exit 1
fi

cd "$repo_dir/web"
npm ci
npm run build
if grep -Raq 'localhost:8000' dist; then
    echo "Refusing to publish: dist still contains localhost:8000." >&2
    exit 1
fi

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage/backend" "$stage/dist"

rsync -a \
    --exclude='.venv' \
    --exclude='.pytest_cache' \
    --exclude='__pycache__' \
    --exclude='*.pyc' \
    --exclude='.env' \
    --exclude='*.db' \
    "$repo_dir/backend/" "$stage/backend/"
cp -R "$repo_dir/web/dist/." "$stage/dist/"
git -C "$repo_dir" rev-parse HEAD > "$stage/REVISION"
if command -v xattr >/dev/null 2>&1; then
    xattr -cr "$stage"
fi

remote_release="$remote_root/releases/$release_id"
ssh "$host" "set -euo pipefail; test ! -e '$remote_release'; mkdir -p '$remote_release'"
COPYFILE_DISABLE=1 tar -C "$stage" -czf - . | ssh "$host" "tar -xzf - -C '$remote_release'"

# The new release stays isolated until its dependencies are installed. The
# symlink is the single version pointer shared by Nginx and systemd.
ssh "$host" "bash -s" <<REMOTE
set -euo pipefail
cd '$remote_release/backend'
chown -R root:root '$remote_release'
chmod -R a+rX '$remote_release'

if [ -f '$db_path' ]; then
    install -d -m 700 '$backup_dir'
    sqlite3 '$db_path' ".backup '$backup_dir/app-$release_id.db'"
    chmod 600 '$backup_dir/app-$release_id.db'
fi

UV_PROJECT_ENVIRONMENT='$remote_venv' UV_CACHE_DIR='$remote_uv_cache' '$remote_uv' sync --frozen --no-dev --no-install-project --quiet
if [ -f '$db_path' ]; then chmod 600 '$db_path'; fi

rm -f '$remote_root/current.next'
ln -s '$remote_release' '$remote_root/current.next'
mv -Tf '$remote_root/current.next' '$remote_root/current'

systemctl restart markdowntopdf.service
for attempt in \$(seq 1 20); do
    if curl -fsS --max-time 2 http://127.0.0.1:8000/health >/dev/null; then
        echo "Release $release_id is live."
        exit 0
    fi
    sleep 1
done

echo "Health check failed for release $release_id; inspect the service before retrying." >&2
journalctl -u markdowntopdf.service -n 60 --no-pager >&2 || true
exit 1
REMOTE
