"""fsrs review states

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-23

Replays review_logs through FSRS to rebuild every review state. Self-contained:
it imports the pinned fsrs library but nothing from app.*, so later changes to
app/srs.py cannot change what this migration does. Back up before upgrading;
downgrade restores the SM-2 columns with approximate values only.
"""

from collections import defaultdict
from datetime import UTC, datetime
from typing import Any, Sequence, Union

import sqlalchemy as sa
from alembic import op
from fsrs import Card, Rating, Scheduler, State

revision: str = "0009"
down_revision: Union[str, Sequence[str], None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

RATING = {
    "again": Rating.Again,
    "hard": Rating.Hard,
    "good": Rating.Good,
    "easy": Rating.Easy,
}


def _replayed_states(bind: sa.Connection) -> list[dict[str, Any]]:
    # Fuzzing off: the same logs always give the same states.
    scheduler = Scheduler(
        learning_steps=(), relearning_steps=(), enable_fuzzing=False
    )
    history: dict[tuple[int, int], list[tuple[str, datetime]]] = defaultdict(list)
    for user_id, item_id, grade, at in bind.execute(
        sa.text(
            "select user_id, item_id, grade, at from review_logs "
            "order by user_id, item_id, at, id"
        )
    ):
        history[(user_id, item_id)].append((grade, at.astimezone(UTC)))

    updates = []
    for user_id, item_id in bind.execute(
        sa.text("select user_id, item_id from review_states")
    ):
        logs = history.get((user_id, item_id))
        if not logs:
            # No history to replay: keep due_at and the counters, start FSRS
            # from a new card (the column defaults) at the next review.
            continue
        card = Card(card_id=0, state=State.Learning, step=0, due=logs[0][1])
        for grade, at in logs:
            card, _ = scheduler.review_card(card, RATING[grade], at)
        updates.append(
            {
                "user_id": user_id,
                "item_id": item_id,
                "state": card.state.value,
                "step": card.step,
                "stability": card.stability,
                "difficulty": card.difficulty,
                "due_at": card.due,
                "last_review": card.last_review,
                "reps": len(logs),
                "lapses": sum(1 for grade, _ in logs if grade == "again"),
            }
        )
    return updates


def upgrade() -> None:
    op.add_column(
        "review_states",
        sa.Column("state", sa.SmallInteger(), server_default="1", nullable=False),
    )
    op.add_column(
        "review_states",
        sa.Column("step", sa.Integer(), server_default="0", nullable=True),
    )
    op.add_column("review_states", sa.Column("stability", sa.Double(), nullable=True))
    op.add_column("review_states", sa.Column("difficulty", sa.Double(), nullable=True))
    op.add_column(
        "review_states",
        sa.Column("last_review", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_review_states_state"), "review_states", "state in (1, 2, 3)"
    )

    bind = op.get_bind()
    updates = _replayed_states(bind)
    if updates:
        bind.execute(
            sa.text(
                "update review_states set state = :state, step = :step, "
                "stability = :stability, difficulty = :difficulty, "
                "due_at = :due_at, last_review = :last_review, reps = :reps, "
                "lapses = :lapses "
                "where user_id = :user_id and item_id = :item_id"
            ),
            updates,
        )

    op.drop_constraint(op.f("ck_review_states_ease"), "review_states", type_="check")
    op.drop_column("review_states", "interval_days")
    op.drop_column("review_states", "ease")


def downgrade() -> None:
    # Lossy: SM-2 ease is not recoverable from FSRS, so every card gets 2.5.
    op.add_column(
        "review_states",
        sa.Column("interval_days", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "review_states",
        sa.Column("ease", sa.Double(), server_default="2.5", nullable=False),
    )
    op.execute(
        "update review_states set interval_days = greatest(0, round("
        "extract(epoch from due_at - coalesce(last_review, due_at)) / 86400))"
    )
    op.create_check_constraint(
        op.f("ck_review_states_ease"), "review_states", "ease >= 1.3"
    )
    op.drop_constraint(op.f("ck_review_states_state"), "review_states", type_="check")
    for column in ("last_review", "difficulty", "stability", "step", "state"):
        op.drop_column("review_states", column)
