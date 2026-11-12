"""Check that the app and test database URLs point at a reachable Postgres.

Run through `make db-check`, which exports QUIZZ_DATABASE_URL and
QUIZZ_TEST_DATABASE_URL. The database and user are created once in the shared
infra stack (`make db-create NAME=quizz` and `NAME=quizz_test`), so this only
reports which part of the URL fails: network, password or missing database.
"""

import os
import sys

import psycopg
from sqlalchemy.engine import make_url

CHECKS = (
    ("QUIZZ_DATABASE_URL", "database ứng dụng"),
    ("QUIZZ_TEST_DATABASE_URL", "database test"),
)


def _describe(url: str) -> str:
    parsed = make_url(url)
    return f"{parsed.username}@{parsed.host}:{parsed.port or 5432}/{parsed.database}"


def main() -> int:
    failed = False
    for env_var, label in CHECKS:
        url = os.environ.get(env_var, "")
        if not url:
            print(
                f"{label}: {env_var} chưa được đặt, chạy qua `make` (make db-check)",
                file=sys.stderr,
            )
            return 2
        target = _describe(url)
        if not make_url(url).password:
            print(
                f"{label}: thiếu mật khẩu trong {env_var} (DB_PASSWORD trong .env)",
                file=sys.stderr,
            )
            failed = True
            continue
        try:
            with psycopg.connect(
                url.replace("+psycopg", "", 1), connect_timeout=5
            ) as conn:
                conn.execute("select 1")
        except psycopg.OperationalError as exc:
            print(
                f"{label}: không kết nối được {target}\n  {exc}".rstrip(),
                file=sys.stderr,
            )
            failed = True
        else:
            print(f"{label}: {target} OK")

    if failed:
        print(
            "\nKiểm tra: shared stack đã chạy (.env, make up trong infra), database/user đã tạo\n"
            "(make db-create NAME=quizz, NAME=quizz_test trong infra), DB_USER/DB_PASSWORD/\n"
            "DB_HOST/DB_PORT khớp với infra/.env.",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
