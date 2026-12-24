import asyncio
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.auth.deps import utcnow
from app.models import ReviewLog, ReviewState


def _body(item_id: int, grade: str, **extra):
    return {"item_id": item_id, "grade": grade, "confidence": 3, **extra}


async def _login(client, make_user):
    user = await make_user("alice", "correct-horse")
    await client.post(
        "/api/auth/login", json={"username": "alice", "password": "correct-horse"}
    )
    return user


async def test_answering_creates_a_state_and_a_log(
    client, app, make_user, make_topic, make_item
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    resp = await client.post("/api/review/answer", json=_body(item.id, "good"))

    assert resp.status_code == 200
    body = resp.json()
    assert body["item_id"] == item.id
    assert body["state"] == 2 and body["reps"] == 1 and body["lapses"] == 0
    assert body["last_review"] is not None and body["stability"] > 0

    async with app.state.sessionmaker() as s:
        assert isinstance(await s.get(ReviewState, (user.id, item.id)), ReviewState)
        logs = list((await s.execute(select(ReviewLog))).scalars())
    assert len(logs) == 1 and logs[0].grade == "good" and logs[0].correct is True
    assert logs[0].context == "study"


async def test_confidence_is_stored_with_the_log(
    client, app, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    resp = await client.post(
        "/api/review/answer", json=_body(item.id, "again", confidence=4)
    )

    assert resp.status_code == 200
    async with app.state.sessionmaker() as s:
        log = (await s.execute(select(ReviewLog))).scalar_one()
    assert log.confidence == 4 and log.correct is False


@pytest.mark.parametrize("confidence", [None, 0, 5, "3", "high"])
async def test_answering_without_a_valid_confidence_is_rejected(
    client, app, make_user, make_topic, make_item, confidence
):
    # A tab still running the pre-deploy JS posts without confidence; storing
    # NULL silently would skew every topic's accuracy. Reject it instead.
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    body = {"item_id": item.id, "grade": "good"}
    if confidence is not None:
        body["confidence"] = confidence

    resp = await client.post("/api/review/answer", json=body)

    assert resp.status_code == 422
    async with app.state.sessionmaker() as s:
        assert (await s.execute(select(ReviewLog))).first() is None
        assert (await s.execute(select(ReviewState))).first() is None


async def test_grades_accumulate_across_answers(
    client, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    for grade in ("good", "good", "hard"):
        resp = await client.post("/api/review/answer", json=_body(item.id, grade))
        assert resp.status_code == 200

    body = resp.json()
    # Every review counts, including the hard one; none was a lapse.
    assert body["reps"] == 3 and body["lapses"] == 0
    assert body["state"] == 2


async def test_a_question_only_takes_good_or_again(
    client, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, kind="question", status="published")

    for grade in ("hard", "easy"):
        resp = await client.post("/api/review/answer", json=_body(item.id, grade))
        assert resp.status_code == 422

    assert (
        await client.post("/api/review/answer", json=_body(item.id, "again"))
    ).status_code == 200


async def test_draft_and_archived_items_are_not_reviewable(
    client, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    draft = await make_item(topic.id)
    archived = await make_item(topic.id, kind="vocab", status="archived")

    for item in (draft, archived):
        resp = await client.post("/api/review/answer", json=_body(item.id, "good"))
        assert resp.status_code == 404
    assert (
        await client.post("/api/review/answer", json=_body(9999, "good"))
    ).status_code == 404


async def test_the_wrong_queue_source_is_recorded(
    client, app, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    await client.post(
        "/api/review/answer",
        json=_body(item.id, "again", source="wrong_queue", confidence=2),
    )

    async with app.state.sessionmaker() as s:
        log = (await s.execute(select(ReviewLog))).scalar_one()
    assert log.context == "wrong_queue" and log.correct is False
    assert log.confidence == 2
    assert log.at >= utcnow() - timedelta(minutes=1)


async def test_answering_requires_login(client, make_topic, make_item):
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    resp = await client.post("/api/review/answer", json=_body(item.id, "good"))

    assert resp.status_code == 401


async def test_simultaneous_answers_for_a_new_item_all_succeed(
    client, app, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    responses = await asyncio.gather(
        *(
            client.post("/api/review/answer", json=_body(item.id, "good"))
            for _ in range(4)
        )
    )

    assert [r.status_code for r in responses] == [200, 200, 200, 200]
    async with app.state.sessionmaker() as s:
        states = list((await s.execute(select(ReviewState))).scalars())
        logs = list((await s.execute(select(ReviewLog))).scalars())
    assert len(states) == 1 and len(logs) == 4
    assert states[0].reps == 4
