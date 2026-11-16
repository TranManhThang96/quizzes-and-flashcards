"""Client embeddings tương thích OpenAI: batch, timeout và kiểm tra số chiều."""

from typing import Any, Protocol

from openai import AsyncOpenAI

from app.config import Settings


class EmbeddingError(RuntimeError):
    """Gateway lỗi, model rỗng, hoặc vector sai chiều."""


class Embeddings(Protocol):
    async def embed(self, texts: list[str]) -> list[list[float]]: ...


class OpenAiEmbeddings:
    """Bọc `embeddings.create`; mọi lỗi SDK được gói thành `EmbeddingError`."""

    def __init__(self, settings: Settings, *, client: Any | None = None) -> None:
        self._model = settings.embedding_model
        self._dim = settings.embedding_dim
        self._client = client or AsyncOpenAI(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key or "missing-key",
            timeout=settings.embedding_timeout_seconds,
            max_retries=0,
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:
        if not texts:
            return []
        if not self._model:
            raise EmbeddingError("QUIZZ_EMBEDDING_MODEL chưa đặt")
        try:
            response = await self._client.embeddings.create(
                model=self._model, input=texts
            )
        except Exception as exc:  # noqa: BLE001 - SDK ném nhiều lớp lỗi mạng
            raise EmbeddingError(f"Gọi embeddings thất bại: {exc}") from exc
        vectors = [list(entry.embedding) for entry in response.data]
        if len(vectors) != len(texts):
            raise EmbeddingError("Số vector trả về không khớp số input")
        for vector in vectors:
            if len(vector) != self._dim:
                raise EmbeddingError(
                    f"Embedding có {len(vector)} chiều, cấu hình cần {self._dim}"
                )
        return vectors
