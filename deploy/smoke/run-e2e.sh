#!/usr/bin/env bash
# Playwright smoke run against the compose stack. Needs the stack up and migrated:
#   deploy/.env : QUIZZ_APP_ORIGIN=http://127.0.0.1:8088  QUIZZ_COOKIE_SECURE=false
#   environment : E2E_ADMIN_USER and E2E_ADMIN_PASSWORD (an existing admin account)
# Extra arguments go to `playwright test`, e.g.  deploy/smoke/run-e2e.sh e2e/study.spec.ts
set -euo pipefail
: "${E2E_ADMIN_USER:?set E2E_ADMIN_USER}"
: "${E2E_ADMIN_PASSWORD:?set E2E_ADMIN_PASSWORD}"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
trap '"$here/edge.sh" down' EXIT
"$here/edge.sh" up

cd "$here/../../web"
E2E_BASE_URL=http://127.0.0.1:8088 pnpm exec playwright test "$@"
