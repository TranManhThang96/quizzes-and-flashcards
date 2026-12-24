from sqlalchemy import select

from app.clock import utcnow
from app.models import Concept, GenerationCandidate, GenerationJob, Question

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


async def _questions(app):
    async with app.state.sessionmaker() as session:
        return list((await session.execute(select(Question))).scalars())


async def _concepts(app):
    async with app.state.sessionmaker() as session:
        return list((await session.execute(select(Concept))).scalars())


async def test_list_candidates_and_job_fields(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidates = (await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")).json()
    assert candidates[0]["similar"] is not None and candidates[0]["kind"] == "question"
    detail = (await admin_client.get(f"/api/admin/jobs/{job.id}")).json()
    assert detail["candidate_count"] == 1 and detail["finished_at"] is not None


async def test_patch_candidate_recomputes_key_and_hash_by_format(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    edited = {**QUESTION, "prompt": "  2   +  2  bằng mấy?"}
    patched = await admin_client.patch(
        f"/api/admin/jobs/{job.id}/candidates/{candidate['id']}",
        json={"content": edited, "level": "hard"},
    )
    assert patched.status_code == 200
    body = patched.json()
    assert body["level"] == "hard"
    assert body["content"]["type"] == "mcq"
    from app.content import content_hash, parse_content

    parsed = parse_content("mcq", edited)
    assert body["content_hash"] == content_hash("mcq", parsed)
    assert body["similar"] == [] or isinstance(body["similar"], list)


async def test_commit_creates_one_concept_per_candidate_and_is_idempotent(
    admin_client, app, make_topic, make_source, make_job
):
    job, topic = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    payload = {
        "publish": False,
        "items": [{"candidate_id": candidate["id"], "include": True}],
    }
    first = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert first.status_code == 200 and first.json()["saved"] == 1
    created = first.json()["items"][0]
    assert created["format"] == "mcq" and created["mastery_level"] == 2
    assert created["concept_title"] == "2 + 2 bằng mấy?"
    assert "type" not in created["content"] and created["status"] == "draft"
    second = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert second.status_code == 200 and second.json()["saved"] == 0
    questions = await _questions(app)
    concepts = await _concepts(app)
    assert len(questions) == 1 and len(concepts) == 1
    assert (
        questions[0].concept_id == concepts[0].id and concepts[0].topic_id == topic.id
    )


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


async def test_commit_skips_exact_duplicate_without_leaving_an_empty_concept(
    admin_client, app, make_topic, make_source, make_job, make_question
):
    job, topic = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    seeded = await make_question(
        topic.id,
        format="mcq",
        status="published",
        content={k: v for k, v in QUESTION.items() if k != "type"},
    )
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
    assert body["skipped"][0]["question_id"] == seeded.id
    assert len(await _questions(app)) == 1
    assert len(await _concepts(app)) == 1


async def test_cross_topic_duplicate_needs_force(
    admin_client, app, make_topic, make_source, make_job, make_question
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    other = await make_topic("Đầu tư")
    await make_question(
        other.id,
        format="mcq",
        status="published",
        content={k: v for k, v in QUESTION.items() if k != "type"},
    )
    payload = {
        "publish": False,
        "items": [{"candidate_id": candidate["id"], "include": True}],
    }
    blocked = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert blocked.status_code == 422
    assert blocked.json()["detail"]["matches"][0]["format"] == "mcq"
    forced = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={
            "publish": False,
            "items": [
                {"candidate_id": candidate["id"], "include": True, "force": True}
            ],
        },
    )
    assert forced.status_code == 200 and forced.json()["saved"] == 1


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


async def test_flashcard_candidate_commits_with_default_mastery_one(
    app, admin_client, make_topic, make_source, make_job
):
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
    assert response.status_code == 200 and response.json()["saved"] == 1
    item = response.json()["items"][0]
    assert item["format"] == "flashcard" and item["mastery_level"] == 1
    assert item["concept_title"] == "lãi kép"


async def test_discarding_and_missing_candidates_are_reported(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    discarded = await admin_client.delete(
        f"/api/admin/jobs/{job.id}/candidates/{candidate['id']}"
    )
    assert discarded.status_code == 204
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={
            "publish": False,
            "items": [
                {"candidate_id": candidate["id"], "include": True},
                {"candidate_id": 9999, "include": True},
            ],
        },
    )
    body = response.json()
    assert body["saved"] == 0
    assert [s["reason"] for s in body["skipped"]] == ["missing", "missing"]
