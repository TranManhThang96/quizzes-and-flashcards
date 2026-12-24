from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from fsrs import Card, Rating, Scheduler, State

Grade = Literal["again", "hard", "good", "easy"]
Confidence = Literal[1, 2, 3, 4]

_RATING: dict[Grade, Rating] = {
    "again": Rating.Again,
    "hard": Rating.Hard,
    "good": Rating.Good,
    "easy": Rating.Easy,
}

# No learning or relearning steps: every review schedules whole days, so a card
# comes back at most once a day and the daily queue never re-inserts cards.
SCHEDULER = Scheduler(learning_steps=(), relearning_steps=())


@dataclass(frozen=True)
class SrsState:
    due_at: datetime
    state: int = State.Learning.value
    step: int | None = 0
    stability: float | None = None
    difficulty: float | None = None
    last_review: datetime | None = None
    reps: int = 0
    lapses: int = 0


def new_state(now: datetime) -> SrsState:
    return SrsState(due_at=now)


def _utc(value: datetime | None) -> datetime | None:
    # fsrs rejects any datetime whose offset is not zero.
    return value.astimezone(UTC) if value is not None else None


def schedule(
    state: SrsState,
    grade: Grade,
    now: datetime,
    *,
    scheduler: Scheduler = SCHEDULER,
) -> SrsState:
    """The only place that decides when an item comes back."""
    card = Card(
        # Passing an id stops the library from sleeping 1 ms to mint one.
        card_id=0,
        state=State(state.state),
        step=state.step,
        stability=state.stability,
        difficulty=state.difficulty,
        due=state.due_at.astimezone(UTC),
        last_review=_utc(state.last_review),
    )
    updated, _ = scheduler.review_card(card, _RATING[grade], now.astimezone(UTC))
    return SrsState(
        due_at=updated.due,
        state=updated.state.value,
        step=updated.step,
        stability=updated.stability,
        difficulty=updated.difficulty,
        last_review=updated.last_review,
        reps=state.reps + 1,
        lapses=state.lapses + (1 if grade == "again" else 0),
    )
