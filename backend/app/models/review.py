from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Double,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ReviewState(Base):
    __tablename__ = "review_states"
    __table_args__ = (
        CheckConstraint("state in (1, 2, 3)", name="state"),
        Index("ix_review_states_user_due", "user_id", "due_at"),
    )

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    question_id: Mapped[int] = mapped_column(
        ForeignKey("questions.id", ondelete="CASCADE"), primary_key=True
    )
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    state: Mapped[int] = mapped_column(SmallInteger, default=1, server_default="1")
    step: Mapped[int | None] = mapped_column(default=0, server_default="0")
    stability: Mapped[float | None] = mapped_column(Double)
    difficulty: Mapped[float | None] = mapped_column(Double)
    last_review: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reps: Mapped[int] = mapped_column(default=0, server_default="0")
    lapses: Mapped[int] = mapped_column(default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class Attempt(Base):
    """Một lượt làm câu hỏi: study, wrong_queue hoặc exam."""

    __tablename__ = "attempts"
    __table_args__ = (
        CheckConstraint("grade in ('again', 'hard', 'good', 'easy')", name="grade"),
        CheckConstraint("context in ('study', 'exam', 'wrong_queue')", name="context"),
        CheckConstraint("confidence between 1 and 4", name="confidence"),
        CheckConstraint("score is null or score between 0 and 10", name="score"),
        Index("ix_attempts_user_at", "user_id", "at"),
        Index("ix_attempts_question_at", "question_id", "at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    question_id: Mapped[int] = mapped_column(
        ForeignKey("questions.id", ondelete="CASCADE")
    )
    context: Mapped[str] = mapped_column(String(16))
    # String option for choice questions, {"text": ...} for open answers, NULL for cards.
    answer: Mapped[Any] = mapped_column(JSONB, nullable=True)
    confidence: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    score: Mapped[float | None] = mapped_column(Double, nullable=True)
    grade: Mapped[str | None] = mapped_column(String(8), nullable=True)
    exam_attempt_id: Mapped[int | None] = mapped_column(
        ForeignKey("exam_attempts.id", ondelete="SET NULL"), nullable=True
    )
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AiEvaluation(Base):
    """Kết quả chấm rubric (AI hoặc người học xác nhận); bản mới nhất là kết quả hiện tại."""

    __tablename__ = "ai_evaluations"
    __table_args__ = (
        CheckConstraint("source in ('ai', 'human')", name="source"),
        CheckConstraint(
            "suggested_grade is null or suggested_grade in ('again', 'hard', 'good', 'easy')",
            name="suggested_grade",
        ),
        Index("ix_ai_evaluations_attempt_id", "attempt_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    attempt_id: Mapped[int] = mapped_column(
        ForeignKey("attempts.id", ondelete="CASCADE")
    )
    source: Mapped[str] = mapped_column(String(8))
    model: Mapped[str | None] = mapped_column(String(64), nullable=True)
    criteria: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, server_default="[]"
    )
    total_score: Mapped[float] = mapped_column(Double)
    suggested_grade: Mapped[str | None] = mapped_column(String(8), nullable=True)
    feedback: Mapped[str] = mapped_column(Text, default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
