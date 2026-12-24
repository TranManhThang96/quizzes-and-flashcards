"""concepts, questions, attempts and ai evaluations

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-23

Mỗi item cũ thành một concept riêng; content của câu trắc nghiệm bỏ `type`;
`review_logs` thành `attempts`; `ai_evaluations` tạo sẵn cho bước 5.
Logic fold/hash được chép vào file này (không import app.*). Backup trước khi
upgrade; downgrade chỉ khôi phục schema, không bảo toàn concept/attempt/evaluation.
"""

import hashlib
import json
import re
import unicodedata
from typing import Any, Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011"
down_revision: Union[str, Sequence[str], None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_WS = re.compile(r"\s+")


def _fold(value: str) -> str:
    return _WS.sub(" ", unicodedata.normalize("NFC", value).casefold()).strip()


def _format(kind: str, content: dict[str, Any]) -> str:
    if kind == "flashcard" or kind == "vocab":
        return kind
    return "true_false" if content.get("type") == "true_false" else "mcq"


def _key(format_: str, content: dict[str, Any]) -> str:
    if format_ == "flashcard":
        return _fold(str(content.get("front", "")))
    if format_ == "vocab":
        return (
            f"{_fold(str(content.get('word', '')))}\x1f"
            f"{_fold(str(content.get('part_of_speech', '')))}"
        )
    if format_ == "scenario":
        return (
            f"{_fold(str(content.get('situation', '')))}\x1f"
            f"{_fold(str(content.get('prompt', '')))}"
        )
    return _fold(str(content.get("prompt", "")))


def _hash(format_: str, key: str) -> str:
    return hashlib.sha256(f"{format_}\n{key}".encode()).hexdigest()


def _title(format_: str, content: dict[str, Any]) -> str:
    if format_ == "flashcard":
        raw = str(content.get("front", ""))
    elif format_ == "vocab":
        raw = f"{content.get('word', '')} ({content.get('part_of_speech', '')})"
    else:
        raw = str(content.get("prompt", ""))
    return _WS.sub(" ", unicodedata.normalize("NFC", raw)).strip()[:200]


def _rename_constraint(table: str, old: str, new: str) -> None:
    op.execute(sa.text(f'ALTER TABLE "{table}" RENAME CONSTRAINT "{old}" TO "{new}"'))


def _rename_index(old: str, new: str) -> None:
    op.execute(sa.text(f'ALTER INDEX "{old}" RENAME TO "{new}"'))


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("daily_minutes", sa.Integer(), nullable=False, server_default="15"),
    )
    op.add_column(
        "users",
        sa.Column(
            "daily_new_concepts", sa.Integer(), nullable=False, server_default="5"
        ),
    )
    op.add_column(
        "users",
        sa.Column("busy_minutes", sa.Integer(), nullable=False, server_default="5"),
    )
    op.drop_column("users", "daily_new_limit")

    op.create_table(
        "concepts",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("topic_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["topic_id"], ["topics.id"], name=op.f("fk_concepts_topic_id_topics"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_concepts")),
        sa.UniqueConstraint("id", "topic_id", name=op.f("uq_concepts_id")),
    )
    op.create_index("ix_concepts_topic_id", "concepts", ["topic_id"])

    # Rename items -> questions and align every constraint/index name with the
    # naming convention so `alembic check` compares equal to the models.
    op.rename_table("items", "questions")
    op.execute(sa.text("ALTER SEQUENCE items_id_seq RENAME TO questions_id_seq"))
    for old, new in (
        ("pk_items", "pk_questions"),
        ("uq_items_topic_id", "uq_questions_topic_id"),
        ("ck_items_kind", "ck_questions_kind"),
        ("ck_items_level", "ck_questions_level"),
        ("ck_items_status", "ck_questions_status"),
        ("fk_items_topic_id_topics", "fk_questions_topic_id_topics"),
        ("fk_items_source_id_sources", "fk_questions_source_id_sources"),
    ):
        _rename_constraint("questions", old, new)
    for old, new in (
        ("ix_items_source_id", "ix_questions_source_id"),
        ("ix_items_content_key_trgm", "ix_questions_content_key_trgm"),
        ("ix_items_embedding_hnsw", "ix_questions_embedding_hnsw"),
    ):
        _rename_index(old, new)

    op.add_column("questions", sa.Column("concept_id", sa.Integer(), nullable=True))
    op.add_column("questions", sa.Column("format", sa.String(length=16), nullable=True))
    op.add_column(
        "questions", sa.Column("mastery_level", sa.SmallInteger(), nullable=True)
    )

    bind = op.get_bind()
    rows = bind.execute(
        sa.text("select id, topic_id, kind, content from questions order by id")
    ).mappings().all()
    for row in rows:
        content = dict(row["content"])
        format_ = _format(row["kind"], content)
        if row["kind"] == "question":
            content.pop("type", None)
        concept_id = bind.execute(
            sa.text(
                "insert into concepts (topic_id, title, summary) "
                "values (:topic_id, :title, '') returning id"
            ),
            {"topic_id": row["topic_id"], "title": _title(format_, content)},
        ).scalar_one()
        key = _key(format_, content)
        bind.execute(
            sa.text(
                "update questions set concept_id = :concept_id, format = :format, "
                "mastery_level = :mastery, content = cast(:content as jsonb), "
                "content_key = :key, content_hash = :hash where id = :id"
            ),
            {
                "concept_id": concept_id,
                "format": format_,
                "mastery": 1 if format_ in ("flashcard", "vocab") else 2,
                "content": json.dumps(content, ensure_ascii=False),
                "key": key,
                "hash": _hash(format_, key),
                "id": row["id"],
            },
        )

    op.alter_column("questions", "concept_id", nullable=False)
    op.alter_column("questions", "format", nullable=False)
    op.alter_column("questions", "mastery_level", nullable=False)
    op.create_check_constraint(
        op.f("ck_questions_format"),
        "questions",
        "format in ('flashcard', 'vocab', 'mcq', 'true_false', "
        "'short_answer', 'scenario')",
    )
    op.create_check_constraint(
        op.f("ck_questions_mastery_level"),
        "questions",
        "mastery_level between 1 and 5",
    )
    op.create_foreign_key(
        op.f("fk_questions_concept_id_concepts"),
        "questions",
        "concepts",
        ["concept_id", "topic_id"],
        ["id", "topic_id"],
        ondelete="RESTRICT",
        onupdate="CASCADE",
    )
    op.drop_index("ix_items_topic_status_level", table_name="questions")
    op.create_index(
        "ix_questions_topic_status_format",
        "questions",
        ["topic_id", "status", "format"],
    )
    op.create_index("ix_questions_concept_id", "questions", ["concept_id"])
    op.create_index(
        "ix_questions_concept_mastery", "questions", ["concept_id", "mastery_level"]
    )
    op.drop_constraint(op.f("ck_questions_kind"), "questions", type_="check")
    op.drop_column("questions", "kind")

    # review_states
    op.alter_column("review_states", "item_id", new_column_name="question_id")
    _rename_constraint(
        "review_states", "fk_review_states_item_id_items",
        "fk_review_states_question_id_questions",
    )
    # exam_items
    op.alter_column("exam_items", "item_id", new_column_name="question_id")
    _rename_constraint(
        "exam_items", "fk_exam_items_item_id_items",
        "fk_exam_items_question_id_questions",
    )
    # attempt_answers
    op.alter_column("attempt_answers", "item_id", new_column_name="question_id")
    _rename_constraint(
        "attempt_answers", "fk_attempt_answers_item_id_items",
        "fk_attempt_answers_question_id_questions",
    )

    # review_logs -> attempts
    op.rename_table("review_logs", "attempts")
    op.execute(sa.text("ALTER SEQUENCE review_logs_id_seq RENAME TO attempts_id_seq"))
    op.alter_column("attempts", "item_id", new_column_name="question_id")
    for old, new in (
        ("pk_review_logs", "pk_attempts"),
        ("fk_review_logs_item_id_items", "fk_attempts_question_id_questions"),
        ("fk_review_logs_user_id_users", "fk_attempts_user_id_users"),
        ("ck_review_logs_grade", "ck_attempts_grade"),
        ("ck_review_logs_context", "ck_attempts_context"),
        ("ck_review_logs_confidence", "ck_attempts_confidence"),
    ):
        _rename_constraint("attempts", old, new)
    _rename_index("ix_review_logs_user_at", "ix_attempts_user_at")
    _rename_index("ix_review_logs_item_at", "ix_attempts_question_at")
    op.alter_column("attempts", "grade", nullable=True)
    op.alter_column("attempts", "correct", nullable=True)
    op.add_column(
        "attempts",
        sa.Column("answer", postgresql.JSONB(), nullable=True),
    )
    op.add_column("attempts", sa.Column("score", sa.Double(), nullable=True))
    op.add_column(
        "attempts", sa.Column("exam_attempt_id", sa.Integer(), nullable=True)
    )
    op.create_check_constraint(
        op.f("ck_attempts_score"),
        "attempts",
        "score is null or score between 0 and 10",
    )
    op.create_foreign_key(
        op.f("fk_attempts_exam_attempt_id_exam_attempts"),
        "attempts",
        "exam_attempts",
        ["exam_attempt_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "ai_evaluations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("attempt_id", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(length=8), nullable=False),
        sa.Column("model", sa.String(length=64), nullable=True),
        sa.Column(
            "criteria",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("total_score", sa.Double(), nullable=False),
        sa.Column("suggested_grade", sa.String(length=8), nullable=True),
        sa.Column("feedback", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "source in ('ai', 'human')", name=op.f("ck_ai_evaluations_source")
        ),
        sa.CheckConstraint(
            "suggested_grade is null or suggested_grade in "
            "('again', 'hard', 'good', 'easy')",
            name=op.f("ck_ai_evaluations_suggested_grade"),
        ),
        sa.ForeignKeyConstraint(
            ["attempt_id"],
            ["attempts.id"],
            name=op.f("fk_ai_evaluations_attempt_id_attempts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ai_evaluations")),
    )
    op.create_index("ix_ai_evaluations_attempt_id", "ai_evaluations", ["attempt_id"])


def downgrade() -> None:
    """Lossy: open-format questions, pending attempts and all new tables are dropped."""
    op.execute("delete from questions where format in ('short_answer', 'scenario')")
    op.execute("delete from attempts where grade is null")

    op.drop_index("ix_ai_evaluations_attempt_id", table_name="ai_evaluations")
    op.drop_table("ai_evaluations")
    op.drop_constraint(
        op.f("ck_attempts_score"), "attempts", type_="check"
    )
    op.drop_constraint(
        op.f("fk_attempts_exam_attempt_id_exam_attempts"),
        "attempts",
        type_="foreignkey",
    )
    for column in ("exam_attempt_id", "score", "answer"):
        op.drop_column("attempts", column)
    op.alter_column("attempts", "grade", nullable=False)
    op.alter_column("attempts", "correct", nullable=False)
    _rename_index("ix_attempts_question_at", "ix_review_logs_item_at")
    _rename_index("ix_attempts_user_at", "ix_review_logs_user_at")
    for old, new in (
        ("pk_attempts", "pk_review_logs"),
        ("fk_attempts_question_id_questions", "fk_review_logs_item_id_items"),
        ("fk_attempts_user_id_users", "fk_review_logs_user_id_users"),
        ("ck_attempts_grade", "ck_review_logs_grade"),
        ("ck_attempts_context", "ck_review_logs_context"),
        ("ck_attempts_confidence", "ck_review_logs_confidence"),
    ):
        _rename_constraint("attempts", old, new)
    op.alter_column("attempts", "question_id", new_column_name="item_id")
    op.rename_table("attempts", "review_logs")
    op.execute(sa.text("ALTER SEQUENCE attempts_id_seq RENAME TO review_logs_id_seq"))

    _rename_constraint(
        "attempt_answers", "fk_attempt_answers_question_id_questions",
        "fk_attempt_answers_item_id_items",
    )
    op.alter_column("attempt_answers", "question_id", new_column_name="item_id")
    _rename_constraint(
        "exam_items", "fk_exam_items_question_id_questions",
        "fk_exam_items_item_id_items",
    )
    op.alter_column("exam_items", "question_id", new_column_name="item_id")
    _rename_constraint(
        "review_states", "fk_review_states_question_id_questions",
        "fk_review_states_item_id_items",
    )
    op.alter_column("review_states", "question_id", new_column_name="item_id")

    op.add_column(
        "questions", sa.Column("kind", sa.String(length=16), nullable=True)
    )
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "select id, format, content_key, content from questions order by id"
        )
    ).mappings().all()
    for row in rows:
        format_ = row["format"]
        kind = "question" if format_ in ("mcq", "true_false") else format_
        content = dict(row["content"])
        if kind == "question":
            content["type"] = format_
        key = _key(format_, content)
        bind.execute(
            sa.text(
                "update questions set kind = :kind, content = cast(:content as jsonb), "
                "content_key = :key, content_hash = :hash where id = :id"
            ),
            {
                "kind": kind,
                "content": json.dumps(content, ensure_ascii=False),
                "key": key,
                "hash": hashlib.sha256(f"{kind}\n{key}".encode()).hexdigest(),
                "id": row["id"],
            },
        )
    op.alter_column("questions", "kind", nullable=False)
    op.create_check_constraint(
        op.f("ck_questions_kind"),
        "questions",
        "kind in ('flashcard', 'vocab', 'question')",
    )

    op.drop_index("ix_questions_concept_mastery", table_name="questions")
    op.drop_index("ix_questions_concept_id", table_name="questions")
    op.drop_index("ix_questions_topic_status_format", table_name="questions")
    op.create_index(
        "ix_items_topic_status_level", "questions", ["topic_id", "status", "level"]
    )
    op.drop_constraint(
        op.f("fk_questions_concept_id_concepts"), "questions", type_="foreignkey"
    )
    op.drop_constraint(
        op.f("ck_questions_mastery_level"), "questions", type_="check"
    )
    op.drop_constraint(op.f("ck_questions_format"), "questions", type_="check")
    for column in ("mastery_level", "format", "concept_id"):
        op.drop_column("questions", column)

    for old, new in (
        ("ix_questions_embedding_hnsw", "ix_items_embedding_hnsw"),
        ("ix_questions_content_key_trgm", "ix_items_content_key_trgm"),
        ("ix_questions_source_id", "ix_items_source_id"),
    ):
        _rename_index(old, new)
    for old, new in (
        ("pk_questions", "pk_items"),
        ("uq_questions_topic_id", "uq_items_topic_id"),
        ("ck_questions_kind", "ck_items_kind"),
        ("ck_questions_level", "ck_items_level"),
        ("ck_questions_status", "ck_items_status"),
        ("fk_questions_topic_id_topics", "fk_items_topic_id_topics"),
        ("fk_questions_source_id_sources", "fk_items_source_id_sources"),
    ):
        _rename_constraint("questions", old, new)
    op.execute(sa.text("ALTER SEQUENCE questions_id_seq RENAME TO items_id_seq"))
    op.rename_table("questions", "items")

    op.drop_index("ix_concepts_topic_id", table_name="concepts")
    op.drop_table("concepts")
    op.add_column(
        "users",
        sa.Column("daily_new_limit", sa.Integer(), nullable=False, server_default="10"),
    )
    for column in ("busy_minutes", "daily_new_concepts", "daily_minutes"):
        op.drop_column("users", column)
