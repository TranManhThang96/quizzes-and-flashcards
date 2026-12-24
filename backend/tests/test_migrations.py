from alembic import command
from alembic.config import Config

from tests.conftest import BACKEND_DIR


def test_migrations_match_the_models():
    # Fails with "New upgrade operations detected" when a model changed
    # without a new migration.
    command.check(Config(str(BACKEND_DIR / "alembic.ini")))


def test_vector_and_trigram_extensions_are_installed():
    import psycopg

    from tests.conftest import _libpq_url

    with psycopg.connect(_libpq_url()) as conn:
        names = {row[0] for row in conn.execute("select extname from pg_extension")}
    assert {"vector", "pg_trgm"} <= names


def test_questions_have_content_key_and_embedding_columns():
    import psycopg

    from tests.conftest import _libpq_url

    with psycopg.connect(_libpq_url()) as conn:
        columns = {
            row[0]
            for row in conn.execute(
                "select column_name from information_schema.columns "
                "where table_name = 'questions'"
            )
        }
    assert {
        "content_key",
        "embedding",
        "concept_id",
        "format",
        "mastery_level",
    } <= columns


def test_fsrs_migration_replays_review_logs():
    import json
    from datetime import UTC, datetime

    import psycopg
    import pytest

    from tests.conftest import _libpq_url

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    day0 = datetime(2026, 11, 3, 12, 0, tzinfo=UTC)
    command.downgrade(config, "0008")
    try:
        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            user_id = conn.execute(
                "insert into users (username, password_hash) "
                "values ('alice', 'x') returning id"
            ).fetchone()[0]
            topic_id = conn.execute(
                "insert into topics (name, slug) values ('T', 't') returning id"
            ).fetchone()[0]
            item_ids = [
                conn.execute(
                    "insert into items (topic_id, level, kind, content, status, "
                    "content_hash) values (%s, 'easy', 'flashcard', %s::jsonb, "
                    "'published', %s) returning id",
                    (topic_id, json.dumps({"front": front, "back": "b"}), content_hash),
                ).fetchone()[0]
                for content_hash, front in (("h1", "a"), ("h2", "b"))
            ]
            for item_id, reps, lapses in ((item_ids[0], 1, 1), (item_ids[1], 4, 0)):
                conn.execute(
                    "insert into review_states (user_id, item_id, due_at, "
                    "interval_days, ease, reps, lapses) "
                    "values (%s, %s, %s, 3, 2.3, %s, %s)",
                    (user_id, item_id, datetime(2026, 12, 1, tzinfo=UTC), reps, lapses),
                )
            # Item 1 has a history; item 2 lost its logs and must keep due_at.
            for grade, day in (("good", 0), ("good", 2), ("again", 13)):
                conn.execute(
                    "insert into review_logs (user_id, item_id, grade, correct, "
                    "context, at) values (%s, %s, %s, %s, 'study', "
                    "%s::timestamptz + make_interval(days => %s))",
                    (user_id, item_ids[0], grade, grade != "again", day0, day),
                )

        command.upgrade(config, "head")

        with psycopg.connect(_libpq_url()) as conn:
            rows = {
                row[0]: row[1:]
                for row in conn.execute(
                    "select question_id, state, step, stability, difficulty, due_at, "
                    "last_review, reps, lapses from review_states"
                )
            }
            columns = {
                row[0]
                for row in conn.execute(
                    "select column_name from information_schema.columns "
                    "where table_name = 'review_states'"
                )
            }
    finally:
        command.upgrade(config, "head")

    state, step, stability, difficulty, due_at, last_review, reps, lapses = rows[
        item_ids[0]
    ]
    assert (state, step, reps, lapses) == (2, None, 3, 1)
    # Fuzzing is off in the migration, so the replay is exact and repeatable.
    assert stability == pytest.approx(1.5383, abs=1e-4)
    assert difficulty == pytest.approx(7.3922, abs=1e-4)
    assert due_at == datetime(2026, 11, 18, 12, 0, tzinfo=UTC)
    assert last_review == datetime(2026, 11, 16, 12, 0, tzinfo=UTC)

    assert rows[item_ids[1]] == (
        1,
        0,
        None,
        None,
        datetime(2026, 12, 1, tzinfo=UTC),
        None,
        4,
        0,
    )
    assert not {"interval_days", "ease"} & columns


def test_confidence_migration_keeps_old_logs_with_null():
    from datetime import UTC, datetime

    import psycopg
    import pytest

    from tests.conftest import _libpq_url

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    command.downgrade(config, "0009")
    try:
        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            user_id = conn.execute(
                "insert into users (username, password_hash) "
                "values ('alice', 'x') returning id"
            ).fetchone()[0]
            topic_id = conn.execute(
                "insert into topics (name, slug) values ('T', 't') returning id"
            ).fetchone()[0]
            item_id = conn.execute(
                "insert into items (topic_id, level, kind, content, status, "
                "content_hash) values (%s, 'easy', 'flashcard', "
                '\'{"front": "a", "back": "b"}\', \'published\', \'h1\') '
                "returning id",
                (topic_id,),
            ).fetchone()[0]
            conn.execute(
                "insert into review_logs (user_id, item_id, grade, correct, "
                "context, at) values (%s, %s, 'good', true, 'study', %s)",
                (user_id, item_id, datetime(2026, 12, 1, tzinfo=UTC)),
            )

        command.upgrade(config, "head")

        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            old = conn.execute("select confidence from attempts").fetchall()
            insert = (
                "insert into attempts (user_id, question_id, grade, correct, "
                "context, at, confidence) values (%s, %s, 'good', true, 'study', "
                "now(), %s)"
            )
            conn.execute(insert, (user_id, item_id, 4))
            for bad in (0, 5):
                with pytest.raises(psycopg.errors.CheckViolation):
                    conn.execute(insert, (user_id, item_id, bad))
    finally:
        command.upgrade(config, "head")

    assert old == [(None,)]
