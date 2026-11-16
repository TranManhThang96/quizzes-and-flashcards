from app.content import content_hash, parse_content
from app.dedupe import find_matches
from tests.fake_embeddings import FakeEmbeddings


async def _item(app, make_topic, *, front: str, embedding=None, status="published"):
    from app.models import Item

    topic = await make_topic("Tài chính")
    parsed = parse_content("flashcard", {"front": front, "back": "b"})
    async with app.state.sessionmaker() as session:
        item = Item(
            topic_id=topic.id,
            level="easy",
            kind="flashcard",
            content=parsed.model_dump(),
            status=status,
            content_hash=content_hash("flashcard", parsed),
            content_key=front,
            embedding=embedding,
        )
        session.add(item)
        await session.commit()
        return item


async def test_exact_hash_in_same_topic_blocks(app, settings, make_topic):
    item = await _item(app, make_topic, front="lãi kép")
    parsed = parse_content("flashcard", {"front": "lãi kép", "back": "b"})
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            kind="flashcard",
            topic_id=item.topic_id,
            key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None,
            settings=settings,
        )
    assert matches[0].item_id == item.id
    assert matches[0].source == "exact"
    assert matches[0].blocking is True


async def test_exact_hash_in_other_topic_only_warns(app, settings, make_topic):
    item = await _item(app, make_topic, front="lãi kép")
    other = await make_topic("Đầu tư")
    parsed = parse_content("flashcard", {"front": "lãi kép", "back": "b"})
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            kind="flashcard",
            topic_id=other.id,
            key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None,
            settings=settings,
        )
    assert matches[0].item_id == item.id
    assert matches[0].blocking is False
    assert matches[0].same_topic is False


async def test_semantic_match_uses_embedding_before_trigram(app, settings, make_topic):
    fake = FakeEmbeddings()
    vector = (await fake.embed(["lãi kép"]))[0]
    item = await _item(app, make_topic, front="lãi kép", embedding=vector)
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            kind="flashcard",
            topic_id=item.topic_id,
            key="lai kep",
            content_hash_value="different",
            embedding=vector,
            settings=settings,
        )
    assert matches[0].source == "embedding"
    assert matches[0].similarity > 0.99


async def test_trigram_fallback_when_embedding_is_none(app, settings, make_topic):
    item = await _item(app, make_topic, front="compound interest")
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            kind="flashcard",
            topic_id=item.topic_id,
            key="compound interest",
            content_hash_value="different",
            embedding=None,
            settings=settings,
        )
    assert matches[0].item_id == item.id
    assert matches[0].source == "trigram"
    assert matches[0].blocking is False


async def test_unrelated_content_returns_no_matches(app, settings, make_topic):
    await _item(app, make_topic, front="compound interest")
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session,
            kind="flashcard",
            topic_id=1,
            key="đạo hàm riêng",
            content_hash_value="different",
            embedding=None,
            settings=settings,
        )
    assert matches == []
