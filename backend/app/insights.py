from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import item_title
from app.models import Item, ReviewLog, Topic

# Every figure below only looks at the last 30 days, so a topic that has
# improved is not labelled by old mistakes forever.
INSIGHTS_WINDOW_DAYS = 30
BLIND_SPOT_MIN_CONFIDENCE = 3
CONFIDENCE_INDEX = {1: 0, 2: 35, 3: 70, 4: 95}
ACCURACY_SOLID = 0.75
CONFIDENCE_SOLID = 70
TITLE_LIMIT = 200

Assessment = Literal[
    "Tương đối vững",
    "Thiếu tự tin",
    "Có dấu hiệu hiểu sai",
    "Cần củng cố",
    "Đang học",
]


@dataclass(frozen=True)
class TopicInsight:
    topic_id: int
    topic_name: str
    attempts: int
    accuracy: float | None
    confidence_index: float | None
    assessment: Assessment


@dataclass(frozen=True)
class BlindSpot:
    item_id: int
    topic_id: int
    topic_name: str
    title: str
    count: int
    last_at: datetime
    avg_confidence: float


@dataclass(frozen=True)
class KnowledgeReport:
    window_days: int
    topics: list[TopicInsight]
    blind_spots: list[BlindSpot]


def assess(accuracy: float | None, confidence_index: float | None) -> Assessment:
    if accuracy is None or confidence_index is None:
        return "Đang học"
    accurate = accuracy >= ACCURACY_SOLID
    confident = confidence_index >= CONFIDENCE_SOLID
    if accurate and confident:
        return "Tương đối vững"
    if accurate:
        return "Thiếu tự tin"
    if confident:
        return "Có dấu hiệu hiểu sai"
    return "Cần củng cố"


async def _topic_insights(
    db: AsyncSession, user_id: int, since: datetime
) -> list[TopicInsight]:
    topics = (
        await db.execute(
            select(Topic.id, Topic.name)
            .where(
                Topic.id.in_(select(Item.topic_id).where(Item.status == "published"))
            )
            .order_by(Topic.name, Topic.id)
        )
    ).all()
    # One grouped query; attempts without a confidence reading are not part of
    # either figure (old logs, exam submissions).
    grouped = await db.execute(
        select(
            Item.topic_id,
            ReviewLog.confidence,
            ReviewLog.correct,
            func.count(),
        )
        .select_from(ReviewLog)
        .join(Item, Item.id == ReviewLog.item_id)
        .where(
            ReviewLog.user_id == user_id,
            ReviewLog.at >= since,
            ReviewLog.confidence.is_not(None),
        )
        .group_by(Item.topic_id, ReviewLog.confidence, ReviewLog.correct)
    )
    counts: dict[int, dict[tuple[int, bool], int]] = defaultdict(dict)
    for topic_id, confidence, correct, total in grouped:
        if confidence is None:  # excluded by the query; narrows the type
            continue
        counts[topic_id][(confidence, correct)] = total

    insights = []
    for topic_id, topic_name in topics:
        cells = counts.get(topic_id, {})
        attempts = sum(cells.values())
        accuracy: float | None = None
        index: float | None = None
        if attempts:
            accuracy = sum(n for (_, ok), n in cells.items() if ok) / attempts
            index = (
                sum(CONFIDENCE_INDEX[c] * n for (c, _), n in cells.items()) / attempts
            )
        insights.append(
            TopicInsight(
                topic_id=topic_id,
                topic_name=topic_name,
                attempts=attempts,
                accuracy=accuracy,
                confidence_index=index,
                assessment=assess(accuracy, index),
            )
        )
    return insights


async def _blind_spots(
    db: AsyncSession, user_id: int, since: datetime
) -> list[BlindSpot]:
    count = func.count()
    last_at = func.max(ReviewLog.at)
    rows = await db.execute(
        select(
            Item.id,
            Item.topic_id,
            Topic.name,
            Item.kind,
            Item.content,
            count,
            last_at,
            func.avg(ReviewLog.confidence),
        )
        .select_from(ReviewLog)
        .join(Item, Item.id == ReviewLog.item_id)
        .join(Topic, Topic.id == Item.topic_id)
        .where(
            ReviewLog.user_id == user_id,
            ReviewLog.at >= since,
            ReviewLog.confidence >= BLIND_SPOT_MIN_CONFIDENCE,
            ReviewLog.correct.is_(False),
            # An archived item can no longer be reviewed, so it is not actionable.
            Item.status == "published",
        )
        .group_by(Item.id, Topic.id)
        .order_by(count.desc(), last_at.desc(), Item.id)
    )
    return [
        BlindSpot(
            item_id=item_id,
            topic_id=topic_id,
            topic_name=topic_name,
            title=item_title(kind, content)[:TITLE_LIMIT],
            count=total,
            last_at=last,
            avg_confidence=float(average),
        )
        for item_id, topic_id, topic_name, kind, content, total, last, average in rows
    ]


async def knowledge(
    db: AsyncSession, *, user_id: int, now: datetime
) -> KnowledgeReport:
    since = now - timedelta(days=INSIGHTS_WINDOW_DAYS)
    return KnowledgeReport(
        window_days=INSIGHTS_WINDOW_DAYS,
        topics=await _topic_insights(db, user_id, since),
        blind_spots=await _blind_spots(db, user_id, since),
    )
