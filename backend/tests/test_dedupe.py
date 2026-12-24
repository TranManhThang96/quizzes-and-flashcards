from app.content import content_hash, parse_content
from app.dedupe import find_matches
from tests.fake_embeddings import FakeEmbeddings


async def _question(app, make_topic, *, front: str, embedding=None, status="published"):
    topic = await make_topic("Tài chính")
    parsed = parse_content("flashcard", {"front": front, "back": "b"})
    async with app.state.sessionmaker() as session:
        from app.models import Concept, Question

        concept = Concept(topic_id=topic.id, title=front[:200], summary="")
        session.add(concept)
        await session.flush()
        question = Question(
            topic_id=topic.id,
            concept_id=concept.id,
            format="flashcard",
            mastery_level=1,
            level="easy",
            content=parsed.model_dump(),
            status=status,
            content_hash=content_hash("flashcard", parsed),
            content_key=front,
            embedding=embedding,
        )
        session.add(question)
        await session.commit()
        return question


async def test_exact_hash_in_same_topic_blocks(app, settings, make_topic):
    question = await _question(app, make_topic, front="lãi kép")
    parsed = parse_content("flashcard", {"front": "lãi kép", "back": "b"})
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            format="flashcard",
            topic_id=question.topic_id,
            key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None,
            settings=settings,
        )
    assert matches[0].question_id == question.id
    assert matches[0].format == "flashcard" and matches[0].source == "exact"
    assert matches[0].blocking is True


async def test_exact_hash_in_other_topic_only_warns(app, settings, make_topic):
    question = await _question(app, make_topic, front="lãi kép")
    other = await make_topic("Đầu tư")
    parsed = parse_content("flashcard", {"front": "lãi kép", "back": "b"})
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            format="flashcard",
            topic_id=other.id,
            key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None,
            settings=settings,
        )
    assert matches[0].question_id == question.id
    assert matches[0].blocking is False and matches[0].same_topic is False


async def test_semantic_match_uses_embedding_before_trigram(app, settings, make_topic):
    fake = FakeEmbeddings()
    vector = (await fake.embed(["lãi kép"]))[0]
    question = await _question(app, make_topic, front="lãi kép", embedding=vector)
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            format="flashcard",
            topic_id=question.topic_id,
            key="lai kep",
            content_hash_value="different",
            embedding=vector,
            settings=settings,
        )
    assert matches[0].source == "embedding" and matches[0].similarity > 0.99


async def test_trigram_fallback_when_embedding_is_none(app, settings, make_topic):
    question = await _question(app, make_topic, front="compound interest")
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            format="flashcard",
            topic_id=question.topic_id,
            key="compound interest",
            content_hash_value="different",
            embedding=None,
            settings=settings,
        )
    assert matches[0].question_id == question.id
    assert matches[0].source == "trigram" and matches[0].blocking is False


async def test_other_formats_and_excluded_question_are_not_matched(
    app, settings, make_topic
):
    flash = await _question(app, make_topic, front="lãi kép")
    parsed = parse_content("flashcard", {"front": "lãi kép", "back": "b"})
    async with app.state.sessionmaker() as session:
        other_format = await find_matches(
            session,
            format="vocab",
            topic_id=flash.topic_id,
            key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None,
            settings=settings,
        )
        excluded = await find_matches(
            session,
            format="flashcard",
            topic_id=flash.topic_id,
            key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None,
            exclude_question_id=flash.id,
            settings=settings,
        )
    assert other_format == [] and excluded == []


async def test_unrelated_content_returns_no_matches(app, settings, make_topic):
    await _question(app, make_topic, front="compound interest")
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            format="flashcard",
            topic_id=1,
            key="đạo hàm riêng",
            content_hash_value="different",
            embedding=None,
            settings=settings,
        )
    assert matches == []
