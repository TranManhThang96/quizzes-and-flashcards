#!/usr/bin/env bash
# Nightly logical backup of the quizz database from the shared Postgres stack.
#
#   BACKUP_DIR    where dumps go (default /var/backups/quizz): keep it OUTSIDE
#                 any Docker volume, ideally on another disk.
#   KEEP          how many dumps to keep (default 14)
#   ENV_FILE      defaults to deploy/.env next to this script's parent
#   PG_CONTAINER  container running Postgres (default shared-postgres)
#   DB_USER, DB_NAME, DB_PASSWORD
#                 read from deploy/.env; override to back up another database
#
# Restore: see docs/architecture/deploy.md.
set -euo pipefail
# Dumps contain password hashes: owner-readable only.
umask 077

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
deploy_dir="$(dirname "$here")"
env_file="${ENV_FILE:-$deploy_dir/.env}"

[ -f "$env_file" ] || { echo "missing $env_file: copy deploy/.env.example first" >&2; exit 1; }
# shellcheck source=/dev/null
set -a; . "$env_file"; set +a

BACKUP_DIR="${BACKUP_DIR:-/var/backups/quizz}"
KEEP="${KEEP:-14}"
PG_CONTAINER="${PG_CONTAINER:-shared-postgres}"
DB_USER="${DB_USER:?set DB_USER in $env_file}"
DB_NAME="${DB_NAME:-quizz}"
DB_PASSWORD="${DB_PASSWORD:?set DB_PASSWORD in $env_file}"

mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
partial="$BACKUP_DIR/.quizz-$stamp.partial"
final="$BACKUP_DIR/quizz-$stamp.dump"

# A failed or interrupted dump must never look like a valid backup.
trap 'rm -f "$partial"' EXIT

# -h 127.0.0.1 forces TCP inside the container: the local socket is trust, so
# only this path proves the credentials in deploy/.env are the right ones.
docker exec -e PGPASSWORD="$DB_PASSWORD" "$PG_CONTAINER" \
  pg_dump -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" --format=custom > "$partial"
[ -s "$partial" ] || { echo "backup is empty, aborting" >&2; exit 1; }
mv "$partial" "$final"
trap - EXIT

# Prune: newest $KEEP stay.
ls -1t "$BACKUP_DIR"/quizz-*.dump | tail -n +"$((KEEP + 1))" | xargs -r rm --
echo "backup written: $final"
