from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.insights import (
    ACCURACY_SOLID,
    BLIND_SPOT_MIN_CONFIDENCE,
    CONFIDENCE_INDEX,
    CONFIDENCE_SOLID,
    INSIGHTS_WINDOW_DAYS,
    assess,
    knowledge,
)
from app.models import ReviewLog, User

NOW = datetime(2026, 12, 23, 12, 0, tzinfo=UTC)
WINDOW = timedelta(days=INSIGHTS_WINDOW_DAYS)


async def _log(
    app,
    user_id: int,
    item_id: int,
    *,
    confidence: int | None,
    correct: bool,
    at: datetime = NOW - timedelta(days=1),
    context: str = "study",
) -> None:
    async with app.state.sessionmaker() as s:
        s.add(
            ReviewLog(
                user_id=user_id,
                item_id=item_id,
                grade="good" if correct else "again",
                correct=correct,
                context=context,
                confidence=confidence,
                at=at,
            )
        )
        await s.commit()


async def _report(app, user_id: int):
    async with app.state.sessionmaker() as s:
        return await knowledge(s, user_id=user_id, now=NOW)


def test_the_constants_match_the_spec():
    assert INSIGHTS_WINDOW_DAYS == 30
    assert BLIND_SPOT_MIN_CONFIDENCE == 3
    assert CONFIDENCE_INDEX == {1: 0, 2: 35, 3: 70, 4: 95}
    assert (ACCURACY_SOLID, CONFIDENCE_SOLID) == (0.75, 70)


@pytest.mark.parametrize(
    ("accuracy", "index", "expected"),
    [
        (0.75, 70, "Tương đối vững"),
        (1.0, 95, "Tương đối vững"),
        (0.75, 69.9, "Thiếu tự tin"),
        (0.9, 0, "Thiếu tự tin"),
        (0.7499, 70, "Có dấu hiệu hiểu sai"),
        (0.0, 95, "Có dấu hiệu hiểu sai"),
        (0.7499, 69.9, "Cần củng cố"),
        (0.0, 0, "Cần củng cố"),
        (None, None, "Đang học"),
    ],
)
def test_assessment_thresholds_are_inclusive_at_75_percent_and_70(
    accuracy, index, expected
):
    assert assess(accuracy, index) == expected


async def test_exactly_75_percent_with_index_70_is_solid(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    # 3 right + 1 wrong, all at confidence 3: accuracy 0.75, index 70.0.
    for correct in (True, True, True, False):
        await _log(app, user.id, item.id, confidence=3, correct=correct)

    report = await _report(app, user.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy, row.confidence_index) == (4, 0.75, 70.0)
    assert row.assessment == "Tương đối vững"


async def test_a_topic_without_attempts_is_still_learning(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    started = await make_topic("Đã có câu")
    await make_item(started.id, status="published")
    draft_only = await make_topic("Chỉ có nháp")
    await make_item(draft_only.id, status="draft")

    report = await _report(app, user.id)

    [row] = report.topics
    assert row.topic_name == "Đã có câu"
    assert (row.attempts, row.accuracy, row.confidence_index) == (0, None, None)
    assert row.assessment == "Đang học"


async def test_attempts_without_confidence_are_left_out_of_accuracy(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    # Old logs and exam submissions have no confidence: 5 wrong ones must not
    # drag the topic down, because they never carried a confidence reading.
    for _ in range(5):
        await _log(
            app, user.id, item.id, confidence=None, correct=False, context="exam"
        )
    await _log(app, user.id, item.id, confidence=4, correct=True)

    report = await _report(app, user.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy, row.confidence_index) == (1, 1.0, 95.0)
    assert report.blind_spots == []


async def test_the_window_is_thirty_days(app, make_user, make_topic, make_item):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    old = await make_item(topic.id, status="published")
    recent = await make_item(topic.id, status="published")
    just_outside = NOW - WINDOW - timedelta(minutes=1)
    just_inside = NOW - WINDOW + timedelta(minutes=1)
    # A confident miss 30 days and 1 minute ago is outside; 1 minute short of
    # 30 days is inside. Both are wrong answers at confidence 4.
    await _log(app, user.id, old.id, confidence=4, correct=False, at=just_outside)
    await _log(app, user.id, recent.id, confidence=4, correct=False, at=just_inside)

    report = await _report(app, user.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy) == (1, 0.0)
    assert [spot.item_id for spot in report.blind_spots] == [recent.id]
    assert report.window_days == 30


async def test_a_blind_spot_needs_high_confidence_and_a_wrong_answer(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    guessed = await make_item(topic.id, status="published")
    right = await make_item(topic.id, status="published")
    sure_wrong = await make_item(topic.id, status="published")
    for item, confidence, correct in (
        (guessed, 2, False),  # wrong but not confident: just a gap
        (right, 4, True),  # confident and right: knowledge
        (sure_wrong, 3, False),
        (sure_wrong, 4, False),
    ):
        await _log(app, user.id, item.id, confidence=confidence, correct=correct)
    await _log(
        app,
        user.id,
        sure_wrong.id,
        confidence=4,
        correct=False,
        at=NOW - timedelta(hours=1),
    )

    report = await _report(app, user.id)

    [spot] = report.blind_spots
    assert spot.item_id == sure_wrong.id
    assert (spot.count, spot.topic_name) == (3, "Toán")
    assert spot.avg_confidence == pytest.approx((3 + 4 + 4) / 3)
    assert spot.last_at == NOW - timedelta(hours=1)
    assert spot.title.startswith("Front ")


async def test_blind_spots_are_sorted_by_count_then_recency(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    once_new = await make_item(topic.id, status="published")
    once_old = await make_item(topic.id, status="published")
    twice = await make_item(topic.id, status="published")
    await _log(
        app,
        user.id,
        once_old.id,
        confidence=3,
        correct=False,
        at=NOW - timedelta(days=5),
    )
    await _log(
        app,
        user.id,
        once_new.id,
        confidence=3,
        correct=False,
        at=NOW - timedelta(days=1),
    )
    for days in (10, 11):
        await _log(
            app,
            user.id,
            twice.id,
            confidence=4,
            correct=False,
            at=NOW - timedelta(days=days),
        )

    report = await _report(app, user.id)

    assert [spot.item_id for spot in report.blind_spots] == [
        twice.id,
        once_new.id,
        once_old.id,
    ]


async def test_an_archived_item_is_not_listed_as_a_blind_spot(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    published = await make_item(topic.id, status="published")
    archived = await make_item(topic.id, status="archived")
    for item in (published, archived):
        await _log(app, user.id, item.id, confidence=4, correct=False)

    report = await _report(app, user.id)

    assert [spot.item_id for spot in report.blind_spots] == [published.id]


async def test_other_users_attempts_do_not_count(app, make_user, make_topic, make_item):
    alice = await make_user("alice")
    bob = await make_user("bob")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    await _log(app, bob.id, item.id, confidence=4, correct=False)

    report = await _report(app, alice.id)

    [row] = report.topics
    assert row.attempts == 0 and report.blind_spots == []


async def test_the_endpoint_returns_the_report_for_the_signed_in_user(
    user_client, app, make_topic, make_item
):
    async with app.state.sessionmaker() as s:
        user_id = (
            await s.execute(select(User.id).where(User.username == "reader"))
        ).scalar_one()
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    now = datetime.now(UTC)
    await _log(app, user_id, item.id, confidence=4, correct=False, at=now)

    body = (await user_client.get("/api/insights/knowledge")).json()

    assert body["window_days"] == 30
    [row] = body["topics"]
    assert row["topic_name"] == "Toán" and row["attempts"] == 1
    assert row["accuracy"] == 0.0 and row["confidence_index"] == 95.0
    assert row["assessment"] == "Có dấu hiệu hiểu sai"
    [spot] = body["blind_spots"]
    assert spot["item_id"] == item.id and spot["count"] == 1
    assert spot["avg_confidence"] == 4.0


async def test_a_new_user_gets_an_empty_report_not_an_error(user_client):
    resp = await user_client.get("/api/insights/knowledge")

    assert resp.status_code == 200
    assert resp.json() == {"window_days": 30, "topics": [], "blind_spots": []}


async def test_the_endpoint_requires_login(client):
    assert (await client.get("/api/insights/knowledge")).status_code == 401
