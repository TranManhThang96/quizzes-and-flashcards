async def test_overview_returns_counts_and_seven_days(
    admin_client, make_user, make_topic, make_question
):
    await make_user("bob")
    topic = await make_topic("Toán")
    draft = await make_question(topic.id, status="draft")
    published = await make_question(topic.id, status="published")
    await make_question(topic.id, concept_id=published.concept_id, status="published")
    response = await admin_client.get("/api/admin/overview")
    assert response.status_code == 200
    body = response.json()
    assert body["users_active"] == 2
    assert body["drafts"] == 1
    assert body["jobs_active"] == 0
    assert body["published_questions"] == 2
    assert body["published_concepts"] == 1
    assert "published_items" not in body
    assert len(body["reviews_7d"]) == 7
    assert len(body["recent_jobs"]) == 0
    assert draft.id != published.id


async def test_overview_is_admin_only(client, make_user):
    assert (await client.get("/api/admin/overview")).status_code == 401
    await make_user("alice", "correct-horse")
    from tests.conftest import login

    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/overview")).status_code == 403
