from datetime import datetime
from typing import Any, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.attempts import (
    AttemptAlreadyGraded,
    AttemptNotFound,
    AttemptResult,
    InvalidAttempt,
    confirm_grade,
    record_attempt,
)
from app.auth.deps import get_current_user
from app.clock import utcnow
from app.content import (
    CHOICE_FORMATS,
    OPEN_FORMATS,
    Format,
    Level,
    public_content,
)
from app.db import get_db
from app.models import AiEvaluation, Question, User
from app.planner import QueueCard, build_queue, wrong_cards
from app.reviews import stats
from app.srs import Confidence, Grade

router = APIRouter(prefix="/api", tags=["study"])


class QueueCardOut(BaseModel):
    question_id: int
    concept_id: int
    concept_title: str
    topic_id: int
    topic_name: str
    format: Format
    mastery_level: int
    level: str
    content: dict[str, Any]
    is_new: bool
    due_at: datetime | None
    reason: str


class RevealOut(BaseModel):
    question_id: int
    back: str | None = None
    meaning: str | None = None
    ipa: str | None = None
    examples: list[str] | None = None


class AttemptIn(BaseModel):
    question_id: int
    context: Literal["study", "wrong_queue"] = "study"
    confidence: Confidence
    answer: str | None = None
    text: str | None = None
    grade: Grade | None = None


class GradeIn(BaseModel):
    grade: Grade
    score: float | None = Field(default=None, ge=0, le=10)


class CriterionOut(BaseModel):
    name: str
    score: float
    max: float
    rationale: str


class EvaluationOut(BaseModel):
    criteria: list[CriterionOut]
    total_score: float
    suggested_grade: Grade | None
    feedback: str
    source: str


class AttemptOut(BaseModel):
    id: int
    question_id: int
    confidence: int | None
    answer: Any
    correct: bool | None
    grade: Grade | None
    score: float | None
    explanation: str | None = None
    evaluation: EvaluationOut | None = None
    needs_self_grade: bool
    reference_answer: str | None = None
    key_points: list[str] | None = None
    tradeoffs: list[str] | None = None


class StatsOut(BaseModel):
    due_today: int
    new_remaining: int
    reviews_today: int
    accuracy_7d: float
    streak_days: int


def _card_out(card: QueueCard) -> QueueCardOut:
    question = card.question
    return QueueCardOut(
        question_id=question.id,
        concept_id=question.concept_id,
        concept_title=card.concept_title,
        topic_id=question.topic_id,
        topic_name=card.topic_name,
        format=question.format,
        mastery_level=question.mastery_level,
        level=question.level,
        content=public_content(question.format, question.content),
        is_new=card.is_new,
        due_at=card.due_at,
        reason=card.reason,
    )


def _evaluation_out(row: AiEvaluation) -> EvaluationOut:
    return EvaluationOut(
        criteria=[CriterionOut.model_validate(item) for item in row.criteria],
        total_score=row.total_score,
        suggested_grade=row.suggested_grade,
        feedback=row.feedback,
        source=row.source,
    )


def _attempt_out(result: AttemptResult) -> AttemptOut:
    attempt = result.attempt
    question = result.question
    content = question.content
    is_open = question.format in OPEN_FORMATS
    is_choice = question.format in CHOICE_FORMATS
    return AttemptOut(
        id=attempt.id,
        question_id=attempt.question_id,
        confidence=attempt.confidence,
        answer=attempt.answer,
        correct=attempt.correct,
        grade=attempt.grade,
        score=attempt.score,
        explanation=content.get("explanation") if is_choice else None,
        evaluation=_evaluation_out(result.evaluation) if result.evaluation else None,
        needs_self_grade=is_open and attempt.grade is None,
        reference_answer=content.get("reference_answer") if is_open else None,
        key_points=content.get("key_points") if is_open else None,
        tradeoffs=content.get("tradeoffs") if is_open else None,
    )


async def _published_question(db: AsyncSession, question_id: int) -> Question:
    question = await db.get(Question, question_id)
    if question is None or question.status != "published":
        raise HTTPException(status_code=404, detail="Question not found")
    return question


@router.post("/study/questions/{question_id}/reveal", response_model=RevealOut)
async def reveal(
    question_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RevealOut:
    question = await _published_question(db, question_id)
    content = question.content
    if question.format == "flashcard":
        return RevealOut(question_id=question.id, back=content["back"])
    if question.format == "vocab":
        return RevealOut(
            question_id=question.id,
            meaning=content["meaning"],
            ipa=content.get("ipa", ""),
            examples=content.get("examples", []),
        )
    raise HTTPException(status_code=404, detail="Question has no card back")


@router.post("/study/attempts", response_model=AttemptOut)
async def create_attempt(
    body: AttemptIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    question = await _published_question(db, body.question_id)
    if question.format in CHOICE_FORMATS:
        answer = body.answer
        grade = None
    elif question.format in OPEN_FORMATS:
        answer = body.text
        grade = None
    else:
        answer = None
        grade = body.grade
    try:
        result = await record_attempt(
            db,
            user_id=user.id,
            question=question,
            context=body.context,
            confidence=body.confidence,
            answer=answer,
            now=utcnow(),
            grade=grade,
        )
    except InvalidAttempt as exc:
        await db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    await db.commit()
    return _attempt_out(result)


@router.post("/study/attempts/{attempt_id}/grade", response_model=AttemptOut)
async def grade_attempt(
    attempt_id: int,
    body: GradeIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    try:
        result = await confirm_grade(
            db,
            user_id=user.id,
            attempt_id=attempt_id,
            grade=body.grade,
            score=body.score,
            now=utcnow(),
        )
    except AttemptNotFound as exc:
        raise HTTPException(status_code=404, detail="Attempt not found") from exc
    except AttemptAlreadyGraded as exc:
        raise HTTPException(status_code=409, detail="Attempt already graded") from exc
    await db.commit()
    return _attempt_out(result)


@router.get("/study/queue", response_model=list[QueueCardOut])
async def queue(
    request: Request,
    limit: int = Query(default=30, ge=1, le=100),
    topic_id: int | None = None,
    level: Level | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[QueueCardOut]:
    tz = ZoneInfo(request.app.state.settings.app_timezone)
    cards = await build_queue(
        db,
        user=user,
        now=utcnow(),
        tz=tz,
        limit=limit,
        topic_id=topic_id,
        level=level,
    )
    return [_card_out(card) for card in cards]


@router.get("/review/wrong", response_model=list[QueueCardOut])
async def wrong(
    limit: int = Query(default=30, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[QueueCardOut]:
    cards = await wrong_cards(db, user_id=user.id, now=utcnow(), limit=limit)
    return [_card_out(card) for card in cards]


@router.get("/stats", response_model=StatsOut)
async def get_stats(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StatsOut:
    tz = ZoneInfo(request.app.state.settings.app_timezone)
    result = await stats(db, user=user, now=utcnow(), tz=tz)
    return StatsOut(**result.__dict__)
