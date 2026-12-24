from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user
from app.clock import utcnow
from app.db import get_db
from app.models import (
    Attempt,
    AttemptAnswer,
    Exam,
    ExamAttempt,
    ExamItem,
    Question,
    User,
)
from app.reviews import update_review_state
from app.srs import Grade

router = APIRouter(prefix="/api", tags=["exams"])


class ExamSummary(BaseModel):
    id: int
    title: str
    item_count: int
    best_score: int | None
    attempt_count: int
    last_attempt_id: int | None


class PublicItem(BaseModel):
    question_id: int
    position: int
    topic_id: int
    level: str
    question_type: str
    prompt: str
    options: list[str]


class ExamDetail(BaseModel):
    id: int
    title: str
    items: list[PublicItem]


class AttemptItem(PublicItem):
    saved_answer: str | None
    correct: bool | None
    answer: str | None
    explanation: str | None


class AttemptOut(BaseModel):
    id: int
    exam_id: int
    submitted_at: datetime | None
    score: int | None
    items: list[AttemptItem]


class AnswerIn(BaseModel):
    answer: str = Field(max_length=2000)


def _public_item(question: Question, position: int) -> PublicItem:
    content: dict[str, Any] = question.content
    return PublicItem(
        question_id=question.id,
        position=position,
        topic_id=question.topic_id,
        level=question.level,
        question_type=question.format,
        prompt=content["prompt"],
        options=content["options"],
    )


async def _published_exam(db: AsyncSession, exam_id: int) -> Exam:
    exam = await db.get(Exam, exam_id)
    if exam is None or exam.status != "published":
        raise HTTPException(status_code=404, detail="Exam not found")
    return exam


async def _own_attempt(
    db: AsyncSession, attempt_id: int, user_id: int, *, lock: bool = False
) -> ExamAttempt:
    stmt = select(ExamAttempt).where(ExamAttempt.id == attempt_id)
    if lock:
        # Serialises concurrent submit/save requests for the same attempt.
        stmt = stmt.with_for_update()
    attempt = (await db.execute(stmt)).scalar_one_or_none()
    if attempt is None or attempt.user_id != user_id:
        raise HTTPException(status_code=404, detail="Attempt not found")
    return attempt


async def _attempt_out(db: AsyncSession, attempt: ExamAttempt) -> AttemptOut:
    rows = (
        await db.execute(
            select(ExamItem.position, Question)
            .join(Question, Question.id == ExamItem.question_id)
            .where(ExamItem.exam_id == attempt.exam_id)
            .order_by(ExamItem.position)
        )
    ).all()
    answers = {
        answer.question_id: answer
        for answer in (
            await db.execute(
                select(AttemptAnswer).where(AttemptAnswer.attempt_id == attempt.id)
            )
        ).scalars()
    }
    submitted = attempt.submitted_at is not None
    items: list[AttemptItem] = []
    for position, question in rows:
        public = _public_item(question, position)
        saved = answers.get(question.id)
        items.append(
            AttemptItem(
                **public.model_dump(),
                saved_answer=saved.answer if saved is not None else None,
                correct=saved.correct if submitted and saved is not None else None,
                # Snapshot written at submit time, not the live question: editing
                # a question later must not rewrite an old attempt's result.
                answer=saved.answer_text if submitted and saved is not None else None,
                explanation=(
                    saved.explanation_text if submitted and saved is not None else None
                ),
            )
        )
    return AttemptOut(
        id=attempt.id,
        exam_id=attempt.exam_id,
        submitted_at=attempt.submitted_at,
        score=attempt.score,
        items=items,
    )


@router.get("/exams", response_model=list[ExamSummary])
async def list_exams(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[ExamSummary]:
    submitted = (
        ExamAttempt.exam_id == Exam.id,
        ExamAttempt.user_id == user.id,
        ExamAttempt.submitted_at.is_not(None),
    )
    best = select(func.max(ExamAttempt.score)).where(*submitted).scalar_subquery()
    count = (
        select(func.count())
        .select_from(ExamAttempt)
        .where(*submitted)
        .scalar_subquery()
    )
    last = (
        select(ExamAttempt.id)
        .where(*submitted)
        .order_by(ExamAttempt.submitted_at.desc())
        .limit(1)
        .scalar_subquery()
    )
    stmt = (
        select(Exam, func.count(ExamItem.question_id), best, count, last)
        .outerjoin(ExamItem, ExamItem.exam_id == Exam.id)
        .where(Exam.status == "published")
        .group_by(Exam.id)
        .order_by(Exam.id)
    )
    return [
        ExamSummary(
            id=exam.id,
            title=exam.title,
            item_count=item_count,
            best_score=best_score,
            attempt_count=attempt_count,
            last_attempt_id=last_attempt_id,
        )
        for exam, item_count, best_score, attempt_count, last_attempt_id in (
            await db.execute(stmt)
        ).all()
    ]


@router.get("/exams/{exam_id}", response_model=ExamDetail)
async def get_exam(
    exam_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ExamDetail:
    exam = await _published_exam(db, exam_id)
    rows = (
        await db.execute(
            select(ExamItem.position, Question)
            .join(Question, Question.id == ExamItem.question_id)
            .where(ExamItem.exam_id == exam.id)
            .order_by(ExamItem.position)
        )
    ).all()
    return ExamDetail(
        id=exam.id,
        title=exam.title,
        items=[_public_item(question, position) for position, question in rows],
    )


@router.post("/exams/{exam_id}/attempts", response_model=AttemptOut, status_code=201)
async def start_attempt(
    exam_id: int,
    response: Response,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    user_id = user.id
    exam = await _published_exam(db, exam_id)
    existing = (
        (
            await db.execute(
                select(ExamAttempt)
                .where(
                    ExamAttempt.user_id == user_id,
                    ExamAttempt.exam_id == exam.id,
                    ExamAttempt.submitted_at.is_(None),
                )
                .order_by(ExamAttempt.id.desc())
            )
        )
        .scalars()
        .first()
    )
    if existing is not None:
        response.status_code = 200
        return await _attempt_out(db, existing)
    attempt = ExamAttempt(user_id=user_id, exam_id=exam.id)
    db.add(attempt)
    try:
        await db.commit()
    except IntegrityError:
        # Two requests opened an attempt at the same time. The partial unique
        # index `uq_exam_attempts_open` lets exactly one win; return its row.
        await db.rollback()
        winner = (
            (
                await db.execute(
                    select(ExamAttempt).where(
                        ExamAttempt.user_id == user_id,
                        ExamAttempt.exam_id == exam_id,
                        ExamAttempt.submitted_at.is_(None),
                    )
                )
            )
            .scalars()
            .first()
        )
        if winner is None:
            raise HTTPException(
                status_code=409, detail="Attempt already submitted"
            ) from None
        response.status_code = 200
        return await _attempt_out(db, winner)
    return await _attempt_out(db, attempt)


@router.get("/attempts/{attempt_id}", response_model=AttemptOut)
async def get_attempt(
    attempt_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    return await _attempt_out(db, await _own_attempt(db, attempt_id, user.id))


@router.put("/attempts/{attempt_id}/answers/{question_id}", status_code=204)
async def save_answer(
    attempt_id: int,
    question_id: int,
    body: AnswerIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    attempt = await _own_attempt(db, attempt_id, user.id, lock=True)
    if attempt.submitted_at is not None:
        raise HTTPException(status_code=409, detail="Attempt already submitted")
    belongs = (
        await db.execute(
            select(ExamItem).where(
                ExamItem.exam_id == attempt.exam_id,
                ExamItem.question_id == question_id,
            )
        )
    ).scalar_one_or_none()
    if belongs is None:
        raise HTTPException(status_code=404, detail="Question not in this exam")
    question = await db.get(Question, question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    if body.answer not in question.content.get("options", []):
        raise HTTPException(status_code=422, detail="Answer must be an option")
    row = await db.get(AttemptAnswer, (attempt.id, question_id))
    now = utcnow()
    if row is None:
        db.add(
            AttemptAnswer(
                attempt_id=attempt.id,
                question_id=question_id,
                answer=body.answer,
                answered_at=now,
            )
        )
    else:
        row.answer = body.answer
        row.answered_at = now
    await db.commit()
    return Response(status_code=204)


@router.post("/attempts/{attempt_id}/submit", response_model=AttemptOut)
async def submit_attempt(
    attempt_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    attempt = await _own_attempt(db, attempt_id, user.id, lock=True)
    if attempt.submitted_at is not None:
        raise HTTPException(status_code=409, detail="Attempt already submitted")
    questions = list(
        (
            await db.execute(
                select(Question)
                .join(ExamItem, ExamItem.question_id == Question.id)
                .where(ExamItem.exam_id == attempt.exam_id)
            )
        ).scalars()
    )
    answers = {
        answer.question_id: answer
        for answer in (
            await db.execute(
                select(AttemptAnswer).where(AttemptAnswer.attempt_id == attempt.id)
            )
        ).scalars()
    }
    now = utcnow()
    correct_count = 0
    for question in questions:
        row = answers.get(question.id)
        correct = row is not None and row.answer == question.content.get("answer")
        if correct:
            correct_count += 1
        answer_value = row.answer if row is not None else None
        if row is None:
            db.add(
                AttemptAnswer(
                    attempt_id=attempt.id,
                    question_id=question.id,
                    answer=None,
                    correct=correct,
                    answer_text=question.content.get("answer"),
                    explanation_text=question.content.get("explanation", ""),
                    answered_at=now,
                )
            )
        else:
            row.correct = correct
            row.answer_text = question.content.get("answer")
            row.explanation_text = question.content.get("explanation", "")
        grade: Grade = "good" if correct else "again"
        db.add(
            Attempt(
                user_id=user.id,
                question_id=question.id,
                context="exam",
                answer=answer_value,
                confidence=None,
                correct=correct,
                score=None,
                grade=grade,
                exam_attempt_id=attempt.id,
                at=now,
            )
        )
        await update_review_state(
            db, user_id=user.id, question_id=question.id, grade=grade, now=now
        )
    attempt.submitted_at = now
    attempt.score = int(100 * correct_count / len(questions) + 0.5) if questions else 0
    await db.commit()
    return await _attempt_out(db, attempt)
