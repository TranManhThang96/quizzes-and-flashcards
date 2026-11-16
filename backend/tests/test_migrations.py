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


def test_items_have_content_key_and_embedding_columns():
    import psycopg

    from tests.conftest import _libpq_url

    with psycopg.connect(_libpq_url()) as conn:
        columns = {
            row[0]
            for row in conn.execute(
                "select column_name from information_schema.columns "
                "where table_name = 'items'"
            )
        }
    assert {"content_key", "embedding"} <= columns
