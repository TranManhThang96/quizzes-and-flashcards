#!/usr/bin/env bash
# Run Playwright against a production build with the service worker enabled.
# The dev server does not register a service worker, so e2e/offline.spec.ts
# needs `vite preview`. The API must already be running with
# QUIZZ_APP_ORIGIN=http://127.0.0.1:8088 (make api).
#
#   E2E_ADMIN_USER=... E2E_ADMIN_PASSWORD=... scripts/e2e-local.sh [playwright args]
set -euo pipefail

: "${E2E_ADMIN_USER:?set E2E_ADMIN_USER}"
: "${E2E_ADMIN_PASSWORD:?set E2E_ADMIN_PASSWORD}"

base_url="${E2E_BASE_URL:-http://127.0.0.1:8088}"
api_health="${E2E_API_HEALTH:-http://127.0.0.1:8000/api/health}"
host="${E2E_WEB_HOST:-127.0.0.1}"
port="${E2E_WEB_PORT:-8088}"
log_file="${TMPDIR:-/tmp}/quizz-e2e-preview.log"

curl -fsS "$api_health" >/dev/null || {
  echo "API chưa chạy: mở terminal khác và chạy 'make api'" >&2
  exit 1
}

# A dev server on the same port would be shadowed by preview and is not what
# the offline spec expects.
if curl -fsS -o /dev/null "$base_url" 2>/dev/null; then
  echo "Cổng $port đang được dùng; dừng 'make web' trước khi chạy E2E" >&2
  exit 1
fi

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$here/web"

pnpm run build
pnpm exec vite preview --host "$host" --port "$port" --strictPort >"$log_file" 2>&1 &
preview_pid=$!

cleanup() {
  kill "$preview_pid" 2>/dev/null || true
  wait "$preview_pid" 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 1 100); do
  if curl -fsS -o /dev/null "$base_url" 2>/dev/null; then
    break
  fi
  sleep 0.1
done

curl -fsS -o /dev/null "$base_url" || {
  echo "Vite preview không khởi động; xem $log_file" >&2
  exit 1
}

E2E_BASE_URL="$base_url" pnpm exec playwright test "$@"
