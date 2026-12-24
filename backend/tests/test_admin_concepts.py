from app.models import Concept, Question, ReviewState
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def test_concept_crud_lists_counts_and_filters(
    admin_client, make_topic, make_concept, make_question
):
    topic = await make_topic("Toán")
    other = await make_topic("Anh")
    concept = await make_concept(topic.id, title="Lãi kép", summary="Gốc + lãi")
    await make_question(
        topic.id, concept_id=concept.id, status="published", format="flashcard"
    )
    await make_question(
        topic.id, concept_id=concept.id, status="draft", format="short_answer"
    )
    await make_concept(other.id, title="Thì hiện tại")

    listed = (
        await admin_client.get("/api/admin/concepts", params={"topic_id": topic.id})
    ).json()
    assert [c["title"] for c in listed] == ["Lãi kép"]
    row = listed[0]
    assert row["topic_name"] == "Toán" and row["question_count"] == 2
    assert row["summary"] == "Gốc + lãi"
    found = (await admin_client.get("/api/admin/concepts", params={"q": "lãi"})).json()
    assert [c["id"] for c in found] == [concept.id]

    created = await admin_client.post(
        "/api/admin/concepts",
        json={"topic_id": topic.id, "title": "  Đạo hàm ", "summary": "s"},
    )
    assert created.status_code == 201
    new_id = created.json()["id"]
    patched = await admin_client.patch(
        f"/api/admin/concepts/{new_id}",
        json={"title": "Đạo hàm riêng", "summary": "mới"},
    )
    assert patched.status_code == 200
    assert (
        patched.json()["title"] == "Đạo hàm riêng"
        and patched.json()["question_count"] == 0
    )

    assert (
        await admin_client.post(
            "/api/admin/concepts", json={"topic_id": 9999, "title": "x"}
        )
    ).status_code == 404
    assert (await admin_client.get("/api/admin/concepts/9999")).status_code == 404
    assert (
        await admin_client.patch("/api/admin/concepts/9999", json={"title": "x"})
    ).status_code == 404
    assert (await admin_client.delete("/api/admin/concepts/9999")).status_code == 404

    deleted = await admin_client.delete(f"/api/admin/concepts/{new_id}")
    assert deleted.status_code == 204
    assert (await admin_client.get(f"/api/admin/concepts/{new_id}")).status_code == 404


async def test_deleting_a_concept_with_questions_is_409(
    admin_client, make_topic, make_concept, make_question
):
    topic = await make_topic("Toán")
    concept = await make_concept(topic.id, title="Còn câu")
    await make_question(topic.id, concept_id=concept.id)

    resp = await admin_client.delete(f"/api/admin/concepts/{concept.id}")

    assert resp.status_code == 409
    assert (
        await admin_client.get(f"/api/admin/concepts/{concept.id}")
    ).status_code == 200


async def test_duplicate_titles_are_allowed_so_ui_can_warn(admin_client, make_topic):
    topic = await make_topic("Toán")
    first = await admin_client.post(
        "/api/admin/concepts", json={"topic_id": topic.id, "title": "Lãi"}
    )
    second = await admin_client.post(
        "/api/admin/concepts", json={"topic_id": topic.id, "title": "lãi"}
    )
    assert first.status_code == second.status_code == 201


async def test_merge_moves_questions_and_keeps_history(
    admin_client, make_topic, make_user, make_concept, make_question, app
):
    topic = await make_topic("Toán")
    target = await make_concept(topic.id, title="Đích")
    source = await make_concept(topic.id, title="Nguồn")
    moved = await make_question(topic.id, concept_id=source.id, status="published")
    kept = await make_question(topic.id, concept_id=target.id, status="published")
    user = await make_user("alice")
    async with app.state.sessionmaker() as s:
        s.add(
            ReviewState(
                user_id=user.id,
                question_id=moved.id,
                due_at=moved.created_at,
                reps=2,
                lapses=1,
            )
        )
        await s.commit()

    resp = await admin_client.post(
        "/api/admin/concepts/merge",
        json={"target_id": target.id, "source_ids": [source.id]},
    )

    assert resp.status_code == 200
    assert resp.json() == {"id": target.id, "moved": 1, "removed": 1}
    async with app.state.sessionmaker() as s:
        assert (await s.get(Question, moved.id)).concept_id == target.id
        assert (await s.get(Question, kept.id)).concept_id == target.id
        assert await s.get(Concept, source.id) is None
        state = await s.get(ReviewState, (user.id, moved.id))
    assert state is not None and state.reps == 2 and state.lapses == 1
    listed = (
        await admin_client.get("/api/admin/concepts", params={"topic_id": topic.id})
    ).json()
    assert [(c["id"], c["question_count"]) for c in listed] == [(target.id, 2)]


async def test_merge_rejects_concepts_from_another_topic_and_changes_nothing(
    admin_client, make_topic, make_concept, make_question
):
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    target = await make_concept(math.id, title="Đích")
    same = await make_concept(math.id, title="Cùng chủ đề")
    foreign = await make_concept(english.id, title="Khác chủ đề")
    await make_question(math.id, concept_id=same.id)
    await make_question(english.id, concept_id=foreign.id)

    cross = await admin_client.post(
        "/api/admin/concepts/merge",
        json={"target_id": target.id, "source_ids": [same.id, foreign.id]},
    )
    assert cross.status_code == 422
    self_target = await admin_client.post(
        "/api/admin/concepts/merge",
        json={"target_id": target.id, "source_ids": [target.id]},
    )
    assert self_target.status_code == 422
    missing = await admin_client.post(
        "/api/admin/concepts/merge", json={"target_id": target.id, "source_ids": [9999]}
    )
    assert missing.status_code == 404

    assert (await admin_client.get(f"/api/admin/concepts/{same.id}")).json()[
        "question_count"
    ] == 1
    assert (await admin_client.get(f"/api/admin/concepts/{foreign.id}")).json()[
        "question_count"
    ] == 1
    listed = (
        await admin_client.get("/api/admin/concepts", params={"topic_id": math.id})
    ).json()
    assert {c["id"] for c in listed} == {target.id, same.id}
    assert listed[0]["question_count"] + listed[1]["question_count"] == 1


async def test_concepts_are_admin_only(client, make_user):
    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/concepts")).status_code == 403
    assert (
        await client.post("/api/admin/concepts", json={"topic_id": 1, "title": "x"})
    ).status_code == 403
