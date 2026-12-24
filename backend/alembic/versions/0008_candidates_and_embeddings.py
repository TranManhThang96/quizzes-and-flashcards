"""generation candidates, content keys and embeddings

Revision ID: 0008
Revises: 0007
Create Date: 2026-11-16

"""

import re
import unicodedata
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects import postgresql

revision: str = "0008"
down_revision: Union[str, Sequence[str], None] = "0007"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

REQUIRED_EXTENSIONS = ("vector", "pg_trgm")


def _fold(value: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", value).casefold()).strip()


def _legacy_content_key(kind: str, content: dict) -> str:
    if kind == "flashcard":
        return _fold(str(content.get("front", "")))
    if kind == "vocab":
        return (
            f"{_fold(str(content.get('word', '')))}\x1f"
            f"{_fold(str(content.get('part_of_speech', '')))}"
        )
    return _fold(str(content.get("prompt", "")))


def _assert_extensions() -> None:
    bind = op.get_bind()
    found = {
        row[0]
        for row in bind.execute(
            sa.text("select extname from pg_extension where extname = any(:names)"),
            {"names": list(REQUIRED_EXTENSIONS)},
        )
    }
    missing = set(REQUIRED_EXTENSIONS) - found
    if missing:
        raise RuntimeError(
            f"Thiếu extension {sorted(missing)}. Chạy `make db-extensions` "
            "(xem docs/huong-dan-chay-local.md) rồi thử lại."
        )


def upgrade() -> None:
    _assert_extensions()

    op.add_column(
        "items",
        sa.Column("content_key", sa.Text(), nullable=False, server_default=""),
    )
    op.add_column("items", sa.Column("embedding", Vector(1536), nullable=True))

    # Backfill in Python; the folding logic is copied here so the migration
    # never imports application code that may change later.
    bind = op.get_bind()
    rows = bind.execute(sa.text("select id, kind, content from items")).mappings()
    for row in rows:
        bind.execute(
            sa.text("update items set content_key = :key where id = :id"),
            {"key": _legacy_content_key(row["kind"], row["content"]), "id": row["id"]},
        )

    op.create_index(
        "ix_items_content_key_trgm",
        "items",
        ["content_key"],
        postgresql_using="gin",
        postgresql_ops={"content_key": "gin_trgm_ops"},
    )
    op.create_index(
        "ix_items_embedding_hnsw",
        "items",
        ["embedding"],
        postgresql_using="hnsw",
        postgresql_ops={"embedding": "vector_cosine_ops"},
    )

    op.add_column(
        "generation_jobs",
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "generation_jobs",
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "generation_candidates",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "job_id",
            sa.Integer(),
            sa.ForeignKey("generation_jobs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("level", sa.String(16), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("content", postgresql.JSONB(), nullable=False),
        sa.Column("content_key", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("embedding", Vector(1536), nullable=True),
        sa.Column(
            "similar",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("similarity", sa.Float(), nullable=True),
        sa.Column("similarity_source", sa.String(16), nullable=True),
        sa.Column(
            "blocking", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("level in ('easy','medium','hard','expert')", name="level"),
        sa.CheckConstraint("kind in ('flashcard','vocab','question')", name="kind"),
        sa.CheckConstraint("status in ('pending','saved','discarded')", name="status"),
        sa.UniqueConstraint("job_id", "content_hash"),
    )
    op.create_index(
        "ix_generation_candidates_job_status",
        "generation_candidates",
        ["job_id", "status"],
    )


def downgrade() -> None:
    op.drop_index("ix_generation_candidates_job_status", "generation_candidates")
    op.drop_table("generation_candidates")
    op.drop_column("generation_jobs", "reviewed_at")
    op.drop_column("generation_jobs", "finished_at")
    op.drop_index("ix_items_embedding_hnsw", "items")
    op.drop_index("ix_items_content_key_trgm", "items")
    op.drop_column("items", "embedding")
    op.drop_column("items", "content_key")
