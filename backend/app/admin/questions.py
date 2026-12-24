from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, ValidationError, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.config import Settings
from app.content import (
    CHOICE_FORMATS,
    Content,
    Format,
    Level,
    MasteryLevel,
    QuestionStatus,
    content_hash,
    content_key,
    parse_content,
)
from app.db import get_db
from app.dedupe import find_matches
from app.embeddings import EmbeddingError
from app.models import Concept, Exam, ExamItem, Question, Topic

router = APIRouter(
    prefix="/api/admin/questions",
    tags=["admin"],
    dependencies=[Depends(require_admin)],
)


class ConceptDraft(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(default="", max_length=2000)


class QuestionIn(BaseModel):
    topic_id: int
    concept_id: int | None = None
    concept: ConceptDraft | None = None
    format: Format
    mastery_level: MasteryLevel
    level: Level
    content: dict[str, Any]
    force: bool = False

    @model_validator(mode="after")
    def _one_concept(self) -> "QuestionIn":
        if (self.concept_id is None) == (self.concept is None):
            raise ValueError("Provide exactly one of concept_id or concept")
        return self


class QuestionPatch(BaseModel):
    level: Level | None = None
    mastery_level: MasteryLevel | None = None
    concept_id: int | None = None
    content: dict[str, Any] | None = None
    force: bool = False


class DuplicateIn(BaseModel):
    topic_id: int
    format: Format
    content: dict[str, Any]
    exclude_question_id: int | None = None


class DuplicateOut(BaseModel):
    matches: list[dict[str, Any]]
    blocking: bool


class QuestionOut(BaseModel):
    id: int
    topic_id: int
    concept_id: int
    concept_title: str
    format: str
    mastery_level: int
    level: str
    content: dict[str, Any]
    status: str
    content_hash: str
    source_id: int | None
    created_at: datetime
    updated_at: datetime


def question_out(question: Question, concept_title: str) -> QuestionOut:
    return QuestionOut(
        id=question.id,
        topic_id=question.topic_id,
        concept_id=question.concept_id,
        concept_title=concept_title,
        format=question.format,
        mastery_level=question.mastery_level,
        level=question.level,
        content=question.content,
        status=question.status,
        content_hash=question.content_hash,
        source_id=question.source_id,
        created_at=question.created_at,
        updated_at=question.updated_at,
    )


def _validated(format: str, raw: dict[str, Any]) -> Content:
    try:
        return parse_content(format, raw)
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "Invalid content",
                "errors": [
                    {"loc": list(error["loc"]), "msg": error["msg"]}
                    for error in exc.errors()
                ],
            },
        ) from exc


async def _question_or_404(db: AsyncSession, question_id: int) -> Question:
    question = await db.get(Question, question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    return question


async def _concept_or_404(db: AsyncSession, concept_id: int, topic_id: int) -> Concept:
    concept = await db.get(Concept, concept_id)
    if concept is None:
        raise HTTPException(status_code=404, detail="Concept not found")
    if concept.topic_id != topic_id:
        raise HTTPException(status_code=422, detail="Concept belongs to another topic")
    return concept


async def _answer_is_locked(db: AsyncSession, question: Question) -> bool:
    if question.format not in CHOICE_FORMATS:
        return False
    stmt = (
        select(func.count())
        .select_from(ExamItem)
        .join(Exam, Exam.id == ExamItem.exam_id)
        .where(ExamItem.question_id == question.id, Exam.status == "published")
    )
    return (await db.execute(stmt)).scalar_one() > 0


async def _embedding_or_none(request: Request, key: str) -> list[float] | None:
    embedder = getattr(request.app.state, "embedder", None)
    if embedder is None:
        return None
    try:
        return (await embedder.embed([key]))[0]
    except EmbeddingError:
        return None


async def _duplicate_state(
    request: Request,
    db: AsyncSession,
    *,
    topic_id: int,
    format: str,
    key: str,
    digest: str,
    exclude_question_id: int | None = None,
) -> tuple[list[float] | None, list[Any]]:
    settings: Settings = request.app.state.settings
    embedding = await _embedding_or_none(request, key)
    matches = await find_matches(
        db,
        format=format,
        topic_id=topic_id,
        key=key,
        content_hash_value=digest,
        embedding=embedding,
        exclude_question_id=exclude_question_id,
        settings=settings,
    )
    return embedding, matches


@router.get("", response_model=list[QuestionOut])
async def list_questions(
    status: QuestionStatus | None = None,
    topic_id: int | None = None,
    concept_id: int | None = None,
    format: Format | None = None,
    mastery_level: int | None = Query(default=None, ge=1, le=4),
    level: Level | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[QuestionOut]:
    stmt = (
        select(Question, Concept.title)
        .join(Concept, Concept.id == Question.concept_id)
        .order_by(Question.id.desc())
        .limit(limit)
        .offset(offset)
    )
    if status is not None:
        stmt = stmt.where(Question.status == status)
    if topic_id is not None:
        stmt = stmt.where(Question.topic_id == topic_id)
    if concept_id is not None:
        stmt = stmt.where(Question.concept_id == concept_id)
    if format is not None:
        stmt = stmt.where(Question.format == format)
    if mastery_level is not None:
        stmt = stmt.where(Question.mastery_level == mastery_level)
    if level is not None:
        stmt = stmt.where(Question.level == level)
    return [
        question_out(question, concept_title)
        for question, concept_title in (await db.execute(stmt)).all()
    ]


@router.post("/check-duplicate", response_model=DuplicateOut)
async def check_duplicate(
    body: DuplicateIn, request: Request, db: AsyncSession = Depends(get_db)
) -> DuplicateOut:
    parsed = _validated(body.format, body.content)
    key = content_key(body.format, parsed)
    digest = content_hash(body.format, parsed)
    _, matches = await _duplicate_state(
        request,
        db,
        topic_id=body.topic_id,
        format=body.format,
        key=key,
        digest=digest,
        exclude_question_id=body.exclude_question_id,
    )
    return DuplicateOut(
        matches=[match.as_dict() for match in matches],
        blocking=any(match.blocking for match in matches),
    )


@router.get("/{question_id}", response_model=QuestionOut)
async def get_question(
    question_id: int, db: AsyncSession = Depends(get_db)
) -> QuestionOut:
    question = await _question_or_404(db, question_id)
    concept = await db.get(Concept, question.concept_id)
    assert concept is not None
    return question_out(question, concept.title)


@router.post("", response_model=QuestionOut, status_code=201)
async def add_question(
    body: QuestionIn, request: Request, db: AsyncSession = Depends(get_db)
) -> QuestionOut:
    if await db.get(Topic, body.topic_id) is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    if body.concept_id is not None:
        concept = await _concept_or_404(db, body.concept_id, body.topic_id)
    else:
        concept = None
    parsed = _validated(body.format, body.content)
    key = content_key(body.format, parsed)
    digest = content_hash(body.format, parsed)
    embedding, matches = await _duplicate_state(
        request,
        db,
        topic_id=body.topic_id,
        format=body.format,
        key=key,
        digest=digest,
    )
    if any(match.blocking for match in matches):
        raise HTTPException(
            status_code=409, detail="This content already exists in the topic"
        )
    warnings = [match for match in matches if not match.blocking]
    if warnings and not body.force:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "Similar questions found",
                "matches": [m.as_dict() for m in warnings],
            },
        )
    if concept is None:
        assert body.concept is not None
        concept = Concept(
            topic_id=body.topic_id,
            title=body.concept.title.strip(),
            summary=body.concept.summary,
        )
        db.add(concept)
        await db.flush()
    question = Question(
        topic_id=body.topic_id,
        concept_id=concept.id,
        format=body.format,
        mastery_level=body.mastery_level,
        level=body.level,
        content=parsed.model_dump(),
        content_hash=digest,
        content_key=key,
        embedding=embedding,
    )
    db.add(question)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="This content already exists in the topic"
        ) from exc
    await db.commit()
    await db.refresh(question)
    return question_out(question, concept.title)


@router.patch("/{question_id}", response_model=QuestionOut)
async def patch_question(
    question_id: int,
    body: QuestionPatch,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> QuestionOut:
    question = await _question_or_404(db, question_id)
    concept = await db.get(Concept, question.concept_id)
    assert concept is not None
    if body.level is not None:
        question.level = body.level
    if body.mastery_level is not None:
        question.mastery_level = body.mastery_level
    if body.concept_id is not None:
        concept = await _concept_or_404(db, body.concept_id, question.topic_id)
        question.concept_id = concept.id
    if body.content is not None:
        parsed = _validated(question.format, body.content)
        new_content = parsed.model_dump()
        if question.format in CHOICE_FORMATS:
            old_answer = question.content.get("answer")
            if new_content.get("answer") != old_answer and await _answer_is_locked(
                db, question
            ):
                raise HTTPException(
                    status_code=409, detail="The answer is locked by a published exam"
                )
        key = content_key(question.format, parsed)
        digest = content_hash(question.format, parsed)
        embedding, matches = await _duplicate_state(
            request,
            db,
            topic_id=question.topic_id,
            format=question.format,
            key=key,
            digest=digest,
            exclude_question_id=question.id,
        )
        if any(match.blocking for match in matches):
            raise HTTPException(
                status_code=409, detail="This content already exists in the topic"
            )
        warnings = [match for match in matches if not match.blocking]
        if warnings and not body.force:
            raise HTTPException(
                status_code=422,
                detail={
                    "message": "Similar questions found",
                    "matches": [m.as_dict() for m in warnings],
                },
            )
        question.content = new_content
        question.content_hash = digest
        question.content_key = key
        question.embedding = embedding
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="This content already exists in the topic"
        ) from exc
    await db.commit()
    await db.refresh(question)
    return question_out(question, concept.title)


@router.post("/{question_id}/publish", response_model=QuestionOut)
async def publish_question(
    question_id: int, db: AsyncSession = Depends(get_db)
) -> QuestionOut:
    question = await _question_or_404(db, question_id)
    question.status = "published"
    await db.commit()
    await db.refresh(question)
    concept = await db.get(Concept, question.concept_id)
    assert concept is not None
    return question_out(question, concept.title)


@router.post("/{question_id}/archive", response_model=QuestionOut)
async def archive_question(
    question_id: int, db: AsyncSession = Depends(get_db)
) -> QuestionOut:
    question = await _question_or_404(db, question_id)
    question.status = "archived"
    await db.commit()
    await db.refresh(question)
    concept = await db.get(Concept, question.concept_id)
    assert concept is not None
    return question_out(question, concept.title)
