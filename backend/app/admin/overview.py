"""Số liệu tổng quan cho dashboard quản trị."""

from datetime import timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.jobs import JobOut
from app.auth.deps import require_admin
from app.clock import day_start, utcnow
from app.config import Settings
from app.db import get_db
from app.models import Attempt, GenerationJob, Question, User

router = APIRouter(
    prefix="/api/admin/overview", tags=["admin"], dependencies=[Depends(require_admin)]
)


class DayPoint(BaseModel):
    date: str
    reviews: int
    correct: int


class OverviewOut(BaseModel):
    drafts: int
    jobs_active: int
    published_questions: int
    published_concepts: int
    users_active: int
    reviews_7d: list[DayPoint]
    recent_jobs: list[JobOut]


@router.get("", response_model=OverviewOut)
async def overview(request: Request, db: AsyncSession = Depends(get_db)) -> OverviewOut:
    settings: Settings = request.app.state.settings
    tz = ZoneInfo(settings.app_timezone)
    now = utcnow()
    start = day_start(now, tz) - timedelta(days=6)

    drafts = await db.scalar(
        select(func.count()).select_from(Question).where(Question.status == "draft")
    )
    published = await db.scalar(
        select(func.count()).select_from(Question).where(Question.status == "published")
    )
    concepts = await db.scalar(
        select(func.count(func.distinct(Question.concept_id))).where(
            Question.status == "published"
        )
    )
    active_jobs = await db.scalar(
        select(func.count())
        .select_from(GenerationJob)
        .where(GenerationJob.status.in_(("queued", "running")))
    )
    active_users = await db.scalar(
        select(func.count()).select_from(User).where(User.is_active.is_(True))
    )

    day = func.date_trunc(
        "day", func.timezone(settings.app_timezone, Attempt.at)
    ).label("day")
    rows = await db.execute(
        select(
            day,
            func.count().label("reviews"),
            func.count().filter(Attempt.correct.is_(True)).label("correct"),
        )
        .where(Attempt.at >= start, Attempt.grade.is_not(None))
        .group_by("day")
        .order_by("day")
    )
    by_day = {row.day.date().isoformat(): (row.reviews, row.correct) for row in rows}
    days: list[DayPoint] = []
    for offset in range(7):
        date = (start + timedelta(days=offset)).date().isoformat()
        reviews, correct = by_day.get(date, (0, 0))
        days.append(DayPoint(date=date, reviews=reviews, correct=correct))

    jobs = list(
        (
            await db.execute(
                select(GenerationJob).order_by(GenerationJob.id.desc()).limit(5)
            )
        ).scalars()
    )
    return OverviewOut(
        drafts=drafts or 0,
        jobs_active=active_jobs or 0,
        published_questions=published or 0,
        published_concepts=concepts or 0,
        users_active=active_users or 0,
        reviews_7d=days,
        recent_jobs=[JobOut.model_validate(job) for job in jobs],
    )
