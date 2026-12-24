from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Double,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    func,
)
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
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), primary_key=True
    )
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # FSRS card: 1 Learning, 2 Review, 3 Relearning. A row with no review yet is
    # Learning at step 0 with no stability, which FSRS treats as a new card.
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


class ReviewLog(Base):
    __tablename__ = "review_logs"
    __table_args__ = (
        CheckConstraint("grade in ('again', 'hard', 'good', 'easy')", name="grade"),
        CheckConstraint("context in ('study', 'exam', 'wrong_queue')", name="context"),
        CheckConstraint("confidence between 1 and 4", name="confidence"),
        Index("ix_review_logs_user_at", "user_id", "at"),
        Index("ix_review_logs_item_at", "item_id", "at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id", ondelete="CASCADE"))
    grade: Mapped[str] = mapped_column(String(8))
    correct: Mapped[bool] = mapped_column(Boolean)
    context: Mapped[str] = mapped_column(String(16))
    # 1 Không biết, 2 Đoán, 3 Khá chắc chắn, 4 Hoàn toàn chắc chắn. NULL for
    # logs written before confidence existed and for exam submissions.
    confidence: Mapped[int | None] = mapped_column(SmallInteger)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
