from datetime import datetime
from zoneinfo import ZoneInfo

from app.config import Settings


async def test_vocab_search_and_filters(user_client, make_topic, make_question):
    topic = await make_topic("Tiếng Anh")
    await make_question(
        topic.id,
        format="vocab",
        status="published",
        content={
            "word": "resilient",
            "part_of_speech": "adjective",
            "meaning": "kiên cường",
            "ipa": "/r/",
            "examples": [],
        },
    )
    await make_question(topic.id, format="flashcard", status="published")
    body = (await user_client.get("/api/vocab", params={"q": "resil"})).json()
    assert body["total"] == 1
    assert body["items"][0]["content"]["word"] == "resilient"
    assert body["items"][0]["question_id"] > 0
    assert (await user_client.get("/api/vocab")).json()["total"] == 1


async def test_catalog_counts_published_questions(
    user_client, make_topic, make_question
):
    topic = await make_topic("Toán")
    await make_question(topic.id, format="flashcard", status="published")
    await make_question(topic.id, format="flashcard", status="draft")

    body = (await user_client.get("/api/topics")).json()

    assert body == [
        {"id": topic.id, "name": "Toán", "slug": topic.slug, "published_questions": 1}
    ]


async def test_attempt_history_lists_submitted_exams(
    user_client, make_user, make_topic, make_question, make_exam
):
    author = await make_user("exam-author", role="admin")
    topic = await make_topic("Toán")
    question = await make_question(topic.id, format="mcq", status="published")
    exam = await make_exam(title="Đề 1", user_id=author.id, questions=[question.id])
    attempt = (await user_client.post(f"/api/exams/{exam.id}/attempts")).json()
    await user_client.put(
        f"/api/attempts/{attempt['id']}/answers/{question.id}", json={"answer": "4"}
    )
    await user_client.post(f"/api/attempts/{attempt['id']}/submit")
    body = (await user_client.get("/api/attempts")).json()
    assert body[0]["exam_title"] == "Đề 1"
    assert body[0]["total"] == 1 and body[0]["correct"] == 1


async def test_stats_series_fills_missing_days_and_counts_attempts(
    user_client, make_topic, make_question, app
):
    body = (await user_client.get("/api/stats/series", params={"days": 7})).json()
    assert len(body["days"]) == 7 and len(body["heatmap"]) == 84
    today = datetime.now(ZoneInfo(Settings().app_timezone)).date().isoformat()
    assert body["days"][-1]["date"] == today
    assert body["heatmap"][-1]["date"] == today

    async with app.state.sessionmaker() as s:
        from sqlalchemy import select

        from app.models import Attempt, User

        user_id = (
            await s.execute(select(User.id).where(User.username == "reader"))
        ).scalar_one()
        topic = await make_topic("Toán")
        question = await make_question(topic.id, status="published")
        s.add(
            Attempt(
                user_id=user_id,
                question_id=question.id,
                context="study",
                answer=None,
                confidence=3,
                correct=True,
                grade="good",
                at=datetime.now(ZoneInfo("UTC")),
            )
        )
        await s.commit()

    body = (await user_client.get("/api/stats/series", params={"days": 7})).json()
    assert body["days"][-1]["reviews"] == 1 and body["days"][-1]["correct"] == 1
    [stat] = [t for t in body["topics"] if t["topic_id"] == topic.id]
    assert stat["published"] == 1 and stat["seen"] == 0 and stat["accuracy"] == 1.0
