from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import update

from app.models import Attempt, ReviewState, User
from app.reviews import stats
from tests.conftest import login

TZ = ZoneInfo("Asia/Ho_Chi_Minh")
NOW = datetime(2026, 11, 3, 3, 0, tzinfo=UTC)


async def _login(client, make_user, username="alice"):
    user = await make_user(username, "correct-horse")
    await login(client, username, "correct-horse")
    return user


async def test_queue_returns_cards_without_answers_for_every_format(
    client, make_user, make_topic, make_question, app
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    formats = ("flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario")
    for format_ in formats:
        await make_question(topic.id, format=format_, status="published")
    # Cho phép 6 concept mới trong ngày.
    async with app.state.sessionmaker() as s:
        await s.execute(update(User).values(daily_new_concepts=10))
        await s.commit()

    resp = await client.get("/api/study/queue", params={"topic_id": topic.id})

    assert resp.status_code == 200
    cards = resp.json()
    assert len(cards) == 6
    assert {card["format"] for card in cards} == set(formats)
    assert {card["reason"] for card in cards} == {"new_concept"}
    forbidden = {
        "back",
        "answer",
        "explanation",
        "reference_answer",
        "key_points",
        "tradeoffs",
        "meaning",
    }
    for card in cards:
        assert not forbidden & set(card["content"])
        assert card["concept_id"] and card["concept_title"]
    assert {(card["format"], tuple(sorted(card["content"]))) for card in cards} == {
        ("flashcard", ("front",)),
        ("vocab", ("part_of_speech", "word")),
        ("mcq", ("options", "prompt")),
        ("true_false", ("options", "prompt")),
        ("short_answer", ("prompt",)),
        ("scenario", ("prompt", "situation")),
    }
    # "4" cũng là một option hợp lệ nên chỉ kiểm các chuỗi chỉ có trong đáp án.
    assert "Giải thích" not in resp.text and "reference" not in resp.text


async def test_queue_honours_topic_level_and_due_first(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    due_math = await make_question(math.id, status="published", level="easy")
    new_english = await make_question(english.id, status="published", level="hard")
    async with app.state.sessionmaker() as s:
        s.add(
            ReviewState(
                user_id=user.id,
                question_id=due_math.id,
                due_at=datetime.now(UTC) - timedelta(hours=1),
            )
        )
        await s.commit()

    everything = (await client.get("/api/study/queue")).json()
    assert [card["question_id"] for card in everything] == [due_math.id, new_english.id]
    assert [card["reason"] for card in everything] == ["due", "new_concept"]
    filtered = (
        await client.get("/api/study/queue", params={"topic_id": english.id})
    ).json()
    assert [card["question_id"] for card in filtered] == [new_english.id]
    by_level = (await client.get("/api/study/queue", params={"level": "easy"})).json()
    assert [card["question_id"] for card in by_level] == [due_math.id]


async def test_reveal_returns_only_for_published_flashcard_and_vocab(
    client, make_user, make_topic, make_question
):
    await _login(client, make_user)
    topic = await make_topic("Anh")
    flash = await make_question(topic.id, status="published", format="flashcard")
    vocab = await make_question(topic.id, status="published", format="vocab")
    mcq = await make_question(topic.id, status="published", format="mcq")
    draft = await make_question(topic.id, status="draft", format="flashcard")

    flash_body = (await client.post(f"/api/study/questions/{flash.id}/reveal")).json()
    assert flash_body == {
        "question_id": flash.id,
        "back": "Back",
        "meaning": None,
        "ipa": None,
        "examples": None,
    }

    vocab_body = (await client.post(f"/api/study/questions/{vocab.id}/reveal")).json()
    assert vocab_body["meaning"] == "nghĩa" and vocab_body["examples"] == []

    assert (
        await client.post(f"/api/study/questions/{mcq.id}/reveal")
    ).status_code == 404
    assert (
        await client.post(f"/api/study/questions/{draft.id}/reveal")
    ).status_code == 404
    assert (await client.post("/api/study/questions/9999/reveal")).status_code == 404


async def test_choice_attempt_is_graded_by_server_and_ignores_client_grade(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published", format="mcq")

    right = await client.post(
        "/api/study/attempts",
        json={
            "question_id": question.id,
            "confidence": 3,
            "answer": "4",
            "grade": "again",  # client cannot grade a choice question
        },
    )
    assert right.status_code == 200
    body = right.json()
    assert body["correct"] is True and body["grade"] == "good"
    assert body["score"] is None and body["needs_self_grade"] is False
    assert body["explanation"] == "Bốn" and body["evaluation"] is None
    assert body["reference_answer"] is None and body["key_points"] is None

    wrong = await client.post(
        "/api/study/attempts",
        json={"question_id": question.id, "confidence": 4, "answer": "3"},
    )
    assert wrong.json()["correct"] is False and wrong.json()["grade"] == "again"

    async with app.state.sessionmaker() as s:
        rows = list((await s.execute(Attempt.__table__.select())).all())
        state = await s.get(ReviewState, (user.id, question.id))
    assert len(rows) == 2 and state.reps == 2


async def test_attempt_validation_requires_confidence_and_matching_payload(
    client, make_user, make_topic, make_question
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    mcq = await make_question(topic.id, status="published", format="mcq")
    flash = await make_question(topic.id, status="published", format="flashcard")
    open_q = await make_question(topic.id, status="published", format="short_answer")

    assert (
        await client.post(
            "/api/study/attempts", json={"question_id": mcq.id, "answer": "4"}
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/study/attempts",
            json={"question_id": mcq.id, "confidence": 3, "answer": "99"},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/study/attempts", json={"question_id": flash.id, "confidence": 3}
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/study/attempts",
            json={"question_id": open_q.id, "confidence": 3, "text": "   "},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/study/attempts",
            json={"question_id": open_q.id, "confidence": 3, "text": "x" * 5001},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/study/attempts",
            json={"question_id": 9999, "confidence": 3, "answer": "4"},
        )
    ).status_code == 404
    draft = await make_question(topic.id, status="draft", format="mcq")
    assert (
        await client.post(
            "/api/study/attempts",
            json={"question_id": draft.id, "confidence": 3, "answer": "4"},
        )
    ).status_code == 404
    assert (
        await client.post(
            "/api/study/attempts",
            json={
                "question_id": mcq.id,
                "confidence": 3,
                "answer": "4",
                "context": "exam",
            },
        )
    ).status_code == 422


async def test_flashcard_attempt_requires_grade_and_stores_confidence(
    client, make_user, make_topic, make_question, app
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    flash = await make_question(topic.id, status="published", format="flashcard")

    resp = await client.post(
        "/api/study/attempts",
        json={
            "question_id": flash.id,
            "confidence": 2,
            "grade": "hard",
            "context": "wrong_queue",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert (
        body["grade"] == "hard" and body["correct"] is True and body["answer"] is None
    )
    assert body["confidence"] == 2
    async with app.state.sessionmaker() as s:
        attempt = (await s.execute(Attempt.__table__.select())).one()
    assert attempt.context == "wrong_queue" and attempt.confidence == 2


async def test_open_attempt_waits_for_self_grade_and_reference_answer(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published", format="short_answer")

    posted = await client.post(
        "/api/study/attempts",
        json={"question_id": question.id, "confidence": 3, "text": "Lãi kép"},
    )
    assert posted.status_code == 200
    body = posted.json()
    assert body["grade"] is None and body["correct"] is None
    assert body["needs_self_grade"] is True
    assert body["answer"] == {"text": "Lãi kép"}
    assert body["reference_answer"] == "Vì lãi kép."
    assert body["key_points"] == ["Lãi trên gốc", "Lãi trên lãi"]
    assert body["score"] is None and body["evaluation"] is None

    graded = await client.post(
        f"/api/study/attempts/{body['id']}/grade",
        json={"grade": "good", "score": 6.5},
    )
    assert graded.status_code == 200
    final = graded.json()
    assert final["grade"] == "good" and final["correct"] is True
    assert final["score"] == 6.5 and final["needs_self_grade"] is False
    assert final["evaluation"]["source"] == "human"
    assert final["evaluation"]["total_score"] == 6.5

    again = await client.post(
        f"/api/study/attempts/{body['id']}/grade", json={"grade": "again"}
    )
    assert again.status_code == 409
    async with app.state.sessionmaker() as s:
        state = await s.get(ReviewState, (user.id, question.id))
    assert state is not None and state.reps == 1


async def test_grade_other_users_attempt_is_404(
    client, other_client, make_user, make_topic, make_question
):
    await _login(client, make_user, "alice")
    await _login(other_client, make_user, "bob")
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published", format="scenario")
    posted = (
        await client.post(
            "/api/study/attempts",
            json={"question_id": question.id, "confidence": 2, "text": "121 triệu"},
        )
    ).json()

    assert (
        await other_client.post(
            f"/api/study/attempts/{posted['id']}/grade", json={"grade": "good"}
        )
    ).status_code == 404
    assert (
        await client.post("/api/study/attempts/9999/grade", json={"grade": "good"})
    ).status_code == 404


async def test_grade_validates_score_bounds(
    client, make_user, make_topic, make_question
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published", format="scenario")
    posted = (
        await client.post(
            "/api/study/attempts",
            json={"question_id": question.id, "confidence": 2, "text": "121 triệu"},
        )
    ).json()
    for score in (-0.1, 10.1):
        resp = await client.post(
            f"/api/study/attempts/{posted['id']}/grade",
            json={"grade": "good", "score": score},
        )
        assert resp.status_code == 422


async def test_wrong_queue_lists_due_lapsed_and_stats_use_attempts(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    wrong = await make_question(topic.id, status="published")
    clean = await make_question(topic.id, status="published")
    boundary = datetime(2026, 11, 2, 17, 30, tzinfo=UTC)
    async with app.state.sessionmaker() as s:
        s.add(
            ReviewState(
                user_id=user.id,
                question_id=wrong.id,
                due_at=NOW - timedelta(minutes=1),
                lapses=2,
            )
        )
        s.add(
            ReviewState(
                user_id=user.id,
                question_id=clean.id,
                due_at=NOW - timedelta(minutes=1),
                lapses=0,
            )
        )
        s.add(
            Attempt(
                user_id=user.id,
                question_id=wrong.id,
                context="study",
                answer=None,
                confidence=3,
                correct=True,
                grade="good",
                at=boundary,
            )
        )
        s.add(
            Attempt(
                user_id=user.id,
                question_id=wrong.id,
                context="study",
                answer=None,
                confidence=3,
                correct=False,
                grade="again",
                at=datetime(2026, 11, 2, 2, 0, tzinfo=UTC),
            )
        )
        await s.commit()

    cards = (await client.get("/api/review/wrong")).json()
    assert [card["question_id"] for card in cards] == [wrong.id]
    assert cards[0]["reason"] == "due"

    async with app.state.sessionmaker() as s:
        result = await stats(
            s, user=user, now=datetime(2026, 11, 3, 4, 0, tzinfo=UTC), tz=TZ
        )
    assert result.due_today == 2
    assert result.reviews_today == 1
    assert result.accuracy_7d == 0.5
    assert result.streak_days == 2


async def test_study_endpoints_require_login(client):
    for path in ("/api/study/queue", "/api/review/wrong", "/api/stats"):
        assert (await client.get(path)).status_code == 401
