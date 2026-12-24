import asyncio

from sqlalchemy import select

from app.generation_runner import GenerationRunner
from app.models import GenerationCandidate, GenerationJob, Question
from tests.fake_llm import FakeLlm, batch, flashcard


async def _make_job(app, make_topic, make_source, make_job):
    topic = await make_topic("Tài chính")
    source = await make_source()
    return await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    )


def _runner(app, settings, llm):
    return GenerationRunner(
        engine=app.state.engine,
        sessionmaker=app.state.sessionmaker,
        settings=settings,
        llm=llm,
        embedder=None,
    )


async def test_runner_completes_a_job_without_creating_items(
    app, settings, make_topic, make_source, make_job
):
    job = await _make_job(app, make_topic, make_source, make_job)
    runner = _runner(
        app, settings, FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))])
    )

    # Call run_once directly: starting the loop would race with this call for
    # the same queued job. The loop itself is covered below.
    assert await runner.run_once() is True

    async with app.state.sessionmaker() as session:
        stored = await session.get(GenerationJob, job.id)
        candidates = list(
            (await session.execute(select(GenerationCandidate))).scalars()
        )
        items = list((await session.execute(select(Question))).scalars())
    assert stored is not None
    assert stored.status == "succeeded"
    assert stored.finished_at is not None
    assert len(candidates) == 1
    assert items == []


async def test_an_empty_queue_does_no_work(app, settings):
    runner = _runner(app, settings, FakeLlm([]))
    assert await runner.run_once() is False


async def test_the_loop_processes_a_queued_job(
    app, settings, make_topic, make_source, make_job
):
    job = await _make_job(app, make_topic, make_source, make_job)
    runner = _runner(
        app, settings, FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))])
    )
    assert await runner.start() is True
    try:
        for _ in range(50):
            await asyncio.sleep(0.05)
            async with app.state.sessionmaker() as session:
                stored = await session.get(GenerationJob, job.id)
            if stored is not None and stored.status == "succeeded":
                break
        else:
            raise AssertionError("the runner loop did not process the job")
    finally:
        await runner.stop()


async def test_second_runner_cannot_take_the_lock(app, settings):
    first = _runner(app, settings, FakeLlm([]))
    second = _runner(app, settings, FakeLlm([]))
    assert await first.start() is True
    try:
        assert await second.start() is False
    finally:
        await first.stop()


async def test_stop_cancels_the_loop(app, settings):
    runner = _runner(app, settings, FakeLlm([]))
    await runner.start()
    await runner.stop()
    assert runner.running is False
