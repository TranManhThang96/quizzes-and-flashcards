"""Duyệt candidate: sửa, bỏ và commit thành `questions` (tạm mỗi candidate một concept)."""

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.questions import QuestionOut, question_out
from app.auth.deps import require_admin
from app.clock import utcnow
from app.config import Settings
from app.content import (
    Level,
    content_hash,
    default_mastery,
    legacy_format,
    parse_content,
    question_title,
)
from app.content import content_key as build_content_key
from app.db import get_db
from app.dedupe import find_matches
from app.embeddings import EmbeddingError
from app.models import Concept, GenerationCandidate, GenerationJob, Question

router = APIRouter(
    prefix="/api/admin/jobs", tags=["admin"], dependencies=[Depends(require_admin)]
)

CandidateStatus = Literal["pending", "saved", "discarded"]


class SimilarOut(BaseModel):
    question_id: int
    topic_id: int
    topic_name: str
    level: str
    format: str
    title: str
    status: str
    similarity: float
    source: str
    same_topic: bool
    blocking: bool


class CandidateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    job_id: int
    level: str
    kind: str
    content: dict[str, Any]
    content_hash: str
    status: str
    similar: list[SimilarOut]
    similarity: float | None
    blocking: bool


class CandidatePatch(BaseModel):
    level: Level | None = None
    content: dict[str, Any] | None = None


class CommitItem(BaseModel):
    candidate_id: int
    include: bool = True
    level: Level | None = None
    content: dict[str, Any] | None = None
    force: bool = False


class CommitIn(BaseModel):
    publish: bool = False
    items: list[CommitItem] = Field(min_length=1)


class SkippedOut(BaseModel):
    candidate_id: int
    reason: str
    question_id: int | None = None


class CommitOut(BaseModel):
    saved: int
    skipped: list[SkippedOut]
    items: list[QuestionOut]


def _validated(format_: str, raw: dict[str, Any]) -> Any:
    try:
        return parse_content(format_, raw)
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


async def _get_job(db: AsyncSession, job_id: int) -> GenerationJob:
    job = await db.get(GenerationJob, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


async def _embedding_or_none(request: Request, texts: list[str]) -> list[float] | None:
    embedder = getattr(request.app.state, "embedder", None)
    if embedder is None or not texts:
        return None
    try:
        return (await embedder.embed(texts))[0]
    except EmbeddingError:
        return None


async def _annotate(
    db: AsyncSession,
    candidate: GenerationCandidate,
    *,
    job: GenerationJob,
    settings: Settings,
) -> None:
    format_ = legacy_format(candidate.kind, candidate.content)
    matches = await find_matches(
        db,
        format=format_,
        topic_id=job.topic_id,
        key=candidate.content_key,
        content_hash_value=candidate.content_hash,
        embedding=candidate.embedding,
        settings=settings,
    )
    candidate.similar = [match.as_dict() for match in matches]
    candidate.similarity = matches[0].similarity if matches else None
    candidate.similarity_source = matches[0].source if matches else None
    candidate.blocking = any(match.blocking for match in matches)


@router.get("/{job_id}/candidates", response_model=list[CandidateOut])
async def list_candidates(
    job_id: int,
    status: CandidateStatus | None = None,
    db: AsyncSession = Depends(get_db),
) -> list[GenerationCandidate]:
    await _get_job(db, job_id)
    statement = (
        select(GenerationCandidate)
        .where(GenerationCandidate.job_id == job_id)
        .order_by(GenerationCandidate.id)
    )
    if status is None:
        statement = statement.where(GenerationCandidate.status != "discarded")
    else:
        statement = statement.where(GenerationCandidate.status == status)
    return list((await db.execute(statement)).scalars())


@router.patch("/{job_id}/candidates/{candidate_id}", response_model=CandidateOut)
async def patch_candidate(
    job_id: int,
    candidate_id: int,
    body: CandidatePatch,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> GenerationCandidate:
    job = await _get_job(db, job_id)
    candidate = await db.get(GenerationCandidate, candidate_id)
    if candidate is None or candidate.job_id != job_id:
        raise HTTPException(status_code=404, detail="Candidate not found")
    if candidate.status != "pending":
        raise HTTPException(status_code=409, detail="Candidate already reviewed")

    if body.level is not None:
        candidate.level = body.level
    if body.content is not None:
        format_ = legacy_format(candidate.kind, body.content)
        parsed = _validated(format_, body.content)
        stored = parsed.model_dump()
        if candidate.kind == "question":
            stored["type"] = body.content.get("type", "mcq")
        candidate.content = stored
        candidate.content_key = build_content_key(format_, parsed)
        candidate.content_hash = content_hash(format_, parsed)
        candidate.embedding = await _embedding_or_none(request, [candidate.content_key])
    await _annotate(db, candidate, job=job, settings=request.app.state.settings)
    await db.commit()
    await db.refresh(candidate)
    return candidate


@router.delete("/{job_id}/candidates/{candidate_id}", status_code=204)
async def discard_candidate(
    job_id: int, candidate_id: int, db: AsyncSession = Depends(get_db)
) -> Response:
    await _get_job(db, job_id)
    candidate = await db.get(GenerationCandidate, candidate_id)
    if candidate is None or candidate.job_id != job_id:
        raise HTTPException(status_code=404, detail="Candidate not found")
    if candidate.status == "saved":
        raise HTTPException(status_code=409, detail="Candidate already saved")
    candidate.status = "discarded"
    await db.commit()
    return Response(status_code=204)


@router.post("/{job_id}/commit", response_model=CommitOut)
async def commit(
    job_id: int,
    body: CommitIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> CommitOut:
    job = await _get_job(db, job_id)
    if job.status != "succeeded":
        raise HTTPException(status_code=409, detail="Job has not finished generating")
    settings: Settings = request.app.state.settings

    candidates = {
        candidate.id: candidate
        for candidate in (
            await db.execute(
                select(GenerationCandidate).where(GenerationCandidate.job_id == job_id)
            )
        ).scalars()
    }
    saved = 0
    skipped: list[SkippedOut] = []
    created: list[tuple[Question, str]] = []

    for entry in body.items:
        candidate = candidates.get(entry.candidate_id)
        if candidate is None:
            skipped.append(
                SkippedOut(candidate_id=entry.candidate_id, reason="missing")
            )
            continue
        if not entry.include:
            if candidate.status == "pending":
                candidate.status = "discarded"
            continue
        if candidate.status == "saved":
            continue
        if candidate.status != "pending":
            skipped.append(SkippedOut(candidate_id=candidate.id, reason="missing"))
            continue

        raw_content = entry.content or candidate.content
        format_ = legacy_format(candidate.kind, raw_content)
        parsed = _validated(format_, raw_content)
        level = entry.level or candidate.level
        key = build_content_key(format_, parsed)
        digest = content_hash(format_, parsed)
        vector = candidate.embedding
        if entry.content is not None:
            vector = await _embedding_or_none(request, [key])

        matches = await find_matches(
            db,
            format=format_,
            topic_id=job.topic_id,
            key=key,
            content_hash_value=digest,
            embedding=vector,
            settings=settings,
        )
        blocking = [match for match in matches if match.blocking]
        if blocking:
            candidate.status = "discarded"
            skipped.append(
                SkippedOut(
                    candidate_id=candidate.id,
                    reason="duplicate",
                    question_id=blocking[0].question_id,
                )
            )
            continue
        warnings = [match for match in matches if not match.blocking]
        if warnings and not entry.force:
            raise HTTPException(
                status_code=422,
                detail={
                    "message": "Similar questions found",
                    "candidate_id": candidate.id,
                    "matches": [match.as_dict() for match in warnings],
                },
            )

        concept_title = question_title(format_, parsed.model_dump())
        concept = Concept(topic_id=job.topic_id, title=concept_title, summary="")
        db.add(concept)
        await db.flush()
        statement = (
            pg_insert(Question)
            .values(
                topic_id=job.topic_id,
                concept_id=concept.id,
                format=format_,
                mastery_level=default_mastery(format_),
                level=level,
                content=parsed.model_dump(),
                status="published" if body.publish else "draft",
                source_id=job.source_id,
                content_hash=digest,
                content_key=key,
                embedding=vector,
            )
            .on_conflict_do_nothing(index_elements=["topic_id", "content_hash"])
            .returning(Question)
        )
        question = (await db.execute(statement)).scalar_one_or_none()
        if question is None:
            # Exact duplicate inside the topic: drop the concept we just made.
            await db.delete(concept)
            candidate.status = "discarded"
            skipped.append(SkippedOut(candidate_id=candidate.id, reason="duplicate"))
            continue
        candidate.status = "saved"
        saved += 1
        created.append((question, concept_title))

    job.reviewed_at = job.reviewed_at or utcnow()
    await db.commit()
    for question, _ in created:
        await db.refresh(question)
    return CommitOut(
        saved=saved,
        skipped=skipped,
        items=[question_out(question, title) for question, title in created],
    )
