"""Duyệt candidate: sửa, bỏ và commit thành `items`."""

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.items import ItemOut
from app.auth.deps import require_admin
from app.clock import utcnow
from app.config import Settings
from app.content import Level, content_hash, parse_content
from app.content import content_key as build_content_key
from app.db import get_db
from app.dedupe import find_matches
from app.embeddings import EmbeddingError
from app.models import GenerationCandidate, GenerationJob, Item

router = APIRouter(
    prefix="/api/admin/jobs", tags=["admin"], dependencies=[Depends(require_admin)]
)

CandidateStatus = Literal["pending", "saved", "discarded"]


class SimilarOut(BaseModel):
    item_id: int
    topic_id: int
    topic_name: str
    level: str
    kind: str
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
    item_id: int | None = None


class CommitOut(BaseModel):
    saved: int
    skipped: list[SkippedOut]
    items: list[ItemOut]


def _validated(kind: str, raw: dict[str, Any]) -> Any:
    try:
        return parse_content(kind, raw)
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
    matches = await find_matches(
        db,
        kind=candidate.kind,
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
        parsed = _validated(candidate.kind, body.content)
        candidate.content = parsed.model_dump()
        candidate.content_key = build_content_key(candidate.kind, parsed)
        candidate.content_hash = content_hash(candidate.kind, parsed)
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
    created: list[Item] = []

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

        parsed = _validated(candidate.kind, entry.content or candidate.content)
        level = entry.level or candidate.level
        key = build_content_key(candidate.kind, parsed)
        digest = content_hash(candidate.kind, parsed)
        vector = candidate.embedding
        if entry.content is not None:
            vector = await _embedding_or_none(request, [key])

        matches = await find_matches(
            db,
            kind=candidate.kind,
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
                    item_id=blocking[0].item_id,
                )
            )
            continue
        warnings = [match for match in matches if not match.blocking]
        if warnings and not entry.force:
            raise HTTPException(
                status_code=422,
                detail={
                    "message": "Similar items found",
                    "candidate_id": candidate.id,
                    "matches": [match.as_dict() for match in warnings],
                },
            )

        statement = (
            pg_insert(Item)
            .values(
                topic_id=job.topic_id,
                level=level,
                kind=candidate.kind,
                content=parsed.model_dump(),
                status="published" if body.publish else "draft",
                source_id=job.source_id,
                content_hash=digest,
                content_key=key,
                embedding=vector,
            )
            .on_conflict_do_nothing(index_elements=["topic_id", "content_hash"])
            .returning(Item)
        )
        item = (await db.execute(statement)).scalar_one_or_none()
        if item is None:
            candidate.status = "discarded"
            skipped.append(SkippedOut(candidate_id=candidate.id, reason="duplicate"))
            continue
        candidate.status = "saved"
        saved += 1
        created.append(item)

    job.reviewed_at = job.reviewed_at or utcnow()
    await db.commit()
    for item in created:
        await db.refresh(item)
    return CommitOut(
        saved=saved,
        skipped=skipped,
        items=[ItemOut.model_validate(item) for item in created],
    )
