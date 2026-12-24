from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import day_start
from app.models import Attempt, Question, ReviewState, User
from app.planner import introduced_concepts_today
from app.srs import Grade, SrsState, new_state, schedule


async def update_review_state(
    db: AsyncSession,
    *,
    user_id: int,
    question_id: int,
    grade: Grade,
    now: datetime,
) -> ReviewState:
    """Advance one question's FSRS state. The caller writes the attempt and commits."""
    await db.execute(select(func.pg_advisory_xact_lock(user_id, question_id)))
    row = await db.get(ReviewState, (user_id, question_id))
    current = (
        SrsState(
            due_at=row.due_at,
            state=row.state,
            step=row.step,
            stability=row.stability,
            difficulty=row.difficulty,
            last_review=row.last_review,
            reps=row.reps,
            lapses=row.lapses,
        )
        if row is not None
        else new_state(now)
    )
    updated = schedule(current, grade, now)
    if row is None:
        row = ReviewState(
            user_id=user_id,
            question_id=question_id,
            due_at=updated.due_at,
            state=updated.state,
            step=updated.step,
            stability=updated.stability,
            difficulty=updated.difficulty,
            last_review=updated.last_review,
            reps=updated.reps,
            lapses=updated.lapses,
        )
        db.add(row)
    else:
        row.due_at = updated.due_at
        row.state = updated.state
        row.step = updated.step
        row.stability = updated.stability
        row.difficulty = updated.difficulty
        row.last_review = updated.last_review
        row.reps = updated.reps
        row.lapses = updated.lapses
    return row


@dataclass(frozen=True)
class Stats:
    due_today: int
    new_remaining: int
    reviews_today: int
    accuracy_7d: float
    streak_days: int


async def stats(
    db: AsyncSession,
    *,
    user: User,
    now: datetime,
    tz: ZoneInfo,
) -> Stats:
    start = day_start(now, tz)
    due_today = (
        await db.execute(
            select(func.count())
            .select_from(ReviewState)
            .join(Question, Question.id == ReviewState.question_id)
            .where(
                ReviewState.user_id == user.id,
                ReviewState.due_at <= now,
                Question.status == "published",
            )
        )
    ).scalar_one()
    # A pending open answer only counts as a review once the learner confirms a grade.
    graded = Attempt.grade.is_not(None)
    reviews_today = (
        await db.execute(
            select(func.count())
            .select_from(Attempt)
            .where(Attempt.user_id == user.id, Attempt.at >= start, graded)
        )
    ).scalar_one()
    week_ago = now - timedelta(days=7)
    week_total, week_correct = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(Attempt.correct.is_(True)),
            ).where(Attempt.user_id == user.id, Attempt.at >= week_ago, graded)
        )
    ).one()
    local_day = func.date(func.timezone(tz.key, Attempt.at))
    logged_days = set(
        (
            await db.execute(
                select(local_day).where(Attempt.user_id == user.id, graded).distinct()
            )
        )
        .scalars()
        .all()
    )
    cursor = now.astimezone(tz).date()
    if cursor not in logged_days:
        cursor -= timedelta(days=1)
    streak = 0
    while cursor in logged_days:
        streak += 1
        cursor -= timedelta(days=1)
    introduced = await introduced_concepts_today(db, user.id, now, tz)
    return Stats(
        due_today=due_today,
        new_remaining=max(0, user.daily_new_concepts - introduced),
        reviews_today=reviews_today,
        accuracy_7d=(week_correct / week_total) if week_total else 0.0,
        streak_days=streak,
    )
