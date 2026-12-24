from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def test_topics_are_admin_only(client, make_user):
    assert (await client.get("/api/admin/topics")).status_code == 401
    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/topics")).status_code == 403
    assert (
        await client.post("/api/admin/topics", json={"name": "Toán"})
    ).status_code == 403


async def test_slugs_are_ascii_and_unique(client, make_user):
    await _admin(client, make_user)
    first = await client.post("/api/admin/topics", json={"name": "Lập trình"})
    second = await client.post("/api/admin/topics", json={"name": "  lập   TRÌNH "})
    assert first.status_code == second.status_code == 201
    assert (
        first.json()["slug"] == "lap-trinh" and second.json()["slug"] == "lap-trinh-2"
    )


async def test_rename_keeps_the_stable_slug(client, make_user):
    await _admin(client, make_user)
    topic_id = (await client.post("/api/admin/topics", json={"name": "Toán"})).json()[
        "id"
    ]
    renamed = await client.patch(
        f"/api/admin/topics/{topic_id}", json={"name": "Toán học"}
    )
    assert renamed.json()["name"] == "Toán học" and renamed.json()["slug"] == "toan"
    assert (
        await client.patch("/api/admin/topics/9999", json={"name": "X"})
    ).status_code == 404


async def test_blank_or_oversized_names_are_422(client, make_user):
    await _admin(client, make_user)
    for payload in ({"name": ""}, {"name": "   "}, {"name": "x" * 121}):
        assert (await client.post("/api/admin/topics", json=payload)).status_code == 422


async def test_topic_counts_by_status(admin_client, make_topic, make_question):
    topic = await make_topic("Toán")
    other = await make_topic("Văn")
    await make_question(topic.id, status="draft")
    await make_question(topic.id, status="published")
    await make_question(topic.id, status="published")
    await make_question(other.id, status="archived")
    listed = (await admin_client.get("/api/admin/topics")).json()
    by_id = {entry["id"]: entry for entry in listed}
    assert by_id[topic.id]["counts"] == {"draft": 1, "published": 2, "archived": 0}
    assert by_id[other.id]["counts"] == {"draft": 0, "published": 0, "archived": 1}


async def test_deleting_a_topic_requires_no_concepts(client, make_user):
    await _admin(client, make_user)
    empty = (await client.post("/api/admin/topics", json={"name": "Rỗng"})).json()["id"]
    used = (await client.post("/api/admin/topics", json={"name": "Có concept"})).json()[
        "id"
    ]
    # Creating a question auto-creates a concept, so the topic now has both.
    await client.post(
        "/api/admin/questions",
        json={
            "topic_id": used,
            "concept": {"title": "K", "summary": ""},
            "format": "flashcard",
            "mastery_level": 1,
            "level": "easy",
            "content": {"front": "a", "back": "b"},
        },
    )
    assert (await client.delete(f"/api/admin/topics/{used}")).status_code == 409
    assert (await client.delete(f"/api/admin/topics/{empty}")).status_code == 204
    assert (await client.delete("/api/admin/topics/9999")).status_code == 404
