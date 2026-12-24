from datetime import datetime
from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.db import get_db
from app.models import Concept, Question, Topic
from app.text import normalize_ws

router = APIRouter(
    prefix="/api/admin/concepts",
    tags=["admin"],
    dependencies=[Depends(require_admin)],
)


class ConceptIn(BaseModel):
    topic_id: int
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(default="", max_length=2000)


class ConceptPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    summary: str | None = Field(default=None, max_length=2000)


class ConceptOut(BaseModel):
    id: int
    topic_id: int
    topic_name: str
    title: str
    summary: str
    question_count: int
    created_at: datetime
    updated_at: datetime


class MergeIn(BaseModel):
    target_id: int
    source_ids: list[int] = Field(min_length=1)


class MergeOut(BaseModel):
    id: int
    moved: int
    removed: int


def _out(concept: Concept, topic_name: str, question_count: int) -> ConceptOut:
    return ConceptOut(
        id=concept.id,
        topic_id=concept.topic_id,
        topic_name=topic_name,
        title=concept.title,
        summary=concept.summary,
        question_count=question_count,
        created_at=concept.created_at,
        updated_at=concept.updated_at,
    )


async def _count_questions(db: AsyncSession, concept_ids: list[int]) -> dict[int, int]:
    if not concept_ids:
        return {}
    rows = await db.execute(
        select(Question.concept_id, func.count())
        .where(Question.concept_id.in_(concept_ids))
        .group_by(Question.concept_id)
    )
    return {concept_id: total for concept_id, total in rows.all()}


async def _get(db: AsyncSession, concept_id: int) -> Concept:
    concept = await db.get(Concept, concept_id)
    if concept is None:
        raise HTTPException(status_code=404, detail="Concept not found")
    return concept


async def _out_one(db: AsyncSession, concept: Concept) -> ConceptOut:
    topic = await db.get(Topic, concept.topic_id)
    assert topic is not None
    counts = await _count_questions(db, [concept.id])
    return _out(concept, topic.name, counts.get(concept.id, 0))


@router.get("", response_model=list[ConceptOut])
async def list_concepts(
    topic_id: int | None = None,
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[ConceptOut]:
    stmt = (
        select(Concept, Topic.name)
        .join(Topic, Topic.id == Concept.topic_id)
        .order_by(Concept.topic_id, Concept.id)
        .limit(limit)
        .offset(offset)
    )
    if topic_id is not None:
        stmt = stmt.where(Concept.topic_id == topic_id)
    if q and q.strip():
        stmt = stmt.where(Concept.title.ilike(f"%{q.strip()}%"))
    rows = (await db.execute(stmt)).all()
    counts = await _count_questions(db, [concept.id for concept, _ in rows])
    return [
        _out(concept, topic_name, counts.get(concept.id, 0))
        for concept, topic_name in rows
    ]


@router.post("/merge", response_model=MergeOut)
async def merge_concepts(body: MergeIn, db: AsyncSession = Depends(get_db)) -> MergeOut:
    target = await _get(db, body.target_id)
    source_ids = {source_id for source_id in body.source_ids}
    if target.id in source_ids:
        raise HTTPException(status_code=422, detail="target_id cannot also be a source")
    if len(source_ids) != len(body.source_ids):
        raise HTTPException(status_code=422, detail="Duplicate source_ids")
    sources = list(
        (
            await db.execute(
                select(Concept).where(Concept.id.in_(source_ids)).with_for_update()
            )
        ).scalars()
    )
    if len(sources) != len(source_ids):
        raise HTTPException(status_code=404, detail="Concept not found")
    if any(source.topic_id != target.topic_id for source in sources):
        raise HTTPException(
            status_code=422, detail="Concepts must be in the same topic"
        )
    result = cast(
        CursorResult[Any],
        await db.execute(
            update(Question)
            .where(Question.concept_id.in_(source_ids))
            .values(concept_id=target.id)
        ),
    )
    moved = result.rowcount or 0
    for source in sources:
        await db.delete(source)
    await db.commit()
    return MergeOut(id=target.id, moved=moved, removed=len(sources))


@router.get("/{concept_id}", response_model=ConceptOut)
async def get_concept(
    concept_id: int, db: AsyncSession = Depends(get_db)
) -> ConceptOut:
    return await _out_one(db, await _get(db, concept_id))


@router.post("", response_model=ConceptOut, status_code=201)
async def add_concept(
    body: ConceptIn, db: AsyncSession = Depends(get_db)
) -> ConceptOut:
    topic = await db.get(Topic, body.topic_id)
    if topic is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    concept = Concept(
        topic_id=body.topic_id,
        title=normalize_ws(body.title),
        summary=normalize_ws(body.summary) if body.summary else "",
    )
    if not concept.title:
        raise HTTPException(status_code=422, detail="Title must not be blank")
    db.add(concept)
    await db.commit()
    await db.refresh(concept)
    return _out(concept, topic.name, 0)


@router.patch("/{concept_id}", response_model=ConceptOut)
async def patch_concept(
    concept_id: int, body: ConceptPatch, db: AsyncSession = Depends(get_db)
) -> ConceptOut:
    concept = await _get(db, concept_id)
    if body.title is not None:
        title = normalize_ws(body.title)
        if not title:
            raise HTTPException(status_code=422, detail="Title must not be blank")
        concept.title = title
    if body.summary is not None:
        concept.summary = normalize_ws(body.summary) if body.summary else ""
    await db.commit()
    await db.refresh(concept)
    return await _out_one(db, concept)


@router.delete("/{concept_id}", status_code=204)
async def delete_concept(
    concept_id: int, db: AsyncSession = Depends(get_db)
) -> Response:
    concept = await _get(db, concept_id)
    counts = await _count_questions(db, [concept.id])
    if counts.get(concept.id, 0):
        raise HTTPException(status_code=409, detail="Concept still has questions")
    await db.delete(concept)
    await db.commit()
    return Response(status_code=204)
