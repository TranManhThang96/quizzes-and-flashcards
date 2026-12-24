from datetime import UTC, datetime

from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def _question(
    client, topic_id, *, prompt="2 + 2?", answer="4", level="easy", format_="mcq"
):
    if format_ == "mcq":
        content = {
            "prompt": prompt,
            "options": ["3", "4"],
            "answer": answer,
            "explanation": "vì 2 + 2 = 4",
        }
    elif format_ == "true_false":
        content = {
            "prompt": prompt,
            "options": ["Đúng", "Sai"],
            "answer": "Đúng",
            "explanation": "",
        }
    elif format_ == "flashcard":
        content = {"front": prompt, "back": "Back"}
    else:
        content = {
            "prompt": prompt,
            "reference_answer": "vì lãi kép",
            "key_points": ["lãi trên lãi"],
            "explanation": "",
        }
    created = await client.post(
        "/api/admin/questions",
        json={
            "topic_id": topic_id,
            "concept": {"title": prompt, "summary": ""},
            "format": format_,
            "mastery_level": 2,
            "level": level,
            "content": content,
        },
    )
    assert created.status_code == 201, created.text
    question_id = created.json()["id"]
    assert (
        await client.post(f"/api/admin/questions/{question_id}/publish")
    ).status_code == 200
    return question_id


def _config(topic_id, count, level="easy"):
    return {"build_config": [{"topic_id": topic_id, "level": level, "count": count}]}


async def test_preview_reports_each_line_shortage_and_only_picks_choice_formats(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    for prompt in ("a?", "b?"):
        await _question(client, topic.id, prompt=prompt)
    await _question(client, topic.id, prompt="tự luận?", format_="short_answer")
    await _question(client, topic.id, prompt="flash?", format_="flashcard")

    resp = await client.post("/api/admin/exams/preview", json=_config(topic.id, 3))

    body = resp.json()
    line = body["lines"][0]
    assert (line["requested"], line["available"]) == (3, 2)
    assert len(body["items"]) == 2 and body["total"] == 2
    assert {item["format"] for item in body["items"]} == {"mcq"}


async def test_create_refuses_to_fill_the_gap_from_elsewhere(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    await _question(client, topic.id)
    await _question(client, topic.id, level="hard", prompt="khó?")

    resp = await client.post(
        "/api/admin/exams", json={"title": "Thiếu", **_config(topic.id, 3)}
    )

    assert resp.status_code == 409
    assert resp.json()["detail"]["shortages"][0] == {
        "topic_id": topic.id,
        "level": "easy",
        "requested": 3,
        "available": 1,
        "missing": 2,
    }


async def test_created_exam_is_a_draft_with_ordered_questions(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    first = await _question(client, topic.id, prompt="a?")
    second = await _question(client, topic.id, prompt="b?")
    resp = await client.post(
        "/api/admin/exams", json={"title": "Đề 1", **_config(topic.id, 2)}
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "draft"
    assert [item["id"] for item in body["items"]] == [first, second]
    listed = (await client.get("/api/admin/exams")).json()
    assert listed == [
        {"id": body["id"], "title": "Đề 1", "status": "draft", "item_count": 2}
    ]


async def test_prefer_weak_puts_most_failed_first_and_untried_last(
    client, make_user, make_topic, app
):
    user = await make_user("alice", "correct-horse")
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    worst = await _question(client, topic.id, prompt="worst?")
    middle = await _question(client, topic.id, prompt="middle?")
    untried = await _question(client, topic.id, prompt="untried?")
    async with app.state.sessionmaker() as s:
        from app.models import Attempt

        for question_id, correct in (
            (worst, False),
            (worst, False),
            (middle, False),
            (middle, True),
            (middle, True),
        ):
            s.add(
                Attempt(
                    user_id=user.id,
                    question_id=question_id,
                    context="study",
                    answer=None,
                    confidence=3,
                    correct=correct,
                    grade="good" if correct else "again",
                    at=datetime.now(UTC),
                )
            )
        await s.commit()

    weak = await client.post(
        "/api/admin/exams/preview", json={**_config(topic.id, 3), "prefer_weak": True}
    )
    assert weak.json()["lines"][0]["selected_ids"] == [worst, middle, untried]
    random = await client.post("/api/admin/exams/preview", json=_config(topic.id, 3))
    assert set(random.json()["lines"][0]["selected_ids"]) == {worst, middle, untried}


async def test_draft_exam_questions_can_be_replaced_but_published_list_is_frozen(
    client, make_user, make_topic, make_question
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    first = await _question(client, topic.id, prompt="a?")
    second = await _question(client, topic.id, prompt="b?")
    flashcard = await make_question(topic.id, format="flashcard", status="published")
    exam_id = (
        await client.post(
            "/api/admin/exams", json={"title": "Đề", **_config(topic.id, 1)}
        )
    ).json()["id"]

    assert (
        await client.patch(
            f"/api/admin/exams/{exam_id}", json={"question_ids": [flashcard.id]}
        )
    ).status_code == 422
    assert (
        await client.patch(f"/api/admin/exams/{exam_id}", json={"question_ids": [9999]})
    ).status_code == 404
    assert (
        await client.patch(
            f"/api/admin/exams/{exam_id}", json={"question_ids": [first, first]}
        )
    ).status_code == 422
    swapped = await client.patch(
        f"/api/admin/exams/{exam_id}", json={"question_ids": [second, first]}
    )
    assert swapped.status_code == 200
    assert [item["id"] for item in swapped.json()["items"]] == [second, first]

    assert (await client.post(f"/api/admin/exams/{exam_id}/publish")).status_code == 200
    assert (
        await client.patch(
            f"/api/admin/exams/{exam_id}", json={"question_ids": [first]}
        )
    ).status_code == 409
    assert (await client.post(f"/api/admin/exams/{exam_id}/publish")).status_code == 409
    assert (await client.delete(f"/api/admin/exams/{exam_id}")).status_code == 409


async def test_publish_refuses_a_question_archived_after_it_was_picked(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    question_id = await _question(client, topic.id)
    exam_id = (
        await client.post(
            "/api/admin/exams", json={"title": "Đề", **_config(topic.id, 1)}
        )
    ).json()["id"]
    assert (
        await client.post(f"/api/admin/questions/{question_id}/archive")
    ).status_code == 200
    assert (await client.post(f"/api/admin/exams/{exam_id}/publish")).status_code == 409


async def test_regular_users_cannot_manage_exams(client, make_user):
    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/exams")).status_code == 403
    assert (
        await client.post("/api/admin/exams", json={"title": "x", **_config(1, 1)})
    ).status_code == 403
