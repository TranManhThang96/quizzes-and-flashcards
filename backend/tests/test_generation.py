import pytest
from sqlalchemy import select

from app.clock import utcnow
from app.generation import GenerationError, run_job
from app.models import GenerationCandidate, GenerationJob, Question
from tests.fake_embeddings import FakeEmbeddings
from tests.fake_llm import FakeLlm, batch, flashcard


async def _run(app, job_id, llm, *, embedder=None, chunk_chars: int = 8000):
    async with app.state.sessionmaker() as session:
        job = await session.get(GenerationJob, job_id)
        return await run_job(
            session,
            job,
            llm=llm,
            embedder=embedder,
            settings=app.state.settings,
            now=utcnow,
            chunk_chars=chunk_chars,
        )


async def _candidates(app):
    async with app.state.sessionmaker() as session:
        return list(
            (
                await session.execute(
                    select(GenerationCandidate).order_by(GenerationCandidate.id)
                )
            ).scalars()
        )


async def _questions(app):
    async with app.state.sessionmaker() as session:
        return list((await session.execute(select(Question))).scalars())


async def test_generation_writes_candidates_not_items(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 2}]},
    )
    llm = FakeLlm(
        [
            batch(
                flashcard("easy", "Lãi kép là gì?"),
                flashcard("easy", "Lạm phát là gì?"),
            )
        ]
    )

    result = await _run(app, job.id, llm)

    assert result == {"generated": 2, "duplicate_in_job": 0, "chunks_failed": 0}
    candidates = await _candidates(app)
    assert {candidate.status for candidate in candidates} == {"pending"}
    assert {candidate.level for candidate in candidates} == {"easy"}
    assert {candidate.kind for candidate in candidates} == {"flashcard"}
    assert await _questions(app) == []


async def test_rerunning_the_same_job_does_not_duplicate_candidates(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 2}]},
    )
    answers = [
        flashcard("easy", "Lãi kép là gì?"),
        flashcard("easy", "Cổ phiếu là gì?"),
    ]

    first = await _run(app, job.id, FakeLlm([batch(*answers)]))
    second = await _run(app, job.id, FakeLlm([batch(*answers)]))

    assert first["generated"] == 2
    assert second == {"generated": 0, "duplicate_in_job": 2, "chunks_failed": 0}
    assert len(await _candidates(app)) == 2


async def test_existing_content_becomes_a_blocking_candidate(
    app, make_topic, make_source, make_job, make_question
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    await make_question(
        topic.id,
        content={"front": "Lãi kép là gì?", "back": "cũ"},
        status="published",
    )
    await make_question(
        topic.id,
        content={"front": "Lạm phát là gì?", "back": "cũ"},
        status="archived",
    )
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 3}]},
    )
    llm = FakeLlm(
        [
            batch(
                flashcard("easy", "Lãi kép là gì?"),
                flashcard("easy", "LẠM PHÁT  là gì?"),
                flashcard("easy", "Cổ phiếu là gì?"),
            )
        ]
    )

    result = await _run(app, job.id, llm)

    assert result["generated"] == 3
    candidates = await _candidates(app)
    assert len(candidates) == 3
    assert sum(candidate.blocking for candidate in candidates) == 2
    # The two seeded questions are the only rows: generation wrote candidates only.
    assert len(await _questions(app)) == 2


async def test_counts_are_distributed_across_chunks(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    text = "\n\n".join(f"Đoạn {index} " + "x" * 40 for index in range(3))
    source = await make_source(text=text)
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 6}]},
    )
    llm = FakeLlm(
        [
            batch(*(flashcard("easy", f"câu {chunk}-{index}") for index in range(2)))
            for chunk in range(3)
        ]
    )

    result = await _run(app, job.id, llm, chunk_chars=60)

    assert len(llm.calls) == 3
    assert result["generated"] == 6
    for call in llm.calls:
        assert "easy: 2" in call[1]["content"]


async def test_candidates_get_embeddings_when_available(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    )
    embedder = FakeEmbeddings()

    await _run(
        app,
        job.id,
        FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))]),
        embedder=embedder,
    )

    candidates = await _candidates(app)
    assert candidates[0].embedding is not None
    assert len(candidates[0].embedding) == 1536
    assert embedder.calls == [["lãi kép là gì?"]]


async def test_embedding_failure_keeps_the_job_usable(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    )

    result = await _run(
        app,
        job.id,
        FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))]),
        embedder=FakeEmbeddings(fail=True),
    )

    assert result["generated"] == 1
    candidates = await _candidates(app)
    assert candidates[0].embedding is None


async def test_invalid_params_fail_the_job_before_calling_the_llm(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "podcast", "levels": [{"level": "easy", "count": 1}]},
    )
    llm = FakeLlm([])

    with pytest.raises(GenerationError):
        await _run(app, job.id, llm)

    assert llm.calls == []


QUESTION = {
    "type": "mcq",
    "prompt": "2 + 2 bằng mấy?",
    "options": ["3", "4", "5"],
    "answer": "4",
    "explanation": "Số học cơ bản.",
}


async def test_question_candidates_keep_type_for_step_4(
    app, make_topic, make_source, make_job
):
    from app.llm import validate_response

    data = {"items": [{"level": "easy", "content": QUESTION}]}
    accepted = validate_response("question", data, {"easy": 1})
    assert accepted[0]["content"]["type"] == "mcq"
    assert "type" not in accepted[0]["content"]["options"]
