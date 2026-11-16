async def test_overview_returns_counts_and_seven_days(admin_client, make_user):
    await make_user("bob")
    response = await admin_client.get("/api/admin/overview")
    assert response.status_code == 200
    body = response.json()
    assert body["users_active"] == 2
    assert body["drafts"] == 0
    assert body["jobs_active"] == 0
    assert len(body["reviews_7d"]) == 7
    assert len(body["recent_jobs"]) == 0


async def test_overview_is_admin_only(client, make_user):
    assert (await client.get("/api/admin/overview")).status_code == 401
    await make_user("alice", "correct-horse")
    from tests.conftest import login

    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/overview")).status_code == 403
