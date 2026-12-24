from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (
        CheckConstraint(
            "format in ('flashcard', 'vocab', 'mcq', 'true_false', "
            "'short_answer', 'scenario')",
            name="format",
        ),
        CheckConstraint("mastery_level between 1 and 5", name="mastery_level"),
        CheckConstraint("level in ('easy', 'medium', 'hard', 'expert')", name="level"),
        CheckConstraint("status in ('draft', 'published', 'archived')", name="status"),
        ForeignKeyConstraint(
            ["concept_id", "topic_id"],
            ["concepts.id", "concepts.topic_id"],
            name="fk_questions_concept_id_concepts",
            ondelete="RESTRICT",
            onupdate="CASCADE",
        ),
        UniqueConstraint("topic_id", "content_hash"),
        Index("ix_questions_topic_status_format", "topic_id", "status", "format"),
        Index("ix_questions_concept_id", "concept_id"),
        Index("ix_questions_concept_mastery", "concept_id", "mastery_level"),
        Index("ix_questions_source_id", "source_id"),
        Index(
            "ix_questions_content_key_trgm",
            "content_key",
            postgresql_using="gin",
            postgresql_ops={"content_key": "gin_trgm_ops"},
        ),
        Index(
            "ix_questions_embedding_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    topic_id: Mapped[int] = mapped_column(ForeignKey("topics.id", ondelete="CASCADE"))
    concept_id: Mapped[int] = mapped_column()
    format: Mapped[str] = mapped_column(String(16))
    mastery_level: Mapped[int] = mapped_column(SmallInteger)
    level: Mapped[str] = mapped_column(String(16))
    content: Mapped[dict[str, Any]] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(
        String(16), default="draft", server_default="draft"
    )
    content_hash: Mapped[str] = mapped_column(String(64))
    content_key: Mapped[str] = mapped_column(
        Text, default="", server_default="", nullable=False
    )
    embedding: Mapped[list[float] | None] = mapped_column(Vector(1536))
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
