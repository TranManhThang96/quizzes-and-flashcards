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
from app.models import Attempt, User

NOW = datetime(2026, 12, 23, 12, 0, tzinfo=UTC)
WINDOW = timedelta(days=INSIGHTS_WINDOW_DAYS)


async def _log(
    app, user_id, question_id, *, confidence, correct, at=NOW - timedelta(days=1)
):
    async with app.state.sessionmaker() as s:
        s.add(
            Attempt(
                user_id=user_id,
                question_id=question_id,
                context="study",
                answer=None,
                confidence=confidence,
                correct=correct,
                grade="good"
                if correct is True
                else ("again" if correct is False else None),
                at=at,
            )
        )
        await s.commit()


async def _report(app, user_id):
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


async def test_topics_list_only_topics_with_published_questions(
    app, make_user, make_topic, make_question
):
    user = await make_user("alice")
    started = await make_topic("Đã có câu")
    await make_question(started.id, status="published")
    draft_only = await make_topic("Chỉ có nháp")
    await make_question(draft_only.id, status="draft")
    archived_only = await make_topic("Chỉ có lưu trữ")
    await make_question(archived_only.id, status="archived")

    report = await _report(app, user.id)

    assert [row.topic_name for row in report.topics] == ["Đã có câu"]
    [row] = report.topics
    assert (row.attempts, row.accuracy, row.confidence_index) == (0, None, None)
    assert row.assessment == "Đang học"


async def test_topic_accuracy_ignores_attempts_without_confidence_or_result(
    app, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published")
    for confidence, correct in ((None, False), (4, None)):
        async with app.state.sessionmaker() as s:
            s.add(
                Attempt(
                    user_id=user.id,
                    question_id=question.id,
                    context="study",
                    answer=None,
                    confidence=confidence,
                    correct=correct,
                    grade=None if correct is None else "again",
                    at=NOW - timedelta(days=1),
                )
            )
            await s.commit()
    for _ in range(3):
        await _log(app, user.id, question.id, confidence=3, correct=True)

    report = await _report(app, user.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy, row.confidence_index) == (3, 1.0, 70.0)
    assert row.assessment == "Tương đối vững"


async def test_blind_spots_group_by_concept_and_list_question_ids(
    app, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    first = await make_question(topic.id, status="published")
    second = await make_question(
        topic.id, concept_id=first.concept_id, status="published"
    )
    for question, confidence in ((first, 3), (first, 4), (second, 4)):
        await _log(
            app,
            user.id,
            question.id,
            confidence=confidence,
            correct=False,
            at=NOW - timedelta(hours=1),
        )
    other_concept = await make_question(topic.id, status="published")

    report = await _report(app, user.id)

    [spot] = report.blind_spots
    assert spot.concept_id == first.concept_id
    assert spot.concept_title == first.content["front"]
    assert spot.count == 3 and spot.topic_name == "Toán"
    assert spot.avg_confidence == pytest.approx(11 / 3)
    assert spot.question_ids == sorted([first.id, second.id])
    assert other_concept.id not in spot.question_ids


async def test_blind_spots_sort_by_count_then_recency_and_skip_archived(
    app, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    once_old = await make_question(topic.id, status="published")
    once_new = await make_question(topic.id, status="published")
    twice = await make_question(topic.id, status="published")
    archived = await make_question(topic.id, status="archived")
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
    await _log(app, user.id, archived.id, confidence=4, correct=False)

    report = await _report(app, user.id)

    assert [spot.concept_id for spot in report.blind_spots] == [
        twice.concept_id,
        once_new.concept_id,
        once_old.concept_id,
    ]


async def test_the_window_is_thirty_days_and_other_users_do_not_count(
    app, make_user, make_topic, make_question
):
    alice = await make_user("alice")
    bob = await make_user("bob")
    topic = await make_topic("Toán")
    old = await make_question(topic.id, status="published")
    recent = await make_question(topic.id, status="published")
    await _log(
        app,
        alice.id,
        old.id,
        confidence=4,
        correct=False,
        at=NOW - WINDOW - timedelta(minutes=1),
    )
    await _log(
        app,
        alice.id,
        recent.id,
        confidence=4,
        correct=False,
        at=NOW - WINDOW + timedelta(minutes=1),
    )
    await _log(
        app, bob.id, recent.id, confidence=4, correct=False, at=NOW - timedelta(days=1)
    )

    report = await _report(app, alice.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy) == (1, 0.0)
    assert [spot.concept_id for spot in report.blind_spots] == [recent.concept_id]
    assert report.window_days == 30


async def test_the_endpoint_returns_the_report_and_requires_login(
    user_client, app, make_topic, make_question
):
    async with app.state.sessionmaker() as s:
        user_id = (
            await s.execute(select(User.id).where(User.username == "reader"))
        ).scalar_one()
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published")
    await _log(
        app, user_id, question.id, confidence=4, correct=False, at=datetime.now(UTC)
    )

    body = (await user_client.get("/api/insights/knowledge")).json()

    assert body["window_days"] == 30
    [row] = body["topics"]
    assert row["topic_name"] == "Toán" and row["attempts"] == 1
    assert row["accuracy"] == 0.0 and row["confidence_index"] == 95.0
    assert row["assessment"] == "Có dấu hiệu hiểu sai"
    [spot] = body["blind_spots"]
    assert spot["concept_id"] == question.concept_id
    assert spot["question_ids"] == [question.id]
    assert spot["count"] == 1 and spot["avg_confidence"] == 4.0
    assert "item_id" not in spot and "title" not in spot

    assert (await user_client.get("/api/insights/knowledge")).status_code == 200
