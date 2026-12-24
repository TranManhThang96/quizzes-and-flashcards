from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def _payload(topic_id: int, format_: str, content: dict, **extra):
    return {
        "topic_id": topic_id,
        "concept": {"title": "Khái niệm", "summary": ""},
        "format": format_,
        "mastery_level": 2,
        "level": "easy",
        "content": content,
        **extra,
    }


async def test_question_content_is_validated_per_format(client, make_user, make_topic):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    bad = [
        ("flashcard", {"front": "", "back": "b"}),
        ("mcq", {"prompt": "2+2", "options": ["4"], "answer": "4"}),
        (
            "true_false",
            {"prompt": "p", "options": ["Đúng", "Sai", "Khác"], "answer": "Đúng"},
        ),
        ("short_answer", {"prompt": "p", "reference_answer": "a", "key_points": []}),
        (
            "scenario",
            {
                "situation": "",
                "prompt": "p",
                "reference_answer": "a",
                "key_points": ["k"],
            },
        ),
    ]
    for format_, content in bad:
        resp = await client.post(
            "/api/admin/questions", json=await _payload(topic.id, format_, content)
        )
        assert resp.status_code == 422, format_

    ok = await client.post(
        "/api/admin/questions",
        json=await _payload(
            topic.id,
            "true_false",
            {
                "prompt": "2 + 2 = 4?",
                "options": ["Đúng", "Sai"],
                "answer": "Đúng",
                "explanation": "",
            },
        ),
    )
    assert ok.status_code == 201
    body = ok.json()
    assert body["status"] == "draft" and body["format"] == "true_false"
    assert body["concept_title"] == "Khái niệm" and body["mastery_level"] == 2
    assert body["concept_id"] > 0


async def test_inline_concept_and_existing_concept_are_both_accepted(
    client, make_user, make_topic, make_concept
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    concept = await make_concept(topic.id, title="Có sẵn")
    created = await client.post(
        "/api/admin/questions",
        json={
            "topic_id": topic.id,
            "concept_id": concept.id,
            "format": "short_answer",
            "mastery_level": 3,
            "level": "medium",
            "content": {
                "prompt": "Vì sao?",
                "reference_answer": "Vì lãi kép.",
                "key_points": ["Lãi trên gốc"],
                "explanation": "",
            },
        },
    )
    assert created.status_code == 201
    assert (
        created.json()["concept_id"] == concept.id
        and created.json()["concept_title"] == "Có sẵn"
    )

    # Either both or none of concept_id / concept is invalid.
    assert (
        await client.post(
            "/api/admin/questions",
            json={
                **await _payload(topic.id, "flashcard", {"front": "a", "back": "b"}),
                "concept_id": concept.id,
            },
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/admin/questions",
            json={
                k: v
                for k, v in (
                    await _payload(topic.id, "flashcard", {"front": "a", "back": "b"})
                ).items()
                if k != "concept"
            },
        )
    ).status_code == 422


async def test_duplicate_content_is_rejected_and_cross_topic_needs_force(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Anh")
    other = await make_topic("Khác")
    payload = await _payload(
        topic.id, "flashcard", {"front": "Hello   World", "back": "nghĩa"}
    )
    first = await client.post("/api/admin/questions", json=payload)
    assert first.status_code == 201
    assert (
        await client.post(
            "/api/admin/questions",
            json=await _payload(
                topic.id, "flashcard", {"front": "hello world", "back": "b"}
            ),
        )
    ).status_code == 409
    warned = await client.post(
        "/api/admin/questions",
        json=await _payload(
            other.id, "flashcard", {"front": "hello world", "back": "b"}
        ),
    )
    assert warned.status_code == 422
    match = warned.json()["detail"]["matches"][0]
    assert match["question_id"] == first.json()["id"] and match["format"] == "flashcard"
    forced = await client.post(
        "/api/admin/questions",
        json=await _payload(
            other.id, "flashcard", {"front": "hello world", "back": "b"}, force=True
        ),
    )
    assert forced.status_code == 201
    # Same content in the same format but a different format kind is not a duplicate.
    mcq = await client.post(
        "/api/admin/questions",
        json=await _payload(
            topic.id, "mcq", {"prompt": "khác?", "options": ["a", "b"], "answer": "a"}
        ),
    )
    assert mcq.status_code == 201
    archived = await client.post(f"/api/admin/questions/{first.json()['id']}/archive")
    assert archived.status_code == 200
    assert (
        await client.post(
            "/api/admin/questions",
            json=await _payload(
                topic.id, "flashcard", {"front": "HELLO WORLD", "back": "b"}
            ),
        )
    ).status_code == 409


async def test_check_duplicate_and_filters(client, make_user, make_topic, app):
    await _admin(client, make_user)
    topic = await make_topic("Anh")
    first = await client.post(
        "/api/admin/questions",
        json=await _payload(topic.id, "flashcard", {"front": "lãi kép", "back": "a"}),
    )
    question_id = first.json()["id"]
    check = await client.post(
        "/api/admin/questions/check-duplicate",
        json={
            "topic_id": topic.id,
            "format": "flashcard",
            "content": {"front": "LÃI KÉP", "back": "b"},
        },
    )
    assert check.status_code == 200
    assert check.json()["blocking"] is True
    assert check.json()["matches"][0]["question_id"] == question_id

    assert (
        await client.post(f"/api/admin/questions/{question_id}/publish")
    ).status_code == 200
    listed = (
        await client.get(
            "/api/admin/questions",
            params={
                "topic_id": topic.id,
                "format": "flashcard",
                "mastery_level": 2,
                "status": "published",
            },
        )
    ).json()
    assert [q["id"] for q in listed] == [question_id]
    assert (
        await client.get("/api/admin/questions", params={"format": "mcq"})
    ).json() == []
    assert (
        await client.patch(
            f"/api/admin/questions/{question_id}", json={"mastery_level": 3}
        )
    ).json()["mastery_level"] == 3
    assert (await client.get("/api/admin/questions/9999")).status_code == 404
    assert (
        await client.patch("/api/admin/questions/9999", json={"level": "hard"})
    ).status_code == 404


async def test_choice_answer_is_locked_by_a_published_exam_but_reference_is_editable(
    client, make_user, make_topic, make_question, make_exam, app
):
    admin = await make_user("root", "admin-password", role="admin")
    await login(client, "root", "admin-password")
    topic = await make_topic("Toán")
    mcq = await make_question(topic.id, format="mcq", status="published")
    open_q = await make_question(topic.id, format="short_answer", status="published")
    exam = await make_exam(title="Đề", user_id=admin.id, questions=[mcq.id])
    async with app.state.sessionmaker() as s:
        from app.models import Exam

        row = await s.get(Exam, exam.id)
        row.status = "published"
        await s.commit()

    locked = await client.patch(
        f"/api/admin/questions/{mcq.id}",
        json={
            "content": {
                "prompt": "2 + 2?",
                "options": ["3", "4"],
                "answer": "3",
                "explanation": "Bốn",
            }
        },
    )
    assert locked.status_code == 409
    editable = await client.patch(
        f"/api/admin/questions/{mcq.id}",
        json={
            "content": {
                "prompt": "2 + 2?",
                "options": ["3", "4"],
                "answer": "4",
                "explanation": "mới",
            }
        },
    )
    assert (
        editable.status_code == 200
        and editable.json()["content"]["explanation"] == "mới"
    )

    # Open-format reference answers are never locked by an exam.
    changed = await client.patch(
        f"/api/admin/questions/{open_q.id}",
        json={
            "content": {
                "prompt": open_q.content["prompt"],
                "reference_answer": "đáp án mới",
                "key_points": ["điểm mới"],
                "explanation": "",
            }
        },
    )
    assert (
        changed.status_code == 200
        and changed.json()["content"]["reference_answer"] == "đáp án mới"
    )

    # Archiving the exam releases the choice answer.
    async with app.state.sessionmaker() as s:
        from app.models import Exam

        row = await s.get(Exam, exam.id)
        row.status = "archived"
        await s.commit()
    released = await client.patch(
        f"/api/admin/questions/{mcq.id}",
        json={
            "content": {
                "prompt": "2 + 2?",
                "options": ["3", "4"],
                "answer": "3",
                "explanation": "mới",
            }
        },
    )
    assert released.status_code == 200


async def test_admin_questions_are_admin_only(client, make_user):
    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/questions")).status_code == 403
    assert (await client.post("/api/admin/questions", json={})).status_code == 403
