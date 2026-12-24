from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user
from app.clock import utcnow
from app.db import get_db
from app.insights import Assessment, knowledge
from app.models import User

router = APIRouter(prefix="/api", tags=["insights"])


class TopicInsightOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    topic_id: int
    topic_name: str
    attempts: int
    accuracy: float | None
    confidence_index: float | None
    assessment: Assessment


class BlindSpotOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    concept_id: int
    concept_title: str
    topic_id: int
    topic_name: str
    count: int
    last_at: datetime
    avg_confidence: float
    question_ids: list[int]


class KnowledgeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    window_days: int
    topics: list[TopicInsightOut]
    blind_spots: list[BlindSpotOut]


@router.get("/insights/knowledge", response_model=KnowledgeOut)
async def get_knowledge(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeOut:
    report = await knowledge(db, user_id=user.id, now=utcnow())
    return KnowledgeOut.model_validate(report)
