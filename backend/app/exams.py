from dataclasses import dataclass

from pydantic import BaseModel, Field
from sqlalchemy import Float, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import CHOICE_FORMATS, Level
from app.models import Attempt, Question


class BuildLine(BaseModel):
    topic_id: int
    level: Level
    count: int = Field(ge=1, le=200)


@dataclass(frozen=True)
class LineSelection:
    topic_id: int
    level: str
    requested: int
    available: int
    selected: list[int]


async def select_for_config(
    db: AsyncSession, lines: list[BuildLine], *, prefer_weak: bool
) -> list[LineSelection]:
    """Pick choice questions for every (topic, level) row, never borrowing."""
    selections: list[LineSelection] = []
    for line in lines:
        total = func.count(Attempt.id)
        wrong = func.count(Attempt.id).filter(Attempt.correct.is_(False))
        stmt = (
            select(Question.id)
            .outerjoin(Attempt, Attempt.question_id == Question.id)
            .where(
                Question.topic_id == line.topic_id,
                Question.level == line.level,
                Question.format.in_(CHOICE_FORMATS),
                Question.status == "published",
            )
            .group_by(Question.id)
        )
        if prefer_weak:
            ratio = wrong.cast(Float) / func.nullif(total, 0)
            stmt = stmt.order_by(ratio.desc().nulls_last(), func.random())
        else:
            stmt = stmt.order_by(func.random())
        ids = list((await db.execute(stmt)).scalars())
        selections.append(
            LineSelection(
                topic_id=line.topic_id,
                level=line.level,
                requested=line.count,
                available=len(ids),
                selected=ids[: line.count],
            )
        )
    return selections
