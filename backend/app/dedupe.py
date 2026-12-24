"""So khớp trùng: hash chính xác, cosine embedding, fallback trigram."""

from dataclasses import asdict, dataclass
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.content import question_title
from app.models import Question, Topic

Source = Literal["exact", "embedding", "trigram"]


@dataclass(frozen=True)
class Match:
    question_id: int
    topic_id: int
    topic_name: str
    level: str
    format: str
    title: str
    status: str
    similarity: float
    source: Source
    same_topic: bool
    blocking: bool

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _exact_match(row: Any, *, topic_id: int) -> Match:
    same_topic = row.topic_id == topic_id
    return Match(
        question_id=row.id,
        topic_id=row.topic_id,
        topic_name=row.topic_name,
        level=row.level,
        format=row.format,
        title=question_title(row.format, row.content),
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
        question_id=row.id,
        topic_id=row.topic_id,
        topic_name=row.topic_name,
        level=row.level,
        format=row.format,
        title=question_title(row.format, row.content),
        status=row.status,
        similarity=round(similarity, 4),
        source=source,
        same_topic=same_topic,
        blocking=blocking,
    )


async def find_matches(
    db: AsyncSession,
    *,
    format: str,
    topic_id: int,
    key: str,
    content_hash_value: str,
    embedding: list[float] | None,
    exclude_question_id: int | None = None,
    settings: Settings,
) -> list[Match]:
    """Top 3 câu gần nhất cùng `format`; exact hash luôn được xét trước."""
    columns = (
        Question.id,
        Question.topic_id,
        Topic.name.label("topic_name"),
        Question.level,
        Question.format,
        Question.content,
        Question.status,
    )
    base = (
        select(*columns)
        .join(Topic, Topic.id == Question.topic_id)
        .where(Question.format == format)
    )
    if exclude_question_id is not None:
        base = base.where(Question.id != exclude_question_id)

    matches: dict[int, Match] = {}

    exact = await db.execute(
        base.where(Question.content_hash == content_hash_value).limit(3)
    )
    for row in exact:
        matches[row.id] = _exact_match(row, topic_id=topic_id)

    if embedding is not None:
        similarity = (1 - Question.embedding.cosine_distance(embedding)).label(
            "similarity"
        )
        rows = await db.execute(
            base.add_columns(similarity)
            .where(Question.embedding.is_not(None))
            .order_by(Question.embedding.cosine_distance(embedding))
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
            base.add_columns(
                func.similarity(Question.content_key, key).label("similarity")
            )
            .where(Question.content_key.op("%")(key))
            .where(func.similarity(Question.content_key, key) >= settings.dup_trgm)
            .order_by(func.similarity(Question.content_key, key).desc())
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
