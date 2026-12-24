"""Read-only endpoints for the study app: vocabulary, attempt history, series."""

from datetime import datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user
from app.clock import day_start, utcnow
from app.config import Settings
from app.content import Level
from app.db import get_db
from app.models import (
    Attempt,
    AttemptAnswer,
    Exam,
    ExamAttempt,
    ExamItem,
    Question,
    ReviewState,
    Topic,
    User,
)

router = APIRouter(prefix="/api", tags=["library"])


class VocabItem(BaseModel):
    question_id: int
    topic_id: int
    topic_name: str
    level: str
    content: dict[str, Any]


class VocabPage(BaseModel):
    items: list[VocabItem]
    total: int


@router.get("/vocab", response_model=VocabPage)
async def vocab(
    q: str | None = Query(default=None, max_length=100),
    topic_id: int | None = None,
    level: Level | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> VocabPage:
    filters = [Question.format == "vocab", Question.status == "published"]
    if q:
        filters.append(Question.content["word"].astext.ilike(f"%{q.strip()}%"))
    if topic_id is not None:
        filters.append(Question.topic_id == topic_id)
    if level is not None:
        filters.append(Question.level == level)
    total = await db.scalar(select(func.count()).select_from(Question).where(*filters))
    rows = await db.execute(
        select(Question, Topic.name)
        .join(Topic, Topic.id == Question.topic_id)
        .where(*filters)
        .order_by(Question.content["word"].astext, Question.id)
        .limit(limit)
        .offset(offset)
    )
    return VocabPage(
        total=total or 0,
        items=[
            VocabItem(
                question_id=question.id,
                topic_id=question.topic_id,
                topic_name=name,
                level=question.level,
                content=question.content,
            )
            for question, name in rows
        ],
    )


class AttemptSummary(BaseModel):
    id: int
    exam_id: int
    exam_title: str
    started_at: datetime
    submitted_at: datetime | None
    score: int | None
    total: int
    correct: int


@router.get("/attempts", response_model=list[AttemptSummary])
async def attempts(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[AttemptSummary]:
    total = (
        select(func.count())
        .select_from(ExamItem)
        .where(ExamItem.exam_id == ExamAttempt.exam_id)
        .scalar_subquery()
    )
    correct = (
        select(func.count())
        .select_from(AttemptAnswer)
        .where(
            AttemptAnswer.attempt_id == ExamAttempt.id,
            AttemptAnswer.correct.is_(True),
        )
        .scalar_subquery()
    )
    rows = await db.execute(
        select(ExamAttempt, Exam.title, total, correct)
        .join(Exam, Exam.id == ExamAttempt.exam_id)
        .where(ExamAttempt.user_id == user.id)
        .order_by(
            ExamAttempt.submitted_at.desc().nulls_last(),
            ExamAttempt.started_at.desc(),
        )
        .limit(limit)
        .offset(offset)
    )
    return [
        AttemptSummary(
            id=attempt.id,
            exam_id=attempt.exam_id,
            exam_title=title,
            started_at=attempt.started_at,
            submitted_at=attempt.submitted_at,
            score=attempt.score,
            total=total_count,
            correct=correct_count,
        )
        for attempt, title, total_count, correct_count in rows
    ]


class DayPoint(BaseModel):
    date: str
    reviews: int
    correct: int


class TopicStat(BaseModel):
    topic_id: int
    name: str
    published: int
    seen: int
    due: int
    accuracy: float


class SeriesOut(BaseModel):
    days: list[DayPoint]
    heatmap: list[DayPoint]
    topics: list[TopicStat]


@router.get("/stats/series", response_model=SeriesOut)
async def series(
    request: Request,
    days: int = Query(default=30, ge=7, le=90),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SeriesOut:
    settings: Settings = request.app.state.settings
    tz = ZoneInfo(settings.app_timezone)
    now = utcnow()
    today = day_start(now, tz)
    start = today - timedelta(days=days - 1)

    async def points(since: datetime, span: int) -> list[DayPoint]:
        day = func.date_trunc("day", func.timezone(settings.app_timezone, Attempt.at))
        rows = await db.execute(
            select(
                day.label("day"),
                func.count().label("reviews"),
                func.count().filter(Attempt.correct.is_(True)).label("correct"),
            )
            .where(
                Attempt.user_id == user.id,
                Attempt.at >= since,
                Attempt.correct.is_not(None),
            )
            .group_by("day")
            .order_by("day")
        )
        by_day = {
            row.day.date().isoformat(): (row.reviews, row.correct) for row in rows
        }
        out = []
        for offset in range(span):
            date = (since + timedelta(days=offset)).astimezone(tz).date().isoformat()
            reviews, correct = by_day.get(date, (0, 0))
            out.append(DayPoint(date=date, reviews=reviews, correct=correct))
        return out

    topics_rows = await db.execute(
        select(
            Topic.id,
            Topic.name,
            func.count(Question.id)
            .filter(Question.status == "published")
            .label("published"),
        )
        .join(Question, Question.topic_id == Topic.id, isouter=True)
        .group_by(Topic.id, Topic.name)
        .order_by(Topic.name)
    )
    seen_rows = await db.execute(
        select(
            Question.topic_id,
            func.count(ReviewState.question_id).label("seen"),
            func.count(ReviewState.question_id)
            .filter(ReviewState.due_at <= now)
            .label("due"),
        )
        .join(ReviewState, ReviewState.question_id == Question.id)
        .where(ReviewState.user_id == user.id, Question.status == "published")
        .group_by(Question.topic_id)
    )
    seen = {row.topic_id: (row.seen, row.due) for row in seen_rows}
    accuracy_rows = await db.execute(
        select(
            Question.topic_id,
            func.count().label("total"),
            func.count().filter(Attempt.correct.is_(True)).label("correct"),
        )
        .join(Attempt, Attempt.question_id == Question.id)
        .where(Attempt.user_id == user.id, Attempt.correct.is_not(None))
        .group_by(Question.topic_id)
    )
    accuracy = {
        row.topic_id: (row.correct / row.total if row.total else 0.0)
        for row in accuracy_rows
    }
    topics = [
        TopicStat(
            topic_id=row.id,
            name=row.name,
            published=row.published,
            seen=seen.get(row.id, (0, 0))[0],
            due=seen.get(row.id, (0, 0))[1],
            accuracy=round(accuracy.get(row.id, 0.0), 4),
        )
        for row in topics_rows
    ]
    return SeriesOut(
        days=await points(start, days),
        heatmap=await points(today - timedelta(days=83), 84),
        topics=topics,
    )
