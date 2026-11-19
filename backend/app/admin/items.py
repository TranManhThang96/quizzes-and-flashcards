from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.config import Settings
from app.content import (
    Content,
    ItemStatus,
    Kind,
    Level,
    content_hash,
    content_key,
    parse_content,
)
from app.db import get_db
from app.dedupe import find_matches
from app.embeddings import EmbeddingError
from app.models import Exam, ExamItem, Item, Topic

router = APIRouter(
    prefix="/api/admin/items", tags=["admin"], dependencies=[Depends(require_admin)]
)


class ItemIn(BaseModel):
    topic_id: int
    level: Level
    kind: Kind
    content: dict[str, Any]
    force: bool = False


class ItemPatch(BaseModel):
    level: Level | None = None
    content: dict[str, Any] | None = None
    force: bool = False


class DuplicateIn(BaseModel):
    topic_id: int
    level: Level
    kind: Kind
    content: dict[str, Any]
    exclude_item_id: int | None = None


class DuplicateOut(BaseModel):
    matches: list[dict[str, Any]]
    blocking: bool


class ItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    topic_id: int
    level: str
    kind: str
    content: dict[str, Any]
    status: str
    content_hash: str
    source_id: int | None
    created_at: datetime
    updated_at: datetime


def _validated(kind: str, raw: dict[str, Any]) -> Content:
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


async def _get_item(db: AsyncSession, item_id: int) -> Item:
    item = await db.get(Item, item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


async def _answer_is_locked(db: AsyncSession, item: Item) -> bool:
    if item.kind != "question":
        return False
    stmt = (
        select(func.count())
        .select_from(ExamItem)
        .join(Exam, Exam.id == ExamItem.exam_id)
        .where(ExamItem.item_id == item.id, Exam.status == "published")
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
    kind: str,
    key: str,
    digest: str,
    exclude_item_id: int | None = None,
) -> tuple[list[float] | None, list[Any]]:
    settings: Settings = request.app.state.settings
    embedding = await _embedding_or_none(request, key)
    matches = await find_matches(
        db,
        kind=kind,
        topic_id=topic_id,
        key=key,
        content_hash_value=digest,
        embedding=embedding,
        exclude_item_id=exclude_item_id,
        settings=settings,
    )
    return embedding, matches


@router.get("", response_model=list[ItemOut])
async def list_items(
    status: ItemStatus | None = None,
    topic_id: int | None = None,
    kind: Kind | None = None,
    level: Level | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[Item]:
    stmt = select(Item).order_by(Item.id.desc()).limit(limit).offset(offset)
    if status is not None:
        stmt = stmt.where(Item.status == status)
    if topic_id is not None:
        stmt = stmt.where(Item.topic_id == topic_id)
    if kind is not None:
        stmt = stmt.where(Item.kind == kind)
    if level is not None:
        stmt = stmt.where(Item.level == level)
    return list((await db.execute(stmt)).scalars())


@router.post("/check-duplicate", response_model=DuplicateOut)
async def check_duplicate(
    body: DuplicateIn, request: Request, db: AsyncSession = Depends(get_db)
) -> DuplicateOut:
    parsed = _validated(body.kind, body.content)
    key = content_key(body.kind, parsed)
    digest = content_hash(body.kind, parsed)
    _, matches = await _duplicate_state(
        request,
        db,
        topic_id=body.topic_id,
        kind=body.kind,
        key=key,
        digest=digest,
        exclude_item_id=body.exclude_item_id,
    )
    return DuplicateOut(
        matches=[match.as_dict() for match in matches],
        blocking=any(match.blocking for match in matches),
    )


@router.get("/{item_id}", response_model=ItemOut)
async def get_item(item_id: int, db: AsyncSession = Depends(get_db)) -> Item:
    return await _get_item(db, item_id)


@router.post("", response_model=ItemOut, status_code=201)
async def add_item(
    body: ItemIn, request: Request, db: AsyncSession = Depends(get_db)
) -> Item:
    if await db.get(Topic, body.topic_id) is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    parsed = _validated(body.kind, body.content)
    key = content_key(body.kind, parsed)
    digest = content_hash(body.kind, parsed)
    embedding, matches = await _duplicate_state(
        request, db, topic_id=body.topic_id, kind=body.kind, key=key, digest=digest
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
                "message": "Similar items found",
                "matches": [match.as_dict() for match in warnings],
            },
        )
    item = Item(
        topic_id=body.topic_id,
        level=body.level,
        kind=body.kind,
        content=parsed.model_dump(),
        content_hash=digest,
        content_key=key,
        embedding=embedding,
    )
    db.add(item)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="This content already exists in the topic"
        ) from exc
    await db.commit()
    return item


@router.patch("/{item_id}", response_model=ItemOut)
async def patch_item(
    item_id: int,
    body: ItemPatch,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Item:
    item = await _get_item(db, item_id)
    if body.level is not None:
        item.level = body.level
    if body.content is not None:
        parsed = _validated(item.kind, body.content)
        new_content = parsed.model_dump()
        if (
            item.kind == "question"
            and new_content.get("answer") != item.content.get("answer")
            and await _answer_is_locked(db, item)
        ):
            raise HTTPException(
                status_code=409, detail="The answer is locked by a published exam"
            )
        key = content_key(item.kind, parsed)
        digest = content_hash(item.kind, parsed)
        embedding, matches = await _duplicate_state(
            request,
            db,
            topic_id=item.topic_id,
            kind=item.kind,
            key=key,
            digest=digest,
            exclude_item_id=item.id,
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
                    "message": "Similar items found",
                    "matches": [match.as_dict() for match in warnings],
                },
            )
        item.content = new_content
        item.content_hash = digest
        item.content_key = key
        item.embedding = embedding
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="This content already exists in the topic"
        ) from exc
    await db.commit()
    # updated_at is a SQL expression, so it is expired after the UPDATE;
    # refresh inside the async greenlet instead of during response rendering.
    await db.refresh(item)
    return item


@router.post("/{item_id}/publish", response_model=ItemOut)
async def publish_item(item_id: int, db: AsyncSession = Depends(get_db)) -> Item:
    item = await _get_item(db, item_id)
    item.status = "published"
    await db.commit()
    await db.refresh(item)
    return item


@router.post("/{item_id}/archive", response_model=ItemOut)
async def archive_item(item_id: int, db: AsyncSession = Depends(get_db)) -> Item:
    item = await _get_item(db, item_id)
    item.status = "archived"
    await db.commit()
    await db.refresh(item)
    return item
