from datetime import datetime
from zoneinfo import ZoneInfo

from app.config import Settings


async def test_vocab_search_and_filters(user_client, make_topic, make_item):
    topic = await make_topic("Tiếng Anh")
    await make_item(
        topic.id,
        kind="vocab",
        status="published",
        content={
            "word": "resilient",
            "part_of_speech": "adjective",
            "meaning": "kiên cường",
            "ipa": "/r/",
            "examples": [],
        },
    )
    body = (await user_client.get("/api/vocab", params={"q": "resil"})).json()
    assert body["total"] == 1
    assert body["items"][0]["content"]["word"] == "resilient"


async def test_attempt_history_lists_submitted_attempts(
    user_client, make_user, make_topic, make_item, make_exam
):
    author = await make_user("exam-author", role="admin")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, kind="question", status="published")
    exam = await make_exam(title="Đề 1", user_id=author.id, items=[item.id])
    attempt = (await user_client.post(f"/api/exams/{exam.id}/attempts")).json()
    await user_client.put(
        f"/api/attempts/{attempt['id']}/answers/{item.id}", json={"answer": "4"}
    )
    await user_client.post(f"/api/attempts/{attempt['id']}/submit")
    body = (await user_client.get("/api/attempts")).json()
    assert body[0]["exam_title"] == "Đề 1"
    assert body[0]["total"] == 1
    assert body[0]["correct"] in (0, 1)


async def test_stats_series_fills_missing_days(user_client):
    body = (await user_client.get("/api/stats/series", params={"days": 7})).json()
    assert len(body["days"]) == 7
    assert len(body["heatmap"]) == 84
    assert all(day["reviews"] >= 0 for day in body["days"])


async def test_stats_series_ends_on_the_local_today(user_client):
    body = (await user_client.get("/api/stats/series", params={"days": 7})).json()
    today = datetime.now(ZoneInfo(Settings().app_timezone)).date().isoformat()
    assert body["days"][-1]["date"] == today
    assert body["heatmap"][-1]["date"] == today
