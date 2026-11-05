#!/usr/bin/env bash
# Stand-in for the host nginx: serves deploy/nginx/quizz-api.conf on
# http://127.0.0.1:8088 (one origin for the SPA and /api, so the Origin check
# passes). Linux + Docker Engine only: it uses --network host.
#   deploy/smoke/edge.sh up | down
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
name=quizz-smoke-edge

case "${1:-}" in
  up)
    docker rm -f "$name" >/dev/null 2>&1 || true
    docker run -d --name "$name" --network host \
      -v "$here/nginx.conf:/etc/nginx/nginx.conf:ro" \
      -v "$here/../nginx/quizz-api.conf:/etc/nginx/quizz-api.conf:ro" \
      nginx:1.29.8-alpine >/dev/null
    docker exec "$name" nginx -t
    ;;
  down)
    docker rm -f "$name" >/dev/null 2>&1 || true
    ;;
  *)
    echo "usage: $0 up|down" >&2
    exit 2
    ;;
esac
