import pytest
from sqlalchemy.exc import IntegrityError

from app.models import GenerationCandidate


async def test_candidate_is_unique_per_job(app, make_topic, make_source, make_job):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    )
    async with app.state.sessionmaker() as session:
        for _ in range(2):
            session.add(
                GenerationCandidate(
                    job_id=job.id,
                    level="easy",
                    kind="flashcard",
                    content={"front": "a", "back": "b"},
                    content_key="a",
                    content_hash="same-hash",
                )
            )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()


async def test_candidate_defaults_are_pending_and_not_blocking(
    app, make_topic, make_source, make_job
):
    from sqlalchemy import select

    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id)
    async with app.state.sessionmaker() as session:
        session.add(
            GenerationCandidate(
                job_id=job.id,
                level="easy",
                kind="flashcard",
                content={"front": "f", "back": "b"},
                content_key="f",
                content_hash="hash-f",
            )
        )
        await session.commit()
        candidate = (await session.execute(select(GenerationCandidate))).scalar_one()
    assert candidate.status == "pending"
    assert candidate.blocking is False
    assert candidate.similar == []
