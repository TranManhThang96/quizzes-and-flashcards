from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.clock import day_start
from app.models import Attempt, Concept, Question, ReviewState, Topic, User

_FORMAT_ORDER = {
    "flashcard": 0,
    "vocab": 1,
    "mcq": 2,
    "true_false": 3,
    "short_answer": 4,
    "scenario": 5,
}
_FORMAT_RANK = case(_FORMAT_ORDER, value=Question.format, else_=99)


@dataclass(frozen=True)
class QueueCard:
    question: Question
    concept_title: str
    topic_name: str
    due_at: datetime | None
    is_new: bool
    reason: str


async def introduced_concepts_today(
    db: AsyncSession, user_id: int, now: datetime, tz: ZoneInfo
) -> int:
    """Concepts whose very first attempt happened today (local day, any context)."""
    start = day_start(now, tz)
    first = (
        select(func.min(Attempt.at).label("first_at"))
        .join(Question, Question.id == Attempt.question_id)
        .where(Attempt.user_id == user_id)
        .group_by(Question.concept_id)
        .subquery()
    )
    stmt = select(func.count()).select_from(first).where(first.c.first_at >= start)
    return (await db.execute(stmt)).scalar_one()


async def _due_cards(
    db: AsyncSession,
    *,
    user_id: int,
    now: datetime,
    limit: int,
    topic_id: int | None,
    level: str | None,
    lapses_only: bool,
) -> list[QueueCard]:
    if limit <= 0:
        return []
    stmt = (
        select(Question, Concept.title, Topic.name, ReviewState.due_at)
        .join(Concept, Concept.id == Question.concept_id)
        .join(Topic, Topic.id == Question.topic_id)
        .join(
            ReviewState,
            (ReviewState.question_id == Question.id) & (ReviewState.user_id == user_id),
        )
        .where(ReviewState.due_at <= now, Question.status == "published")
        .order_by(ReviewState.due_at, Question.id)
        .limit(limit)
    )
    if topic_id is not None:
        stmt = stmt.where(Question.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(Question.level == level)
    if lapses_only:
        stmt = stmt.where(ReviewState.lapses > 0)
    return [
        QueueCard(question, concept_title, topic_name, due_at, False, "due")
        for question, concept_title, topic_name, due_at in (
            await db.execute(stmt)
        ).all()
    ]


async def _new_concept_cards(
    db: AsyncSession,
    *,
    user_id: int,
    limit: int,
    topic_id: int | None,
    level: str | None,
) -> list[QueueCard]:
    if limit <= 0:
        return []
    attempted_q = aliased(Question)
    attempted = (
        select(attempted_q.concept_id)
        .join(Attempt, Attempt.question_id == attempted_q.id)
        .where(Attempt.user_id == user_id)
        .subquery()
    )
    reviewed_q = aliased(Question)
    reviewed = (
        select(reviewed_q.concept_id)
        .join(ReviewState, ReviewState.question_id == reviewed_q.id)
        .where(ReviewState.user_id == user_id)
        .subquery()
    )
    stmt = (
        select(Question, Concept.title, Topic.name)
        .join(Concept, Concept.id == Question.concept_id)
        .join(Topic, Topic.id == Question.topic_id)
        .where(
            Question.status == "published",
            Question.concept_id.not_in(select(attempted.c.concept_id)),
            Question.concept_id.not_in(select(reviewed.c.concept_id)),
        )
        .order_by(
            Question.concept_id, Question.mastery_level, _FORMAT_RANK, Question.id
        )
    )
    if topic_id is not None:
        stmt = stmt.where(Question.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(Question.level == level)
    picked: list[QueueCard] = []
    seen: set[int] = set()
    for question, concept_title, topic_name in (await db.execute(stmt)).all():
        if question.concept_id in seen:
            continue
        seen.add(question.concept_id)
        picked.append(
            QueueCard(question, concept_title, topic_name, None, True, "new_concept")
        )
        if len(picked) >= limit:
            break
    return picked


async def _next_level_cards(
    db: AsyncSession,
    *,
    user_id: int,
    limit: int,
    topic_id: int | None,
    level: str | None,
) -> list[QueueCard]:
    if limit <= 0:
        return []
    attempted_q = aliased(Question)
    attempted = (
        select(attempted_q.concept_id)
        .join(Attempt, Attempt.question_id == attempted_q.id)
        .where(Attempt.user_id == user_id)
        .subquery()
    )
    touched = select(Attempt.question_id).where(Attempt.user_id == user_id)
    reviewed = select(ReviewState.question_id).where(ReviewState.user_id == user_id)
    stmt = (
        select(Question, Concept.title, Topic.name)
        .join(Concept, Concept.id == Question.concept_id)
        .join(Topic, Topic.id == Question.topic_id)
        .where(
            Question.status == "published",
            Question.concept_id.in_(select(attempted.c.concept_id)),
            Question.id.not_in(touched),
            Question.id.not_in(reviewed),
        )
        .order_by(Question.mastery_level, _FORMAT_RANK, Question.id)
        .limit(limit)
    )
    if topic_id is not None:
        stmt = stmt.where(Question.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(Question.level == level)
    return [
        QueueCard(question, concept_title, topic_name, None, True, "next_level")
        for question, concept_title, topic_name in (await db.execute(stmt)).all()
    ]


async def build_queue(
    db: AsyncSession,
    *,
    user: User,
    now: datetime,
    tz: ZoneInfo,
    limit: int,
    topic_id: int | None = None,
    level: str | None = None,
) -> list[QueueCard]:
    due = await _due_cards(
        db,
        user_id=user.id,
        now=now,
        limit=limit,
        topic_id=topic_id,
        level=level,
        lapses_only=False,
    )
    remaining = max(0, limit - len(due))
    introduced = await introduced_concepts_today(db, user.id, now, tz)
    quota = max(0, min(remaining, user.daily_new_concepts - introduced))
    new = await _new_concept_cards(
        db, user_id=user.id, limit=quota, topic_id=topic_id, level=level
    )
    next_level = await _next_level_cards(
        db,
        user_id=user.id,
        limit=max(0, remaining - len(new)),
        topic_id=topic_id,
        level=level,
    )
    return due + new + next_level


async def wrong_cards(
    db: AsyncSession, *, user_id: int, now: datetime, limit: int
) -> list[QueueCard]:
    return await _due_cards(
        db,
        user_id=user_id,
        now=now,
        limit=limit,
        topic_id=None,
        level=None,
        lapses_only=True,
    )
