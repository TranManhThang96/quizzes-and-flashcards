import pytest

from app.config import Settings
from app.embeddings import EmbeddingError, OpenAiEmbeddings
from tests.fake_embeddings import FakeEmbeddings


async def test_fake_embeddings_are_deterministic_and_sized():
    fake = FakeEmbeddings(dim=8)
    first = await fake.embed(["xin chào"])
    second = await fake.embed(["xin chào"])
    assert first == second
    assert len(first[0]) == 8


async def test_missing_model_raises(settings):
    with pytest.raises(EmbeddingError):
        await OpenAiEmbeddings(settings).embed(["x"])


class _EmbeddingsApi:
    async def create(self, *, model: str, input: list[str]):
        class Entry:
            embedding = [0.0] * 8

        class Response:
            data = [Entry() for _ in input]

        return Response()


class _OpenAiStub:
    embeddings = _EmbeddingsApi()


async def test_wrong_dimension_raises():
    settings = Settings(
        database_url="postgresql+psycopg://u:p@127.0.0.1/db",
        embedding_model="test",
        embedding_dim=4,
    )
    with pytest.raises(EmbeddingError):
        await OpenAiEmbeddings(settings, client=_OpenAiStub()).embed(["x"])


async def test_empty_input_skips_the_gateway(settings):
    client = OpenAiEmbeddings(settings)
    assert await client.embed([]) == []
