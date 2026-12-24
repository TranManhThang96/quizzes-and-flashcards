"""Sinh candidate từ một nguồn: gọi LLM theo chunk, chưa ghi vào `items`."""

import logging
from collections.abc import Callable
from datetime import datetime

from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.chunking import chunk_text, plan_chunks
from app.config import Settings
from app.content import Level, content_hash, legacy_format, parse_content
from app.content import content_key as build_content_key
from app.dedupe import find_matches
from app.embeddings import EmbeddingError, Embeddings
from app.llm import JsonLlm, generate_chunk
from app.models import GenerationCandidate, GenerationJob, Source, Topic

Clock = Callable[[], datetime]
log = logging.getLogger(__name__)


class GenerationError(RuntimeError):
    """Job không chạy được: tham số sai, nguồn/chủ đề biến mất hoặc LLM lỗi."""


class LevelCount(BaseModel):
    level: Level
    count: int = Field(ge=1, le=50)


class JobParams(BaseModel):
    """Tham số job, dùng chung cho API và dịch vụ sinh nội dung."""

    kind: str
    levels: list[LevelCount] = Field(min_length=1)

    @model_validator(mode="after")
    def _levels_are_unique(self) -> "JobParams":
        levels = [entry.level for entry in self.levels]
        if len(set(levels)) != len(levels):
            raise ValueError("levels must not repeat")
        if self.kind not in ("flashcard", "vocab", "question"):
            raise ValueError("kind must be flashcard, vocab or question")
        return self

    @property
    def total(self) -> int:
        return sum(entry.count for entry in self.levels)

    def counts(self) -> dict[str, int]:
        return {entry.level: entry.count for entry in self.levels}


async def _insert_candidate(
    session: AsyncSession,
    *,
    job_id: int,
    kind: str,
    level: str,
    content: dict[str, object],
) -> bool:
    """Chèn một candidate, bỏ qua nếu job đã có đúng nội dung đó.

    Trùng được xử lý ở tầng DB nên một job bị reclaim giữa đường chạy lại chunk
    đầu vẫn không nhân đôi candidate.
    """
    format_ = legacy_format(kind, content)
    parsed = parse_content(format_, content)
    stored = parsed.model_dump()
    if kind == "question":
        stored["type"] = content.get("type", "mcq")
    statement = (
        pg_insert(GenerationCandidate)
        .values(
            job_id=job_id,
            level=level,
            kind=kind,
            content=stored,
            content_key=build_content_key(format_, parsed),
            content_hash=content_hash(format_, parsed),
        )
        .on_conflict_do_nothing(index_elements=["job_id", "content_hash"])
        .returning(GenerationCandidate.id)
    )
    return (await session.execute(statement)).scalar_one_or_none() is not None


async def annotate_candidates(
    session: AsyncSession,
    job: GenerationJob,
    *,
    embedder: Embeddings | None,
    settings: Settings,
) -> None:
    """Gắn embedding và điểm trùng cho mọi candidate còn `pending` của job."""
    candidates = list(
        (
            await session.execute(
                select(GenerationCandidate)
                .where(GenerationCandidate.job_id == job.id)
                .where(GenerationCandidate.status == "pending")
                .order_by(GenerationCandidate.id)
            )
        ).scalars()
    )
    if not candidates:
        return

    if embedder is not None:
        try:
            vectors = await embedder.embed([c.content_key for c in candidates])
            for candidate, vector in zip(candidates, vectors, strict=True):
                candidate.embedding = vector
        except EmbeddingError as exc:
            # Dedupe is advisory: a gateway failure must not throw away work
            # the admin can still review and save.
            log.warning("Bỏ qua so khớp ngữ nghĩa: %s", exc)

    for candidate in candidates:
        format_ = legacy_format(candidate.kind, candidate.content)
        matches = await find_matches(
            session,
            format=format_,
            topic_id=job.topic_id,
            key=candidate.content_key,
            content_hash_value=candidate.content_hash,
            embedding=candidate.embedding,
            settings=settings,
        )
        candidate.similar = [match.as_dict() for match in matches]
        candidate.similarity = matches[0].similarity if matches else None
        candidate.similarity_source = matches[0].source if matches else None
        candidate.blocking = any(match.blocking for match in matches)
    await session.commit()


async def run_job(
    session: AsyncSession,
    job: GenerationJob,
    *,
    llm: JsonLlm,
    embedder: Embeddings | None = None,
    settings: Settings | None = None,
    now: Clock,
    chunk_chars: int = 8000,
) -> dict[str, int]:
    """Chạy một job đã claim; trả về tiến độ cuối cùng.

    Mỗi chunk commit riêng cùng `result`/`heartbeat_at`. Không có item nào được
    tạo ở đây: admin phải commit candidate qua API duyệt.
    """
    try:
        params = JobParams.model_validate(job.params)
    except ValueError as exc:
        raise GenerationError(f"Tham số job không hợp lệ: {exc}") from exc

    source = await session.get(Source, job.source_id)
    topic = await session.get(Topic, job.topic_id)
    if source is None or topic is None:
        raise GenerationError("Nguồn hoặc chủ đề của job không còn tồn tại")
    if not source.text.strip():
        raise GenerationError("Nguồn không có văn bản để sinh nội dung")

    chunks = chunk_text(source.text, chunk_chars)
    plan = plan_chunks(params.counts(), len(chunks))
    generated = 0
    duplicate_in_job = 0
    for chunk, counts in zip(chunks, plan, strict=True):
        if not counts:
            continue
        produced = await generate_chunk(
            llm,
            kind=params.kind,
            topic_name=topic.name,
            chunk=chunk,
            counts=counts,
        )
        for entry in produced:
            if await _insert_candidate(
                session,
                job_id=job.id,
                kind=params.kind,
                level=entry["level"],
                content=entry["content"],
            ):
                generated += 1
            else:
                duplicate_in_job += 1
        job.result = {
            "generated": generated,
            "duplicate_in_job": duplicate_in_job,
            "chunks_failed": 0,
        }
        job.heartbeat_at = now()
        await session.commit()

    if settings is not None:
        await annotate_candidates(session, job, embedder=embedder, settings=settings)
    job.result = {
        "generated": generated,
        "duplicate_in_job": duplicate_in_job,
        "chunks_failed": 0,
    }
    await session.commit()
    return dict(job.result)
