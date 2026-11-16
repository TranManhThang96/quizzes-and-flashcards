"""So khớp trùng: hash chính xác, cosine embedding, fallback trigram."""

from dataclasses import asdict, dataclass
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.models import Item, Topic

Source = Literal["exact", "embedding", "trigram"]


@dataclass(frozen=True)
class Match:
    item_id: int
    topic_id: int
    topic_name: str
    level: str
    kind: str
    title: str
    status: str
    similarity: float
    source: Source
    same_topic: bool
    blocking: bool

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _title(kind: str, content: dict[str, Any]) -> str:
    if kind == "question":
        return str(content.get("prompt", ""))
    if kind == "vocab":
        return f"{content.get('word', '')} ({content.get('part_of_speech', '')})"
    return str(content.get("front", ""))


def _exact_match(row: Any, *, topic_id: int) -> Match:
    same_topic = row.topic_id == topic_id
    return Match(
        item_id=row.id,
        topic_id=row.topic_id,
        topic_name=row.topic_name,
        level=row.level,
        kind=row.kind,
        title=_title(row.kind, row.content),
        status=row.status,
        similarity=1.0,
        source="exact",
        same_topic=same_topic,
        blocking=same_topic,
    )


def _row_to_match(
    row: Any, *, topic_id: int, settings: Settings, source: Source
) -> Match:
    similarity = float(row.similarity)
    same_topic = row.topic_id == topic_id
    blocking = source == "exact" and same_topic
    if source == "embedding" and same_topic and similarity >= settings.dup_block:
        blocking = True
    return Match(
        item_id=row.id,
        topic_id=row.topic_id,
        topic_name=row.topic_name,
        level=row.level,
        kind=row.kind,
        title=_title(row.kind, row.content),
        status=row.status,
        similarity=round(similarity, 4),
        source=source,
        same_topic=same_topic,
        blocking=blocking,
    )


async def find_matches(
    db: AsyncSession,
    *,
    kind: str,
    topic_id: int,
    key: str,
    content_hash_value: str,
    embedding: list[float] | None,
    exclude_item_id: int | None = None,
    settings: Settings,
) -> list[Match]:
    """Top 3 item gần nhất cùng `kind`; exact hash luôn được xét trước."""
    columns = (
        Item.id,
        Item.topic_id,
        Topic.name.label("topic_name"),
        Item.level,
        Item.kind,
        Item.content,
        Item.status,
    )
    base = (
        select(*columns).join(Topic, Topic.id == Item.topic_id).where(Item.kind == kind)
    )
    if exclude_item_id is not None:
        base = base.where(Item.id != exclude_item_id)

    matches: dict[int, Match] = {}

    exact = await db.execute(
        base.where(Item.content_hash == content_hash_value).limit(3)
    )
    for row in exact:
        matches[row.id] = _exact_match(row, topic_id=topic_id)

    if embedding is not None:
        similarity = (1 - Item.embedding.cosine_distance(embedding)).label("similarity")
        rows = await db.execute(
            base.add_columns(similarity)
            .where(Item.embedding.is_not(None))
            .order_by(Item.embedding.cosine_distance(embedding))
            .limit(3)
        )
        for row in rows:
            if row.similarity < settings.dup_warn:
                continue
            matches.setdefault(
                row.id,
                _row_to_match(
                    row, topic_id=topic_id, settings=settings, source="embedding"
                ),
            )
    elif not matches:
        rows = await db.execute(
            base.add_columns(func.similarity(Item.content_key, key).label("similarity"))
            .where(Item.content_key.op("%")(key))
            .where(func.similarity(Item.content_key, key) >= settings.dup_trgm)
            .order_by(func.similarity(Item.content_key, key).desc())
            .limit(3)
        )
        for row in rows:
            matches[row.id] = _row_to_match(
                row, topic_id=topic_id, settings=settings, source="trigram"
            )

    return sorted(
        matches.values(),
        key=lambda match: (match.blocking, match.similarity),
        reverse=True,
    )
