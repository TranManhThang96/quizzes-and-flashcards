from sqlalchemy import select

from app.clock import utcnow
from app.content import content_hash, parse_content
from app.models import GenerationCandidate, GenerationJob, Item

QUESTION = {
    "type": "mcq",
    "prompt": "2 + 2 bằng mấy?",
    "options": ["3", "4", "5"],
    "answer": "4",
    "explanation": "Số học cơ bản.",
}


async def _seed_job(app, make_topic, make_source, make_job, *, status="succeeded"):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "question", "levels": [{"level": "easy", "count": 1}]},
    )
    async with app.state.sessionmaker() as session:
        stored = await session.get(GenerationJob, job.id)
        assert stored is not None
        stored.status = status
        stored.finished_at = utcnow() if status == "succeeded" else None
        session.add(
            GenerationCandidate(
                job_id=stored.id,
                level="easy",
                kind="question",
                content=QUESTION,
                content_key="2 + 2 bằng mấy?",
                content_hash="seed-hash",
            )
        )
        await session.commit()
    return job, topic


async def _candidate(client, job_id):
    response = await client.get(f"/api/admin/jobs/{job_id}/candidates")
    assert response.status_code == 200
    return response.json()[0]


async def test_list_candidates_and_job_fields(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidates = (await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")).json()
    assert candidates[0]["similar"] is not None
    assert candidates[0]["status"] == "pending"
    detail = (await admin_client.get(f"/api/admin/jobs/{job.id}")).json()
    assert detail["candidate_count"] == 1
    assert detail["finished_at"] is not None


async def test_patch_rejects_invalid_content(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    response = await admin_client.patch(
        f"/api/admin/jobs/{job.id}/candidates/{candidate['id']}",
        json={"content": {**QUESTION, "answer": "9"}},
    )
    assert response.status_code == 422


async def test_patch_recomputes_hash_and_accepts_a_new_answer(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    response = await admin_client.patch(
        f"/api/admin/jobs/{job.id}/candidates/{candidate['id']}",
        json={"content": {**QUESTION, "options": ["3", "5"], "answer": "5"}},
    )
    assert response.status_code == 200
    assert response.json()["content"]["answer"] == "5"
    assert response.json()["content_hash"] != "seed-hash"


async def test_delete_hides_the_candidate_from_the_default_list(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    response = await admin_client.delete(
        f"/api/admin/jobs/{job.id}/candidates/{candidate['id']}"
    )
    assert response.status_code == 204
    assert (await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")).json() == []


async def test_commit_creates_draft_items_and_is_idempotent(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    payload = {
        "publish": False,
        "items": [{"candidate_id": candidate["id"], "include": True}],
    }
    first = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert first.status_code == 200
    assert first.json()["saved"] == 1
    second = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert second.status_code == 200
    assert second.json()["saved"] == 0
    async with app.state.sessionmaker() as session:
        items = list((await session.execute(select(Item))).scalars())
    assert len(items) == 1
    assert items[0].status == "draft"


async def test_commit_can_publish_directly(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={
            "publish": True,
            "items": [{"candidate_id": candidate["id"], "include": True}],
        },
    )
    assert response.status_code == 200
    assert response.json()["items"][0]["status"] == "published"


async def test_commit_skips_an_exact_duplicate(
    admin_client, app, make_topic, make_source, make_job
):
    job, topic = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    parsed = parse_content("question", QUESTION)
    async with app.state.sessionmaker() as session:
        session.add(
            Item(
                topic_id=topic.id,
                level="easy",
                kind="question",
                content=parsed.model_dump(),
                status="published",
                content_hash=content_hash("question", parsed),
                content_key="2 + 2 bằng mấy?",
            )
        )
        await session.commit()
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={
            "publish": False,
            "items": [{"candidate_id": candidate["id"], "include": True}],
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["saved"] == 0
    assert body["skipped"][0]["reason"] == "duplicate"
    async with app.state.sessionmaker() as session:
        assert len(list((await session.execute(select(Item))).scalars())) == 1


async def test_cross_topic_duplicate_needs_force(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    other = await make_topic("Đầu tư")
    parsed = parse_content("question", QUESTION)
    async with app.state.sessionmaker() as session:
        session.add(
            Item(
                topic_id=other.id,
                level="easy",
                kind="question",
                content=parsed.model_dump(),
                status="published",
                content_hash=content_hash("question", parsed),
                content_key="2 + 2 bằng mấy?",
            )
        )
        await session.commit()
    payload = {
        "publish": False,
        "items": [{"candidate_id": candidate["id"], "include": True}],
    }
    blocked = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert blocked.status_code == 422
    forced = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={
            "publish": False,
            "items": [
                {"candidate_id": candidate["id"], "include": True, "force": True}
            ],
        },
    )
    assert forced.status_code == 200
    assert forced.json()["saved"] == 1


async def test_commit_requires_a_finished_job(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job, status="running")
    candidate = await _candidate(admin_client, job.id)
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={
            "publish": False,
            "items": [{"candidate_id": candidate["id"], "include": True}],
        },
    )
    assert response.status_code == 409


async def test_flashcard_candidate_commits(
    app, admin_client, make_topic, make_source, make_job
):
    # A non-question kind goes through the same commit path without option rules.
    topic = await make_topic("Từ vựng")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    )
    async with app.state.sessionmaker() as session:
        stored = await session.get(GenerationJob, job.id)
        stored.status = "succeeded"
        stored.finished_at = utcnow()
        session.add(
            GenerationCandidate(
                job_id=stored.id,
                level="easy",
                kind="flashcard",
                content={"front": "lãi kép", "back": "lãi cộng dồn"},
                content_key="lãi kép",
                content_hash="flash-hash",
            )
        )
        await session.commit()
    candidate = (await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")).json()[
        0
    ]
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={
            "publish": False,
            "items": [{"candidate_id": candidate["id"], "include": True}],
        },
    )
    assert response.status_code == 200
    assert response.json()["saved"] == 1
