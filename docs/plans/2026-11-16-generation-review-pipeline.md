# Pipeline sinh nội dung có duyệt — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bỏ tiến trình `worker`, chạy generation trong `api`, ghi kết quả AI vào bảng chờ duyệt, và chống trùng bằng hash + embedding + trigram.

**Architecture:** `generation_jobs` vẫn là hàng đợi bền. Một asyncio task trong `lifespan` của `api` giữ advisory lock, claim job, gọi LLM theo chunk và ghi `generation_candidates` thay vì `items`. Admin poll job, sửa/xoá candidate rồi commit một lần; commit mới tạo `items`. Embedding lưu bằng `pgvector`, fallback `pg_trgm`.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2 async, Alembic, Postgres 17 + pgvector 0.8 + pg_trgm, `openai` SDK, pytest.

**Spec:** `docs/specs/2026-11-16-platform-upgrade-design.md` (mục 4, 5, 6, 7.1, 7.2).

## Global Constraints

- Không thêm tiến trình chạy nền mới ngoài task asyncio trong `api`.
- Không ghi `items` trong lúc generation; chỉ commit mới ghi.
- Mọi endpoint admin mới nằm dưới `/api/admin/*` và phụ thuộc `require_admin`.
- Embedding model mặc định rỗng = tắt; mọi lỗi embeddings là best-effort, không làm job fail.
- Vector cố định 1536 chiều trong DDL.
- `QUIZZ_GENERATION_ENABLED` mặc định `true`; fixture test đặt `false` trừ test runner.
- Commit message theo Conventional Commits, ví dụ `feat(generation): ...`.

## Review Focus

- Gateway trả embedding sai số chiều hoặc lỗi mạng: job vẫn `succeeded`, candidate có `similarity_source="trigram"`, API trả 200.
- API restart giữa job: job bị reclaim, candidate đã ghi giữ nguyên, không nhân đôi khi chạy lại.
- Hai instance `api` cùng chạy: chỉ instance giữ advisory lock xử lý job; instance kia không claim.
- Admin sửa candidate thành nội dung đã tồn tại rồi commit: candidate bị bỏ và trả trong `skipped`, không 500, không tạo item.
- Commit hai lần cùng payload: lần hai không tạo thêm item và không đổi candidate đã `saved`.
- Xoá candidate rồi commit: candidate `discarded` không quay lại.

---

### Task 1: Dependency, cấu hình, schema và migration

**Files:**
- Modify: `backend/pyproject.toml`
- Modify: `backend/app/config.py`
- Modify: `backend/app/models/item.py`
- Create: `backend/app/models/candidate.py`
- Modify: `backend/app/models/__init__.py`
- Create: `backend/alembic/versions/0008_candidates_and_embeddings.py`
- Modify: `Makefile`
- Test: `backend/tests/test_migrations.py`, `backend/tests/test_candidate_model.py`

**Interfaces:**
- Produces: `Settings.embedding_model: str`, `embedding_dim: int = 1536`, `embedding_timeout_seconds: float = 30`, `dup_block: float = 0.97`, `dup_warn: float = 0.92`, `dup_trgm: float = 0.85`, `generation_enabled: bool = True`, `runner_lock_key: int = 763001`.
- Produces: `Item.content_key: str`, `Item.embedding: list[float] | None`.
- Produces: `GenerationCandidate` ORM với các cột ở spec §6.

- [ ] **Step 1: Thêm dependency**

```bash
cd backend
uv add 'pgvector==0.5.1'
```

- [ ] **Step 2: Viết test schema thất bại**

`backend/tests/test_candidate_model.py`:

```python
import pytest
from sqlalchemy.exc import IntegrityError

from app.models import GenerationCandidate, GenerationJob, Item, Source, Topic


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
```

Thêm vào `backend/tests/test_migrations.py`:

```python
def test_vector_and_trigram_extensions_are_installed():
    import psycopg

    from tests.conftest import _libpq_url

    with psycopg.connect(_libpq_url()) as conn:
        names = {row[0] for row in conn.execute("select extname from pg_extension")}
    assert {"vector", "pg_trgm"} <= names


def test_items_have_content_key_and_embedding_columns():
    import psycopg

    from tests.conftest import _libpq_url

    with psycopg.connect(_libpq_url()) as conn:
        columns = {
            row[0]
            for row in conn.execute(
                "select column_name from information_schema.columns "
                "where table_name = 'items'"
            )
        }
    assert {"content_key", "embedding"} <= columns
```

- [ ] **Step 3: Chạy test để thấy fail**

Run: `cd backend && uv run pytest tests/test_candidate_model.py tests/test_migrations.py -q`
Expected: FAIL `ImportError: cannot import name 'GenerationCandidate'`.

- [ ] **Step 4: Thêm cấu hình**

Trong `backend/app/config.py`, sau `max_job_items`:

```python
    # Dedupe. Empty embedding model disables semantic matching and falls back
    # to trigram only. The dimension is fixed by the migration; see
    # docs/architecture/ai-pipeline.md before changing it.
    embedding_model: str = ""
    embedding_dim: int = Field(default=1536, ge=1)
    embedding_timeout_seconds: float = Field(default=30.0, gt=0)
    dup_block: float = Field(default=0.97, ge=0, le=1)
    dup_warn: float = Field(default=0.92, ge=0, le=1)
    dup_trgm: float = Field(default=0.85, ge=0, le=1)
    generation_enabled: bool = True
    runner_lock_key: int = 763001
```

- [ ] **Step 5: Sửa model `Item`**

`backend/app/models/item.py`: thêm import `Text` và `Vector`, thêm cột:

```python
from pgvector.sqlalchemy import Vector

    content_key: Mapped[str] = mapped_column(
        Text, default="", server_default="", nullable=False
    )
    embedding: Mapped[list[float] | None] = mapped_column(Vector(1536))
```

- [ ] **Step 6: Tạo model candidate**

`backend/app/models/candidate.py`:

```python
from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class GenerationCandidate(Base):
    __tablename__ = "generation_candidates"
    __table_args__ = (
        CheckConstraint("level in ('easy', 'medium', 'hard', 'expert')", name="level"),
        CheckConstraint("kind in ('flashcard', 'vocab', 'question')", name="kind"),
        CheckConstraint(
            "status in ('pending', 'saved', 'discarded')", name="status"
        ),
        UniqueConstraint("job_id", "content_hash"),
        Index("ix_generation_candidates_job_status", "job_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    job_id: Mapped[int] = mapped_column(
        ForeignKey("generation_jobs.id", ondelete="CASCADE")
    )
    level: Mapped[str] = mapped_column(String(16))
    kind: Mapped[str] = mapped_column(String(16))
    content: Mapped[dict[str, Any]] = mapped_column(JSONB)
    content_key: Mapped[str] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(String(64))
    embedding: Mapped[list[float] | None] = mapped_column(Vector(1536))
    similar: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, server_default="[]"
    )
    similarity: Mapped[float | None]
    similarity_source: Mapped[str | None] = mapped_column(String(16))
    blocking: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    status: Mapped[str] = mapped_column(
        String(16), default="pending", server_default="pending"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
```

Thêm `GenerationCandidate` vào `backend/app/models/__init__.py` (import + `__all__`).

- [ ] **Step 7: Viết migration**

`backend/alembic/versions/0008_candidates_and_embeddings.py`:

```python
"""generation candidates, content_key and embeddings

Revision ID: 0008
Revises: 0007
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects import postgresql

from app.content import content_key, parse_content

revision: str = "0008"
down_revision: Union[str, Sequence[str], None] = "0007"
branch_labels = None
depends_on = None


def _assert_extensions() -> None:
    bind = op.get_bind()
    missing = [
        row[0]
        for row in bind.execute(
            sa.text(
                "select extname from pg_extension where extname in ('vector','pg_trgm')"
            )
        )
    ]
    if set(missing) != {"vector", "pg_trgm"}:
        raise RuntimeError(
            "Thiếu extension vector/pg_trgm. Chạy `make db-extensions` "
            "(xem docs/huong-dan-chay-local.md) rồi thử lại."
        )


def upgrade() -> None:
    _assert_extensions()
    op.add_column(
        "items",
        sa.Column("content_key", sa.Text(), nullable=False, server_default=""),
    )
    op.add_column("items", sa.Column("embedding", Vector(1536), nullable=True))

    bind = op.get_bind()
    rows = bind.execute(sa.text("select id, kind, content from items")).mappings().all()
    for row in rows:
        parsed = parse_content(row["kind"], row["content"])
        bind.execute(
            sa.text("update items set content_key = :key where id = :id"),
            {"key": content_key(row["kind"], parsed), "id": row["id"]},
        )

    op.create_index(
        "ix_items_content_key_trgm",
        "items",
        ["content_key"],
        postgresql_using="gin",
        postgresql_ops={"content_key": "gin_trgm_ops"},
    )
    op.create_index(
        "ix_items_embedding_hnsw",
        "items",
        ["embedding"],
        postgresql_using="hnsw",
        postgresql_ops={"embedding": "vector_cosine_ops"},
    )

    op.add_column(
        "generation_jobs",
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "generation_jobs",
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.create_table(
        "generation_candidates",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column(
            "job_id",
            sa.BigInteger(),
            sa.ForeignKey("generation_jobs.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("level", sa.String(16), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("content", postgresql.JSONB(), nullable=False),
        sa.Column("content_key", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("embedding", Vector(1536), nullable=True),
        sa.Column(
            "similar",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("similarity", sa.Float(), nullable=True),
        sa.Column("similarity_source", sa.String(16), nullable=True),
        sa.Column(
            "blocking", sa.Boolean(), nullable=False, server_default=sa.text("false")
        ),
        sa.Column(
            "status", sa.String(16), nullable=False, server_default="pending"
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint("level in ('easy','medium','hard','expert')", name="level"),
        sa.CheckConstraint("kind in ('flashcard','vocab','question')", name="kind"),
        sa.CheckConstraint(
            "status in ('pending','saved','discarded')", name="status"
        ),
        sa.UniqueConstraint("job_id", "content_hash"),
    )
    op.create_index(
        "ix_generation_candidates_job_status",
        "generation_candidates",
        ["job_id", "status"],
    )


def downgrade() -> None:
    op.drop_index("ix_generation_candidates_job_status", "generation_candidates")
    op.drop_table("generation_candidates")
    op.drop_column("generation_jobs", "reviewed_at")
    op.drop_column("generation_jobs", "finished_at")
    op.drop_index("ix_items_embedding_hnsw", "items")
    op.drop_index("ix_items_content_key_trgm", "items")
    op.drop_column("items", "embedding")
    op.drop_column("items", "content_key")
```

- [ ] **Step 8: Thêm target Makefile**

```make
db-extensions:
	@for db in $(DB_NAME) $(TEST_DB_NAME); do \
	  docker exec -i $(SHARED_PG_CONTAINER) psql -U postgres -v ON_ERROR_STOP=1 -d $$db -c \
	    "create schema if not exists extensions; \
	     create extension if not exists vector schema extensions; \
	     create extension if not exists pg_trgm schema extensions; \
	     grant usage on schema extensions to $(DB_USER), $(TEST_DB_USER); \
	     alter role $(DB_USER) set search_path = \"\$$user\", public, extensions; \
	     alter role $(TEST_DB_USER) set search_path = \"\$$user\", public, extensions;"; \
	done
```

Cập nhật `.PHONY` và help.

- [ ] **Step 9: Chạy migration và test**

```bash
make db-extensions
make migrate
cd backend && uv run pytest tests/test_candidate_model.py tests/test_migrations.py -q
```

Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add backend/pyproject.toml backend/uv.lock backend/app/config.py \
  backend/app/models backend/alembic/versions/0008_candidates_and_embeddings.py \
  backend/tests/test_candidate_model.py backend/tests/test_migrations.py Makefile
git commit -m "feat(generation): add candidate table, content keys and embeddings"
```

---

### Task 2: Embedding client

**Files:**
- Create: `backend/app/embeddings.py`
- Create: `backend/tests/fake_embeddings.py`
- Test: `backend/tests/test_embeddings.py`

**Interfaces:**
- Produces: `EmbeddingError(RuntimeError)`.
- Produces: `Embeddings` Protocol với `async def embed(self, texts: list[str]) -> list[list[float]]`.
- Produces: `OpenAiEmbeddings(settings)` :class, raises `EmbeddingError` khi model rỗng, lỗi SDK, hoặc vector sai chiều.
- Produces: `FakeEmbeddings` trong tests.

- [ ] **Step 1: Viết test thất bại**

`backend/tests/fake_embeddings.py`:

```python
import hashlib
import math

from app.embeddings import EmbeddingError


class FakeEmbeddings:
    """Deterministic vectors: same text gives the same vector in every test."""

    def __init__(self, dim: int = 1536, fail: bool = False) -> None:
        self.dim = dim
        self.fail = fail
        self.calls: list[list[str]] = []

    async def embed(self, texts: list[str]) -> list[list[float]]:
        self.calls.append(list(texts))
        if self.fail:
            raise EmbeddingError("embedding gateway down")
        vectors = []
        for text in texts:
            digest = hashlib.sha256(text.encode()).digest()
            raw = [digest[i % len(digest)] - 128 for i in range(self.dim)]
            norm = math.sqrt(sum(v * v for v in raw)) or 1.0
            vectors.append([v / norm for v in raw])
        return vectors
```

`backend/tests/test_embeddings.py`:

```python
import pytest

from app.config import Settings
from app.embeddings import EmbeddingError, OpenAiEmbeddings
from tests.fake_embeddings import FakeEmbeddings


async def test_fake_embeddings_are_deterministic_and_sized():
    fake = FakeEmbeddings(dim=8)
    a = await fake.embed(["xin chào"])
    b = await fake.embed(["xin chào"])
    assert a == b and len(a[0]) == 8


async def test_missing_model_raises(settings):
    client = OpenAiEmbeddings(settings)
    with pytest.raises(EmbeddingError):
        await client.embed(["x"])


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
    s = Settings(
        database_url="postgresql+psycopg://u:p@127.0.0.1/db",
        embedding_model="test",
        embedding_dim=4,
    )
    client = OpenAiEmbeddings(s, client=_OpenAiStub())
    with pytest.raises(EmbeddingError):
        await client.embed(["x"])
```

- [ ] **Step 2: Chạy test để thấy fail**

Run: `cd backend && uv run pytest tests/test_embeddings.py -q`
Expected: FAIL `ModuleNotFoundError: app.embeddings`.

- [ ] **Step 3: Viết implementation**

`backend/app/embeddings.py`:

```python
"""Client embeddings tương thích OpenAI, batch và kiểm tra số chiều."""

import logging
from collections.abc import Awaitable, Callable
from typing import Protocol

from openai import AsyncOpenAI

from app.config import Settings

log = logging.getLogger(__name__)


class EmbeddingError(RuntimeError):
    """Gateway lỗi, model rỗng, hoặc vector sai chiều."""


class Embeddings(Protocol):
    async def embed(self, texts: list[str]) -> list[list[float]]: ...


class OpenAiEmbeddings:
    def __init__(self, settings: Settings, *, client: object | None = None) -> None:
        self._model = settings.embedding_model
        self._dim = settings.embedding_dim
        self._client = client or AsyncOpenAI(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key or "missing-key",
            timeout=settings.embedding_timeout_seconds,
            max_retries=0,
        )

    async def embed(self, texts: list[str]) -> list[list[float]]:
        if not self._model:
            raise EmbeddingError("QUIZZ_EMBEDDING_MODEL chưa đặt")
        if not texts:
            return []
        try:
            response = await self._client.embeddings.create(
                model=self._model, input=texts
            )
        except Exception as exc:  # noqa: BLE001 - SDK ném nhiều lớp lỗi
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
```

- [ ] **Step 4: Chạy test**

Run: `cd backend && uv run pytest tests/test_embeddings.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/embeddings.py backend/tests/fake_embeddings.py backend/tests/test_embeddings.py
git commit -m "feat(generation): add embeddings client with dimension checks"
```

---

### Task 3: Dedupe service

**Files:**
- Create: `backend/app/dedupe.py`
- Test: `backend/tests/test_dedupe.py`

**Interfaces:**
- Produces: `Match` frozen dataclass với các trường ở spec §5.3.
- Produces: `async def find_matches(db, *, kind, topic_id, key, content_hash_value, embedding, exclude_item_id=None, settings) -> list[Match]`.
- Produces: `def is_blocking(match: Match) -> bool` (property `blocking` đã tính sẵn).

- [ ] **Step 1: Viết test thất bại**

`backend/tests/test_dedupe.py`:

```python
from app.content import content_hash, parse_content
from app.dedupe import find_matches
from tests.fake_embeddings import FakeEmbeddings


async def _item(app, make_topic, *, front: str, embedding=None, status="published"):
    from app.models import Item

    topic = await make_topic("Tài chính")
    async with app.state.sessionmaker() as session:
        item = Item(
            topic_id=topic.id,
            level="easy",
            kind="flashcard",
            content={"front": front, "back": "b"},
            status=status,
            content_hash=content_hash("flashcard", parse_content("flashcard", {"front": front, "back": "b"})),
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
```

- [ ] **Step 2: Chạy test để thấy fail**

Run: `cd backend && uv run pytest tests/test_dedupe.py -q`
Expected: FAIL `ModuleNotFoundError: app.dedupe`.

- [ ] **Step 3: Viết implementation**

`backend/app/dedupe.py`:

```python
"""So khớp trùng: hash chính xác, cosine embedding, fallback trigram."""

from dataclasses import asdict, dataclass
from typing import Any, Literal

from sqlalchemy import Float, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.content import Content, parse_content
from app.models import Item, Topic

Source = Literal["exact", "embedding", "trigram"]


@dataclass(frozen=True)
class Match:
    item_id: int
    topic_id: int
    topic_name: str
    level: str
    kind: str
    title: str
    status: str
    similarity: float
    source: Source
    same_topic: bool
    blocking: bool

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _title(kind: str, content: dict[str, Any]) -> str:
    if kind == "question":
        return str(content.get("prompt", ""))
    if kind == "vocab":
        return f"{content.get('word', '')} ({content.get('part_of_speech', '')})"
    return str(content.get("front", ""))


def _row_to_match(row: Any, *, topic_id: int, settings: Settings, source: Source) -> Match:
    similarity = float(row.similarity)
    same = row.topic_id == topic_id
    blocking = source == "exact" and same
    if source == "embedding" and same and similarity >= settings.dup_block:
        blocking = True
    return Match(
        item_id=row.id,
        topic_id=row.topic_id,
        topic_name=row.topic_name,
        level=row.level,
        kind=row.kind,
        title=_title(row.kind, row.content),
        status=row.status,
        similarity=round(similarity, 4),
        source=source,
        same_topic=same,
        blocking=blocking,
    )


async def find_matches(
    db: AsyncSession,
    *,
    kind: str,
    topic_id: int,
    key: str,
    content_hash_value: str,
    embedding: list[float] | None,
    exclude_item_id: int | None = None,
    settings: Settings,
) -> list[Match]:
    columns = (
        Item.id,
        Item.topic_id,
        Topic.name.label("topic_name"),
        Item.level,
        Item.kind,
        Item.content,
        Item.status,
    )
    base = select(*columns).join(Topic, Topic.id == Item.topic_id).where(
        Item.kind == kind
    )
    if exclude_item_id is not None:
        base = base.where(Item.id != exclude_item_id)

    matches: dict[int, Match] = {}

    exact = await db.execute(
        base.add_columns(Item.content_hash.label("content_hash"))
        .where(Item.content_hash == content_hash_value)
        .limit(3)
    )
    for row in exact:
        match = Match(
            item_id=row.id,
            topic_id=row.topic_id,
            topic_name=row.topic_name,
            level=row.level,
            kind=row.kind,
            title=_title(row.kind, row.content),
            status=row.status,
            similarity=1.0,
            source="exact",
            same_topic=row.topic_id == topic_id,
            blocking=row.topic_id == topic_id,
        )
        matches[row.id] = match

    if embedding is not None:
        distance = Item.embedding.cosine_distance(embedding).label("distance")
        rows = await db.execute(
            base.add_columns(
                (1 - Item.embedding.cosine_distance(embedding)).label("similarity")
            )
            .where(Item.embedding.is_not(None))
            .order_by(Item.embedding.cosine_distance(embedding))
            .limit(3)
        )
        for row in rows:
            if row.similarity < settings.dup_warn:
                continue
            current = _row_to_match(
                row, topic_id=topic_id, settings=settings, source="embedding"
            )
            if current.item_id not in matches:
                matches[current.item_id] = current
    elif not matches:
        rows = await db.execute(
            base.add_columns(func.similarity(Item.content_key, key).label("similarity"))
            .where(Item.content_key.op("%")(key))
            .where(func.similarity(Item.content_key, key) >= settings.dup_trgm)
            .order_by(func.similarity(Item.content_key, key).desc())
            .limit(3)
        )
        for row in rows:
            current = _row_to_match(
                row, topic_id=topic_id, settings=settings, source="trigram"
            )
            matches[current.item_id] = current

    return sorted(
        matches.values(),
        key=lambda m: (m.blocking, m.similarity),
        reverse=True,
    )
```

- [ ] **Step 4: Chạy test**

Run: `cd backend && uv run pytest tests/test_dedupe.py -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/app/dedupe.py backend/tests/test_dedupe.py
git commit -m "feat(dedupe): match exact, embedding and trigram duplicates"
```

---

### Task 4: Generation ghi candidate thay vì item

**Files:**
- Modify: `backend/app/generation.py`
- Modify: `backend/app/jobs.py`
- Test: `backend/tests/test_generation.py`

**Interfaces:**
- Consumes: `find_matches`, `Embeddings`, `Settings` từ Task 1–3.
- Produces: `run_job(session, job, *, llm, embedder, settings, now, chunk_chars=8000) -> dict[str, int]` trả `{"generated", "duplicate_in_job", "chunks_failed"}`.
- Produces: `annotate_candidates(session, job, *, embedder, settings) -> None`.

- [ ] **Step 1: Sửa test hiện có**

Trong `backend/tests/test_generation.py`, thay assert item bằng candidate:

```python
from app.models import GenerationCandidate, Item


async def test_generation_writes_candidates_not_items(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    )
    llm = FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))])
    async with app.state.sessionmaker() as session:
        stored = await session.get(GenerationJob, job.id)
        result = await run_job(
            session,
            stored,
            llm=llm,
            embedder=None,
            settings=app.state.settings,
            now=utcnow,
        )
    assert result["generated"] == 1
    async with app.state.sessionmaker() as session:
        candidates = list((await session.execute(select(GenerationCandidate))).scalars())
        items = list((await session.execute(select(Item))).scalars())
    assert len(candidates) == 1
    assert items == []
    assert candidates[0].status == "pending"
```

Thêm test chạy lại:

```python
async def test_rerunning_the_same_job_does_not_duplicate_candidates(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    )
    for _ in range(2):
        async with app.state.sessionmaker() as session:
            stored = await session.get(GenerationJob, job.id)
            await run_job(
                session,
                stored,
                llm=FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))]),
                embedder=None,
                settings=app.state.settings,
                now=utcnow,
            )
    async with app.state.sessionmaker() as session:
        count = (await session.execute(select(func.count(GenerationCandidate.id)))).scalar_one()
    assert count == 1
```

- [ ] **Step 2: Chạy test để thấy fail**

Run: `cd backend && uv run pytest tests/test_generation.py -q`
Expected: FAIL vì `run_job` chưa nhận `embedder/settings` và vẫn tạo item.

- [ ] **Step 3: Thay `_insert_draft` bằng `_insert_candidate`**

```python
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app.content import content_key, content_hash, parse_content
from app.embeddings import EmbeddingError, Embeddings
from app.models import GenerationCandidate


async def _insert_candidate(
    session: AsyncSession,
    *,
    job_id: int,
    kind: str,
    level: str,
    content: dict[str, object],
) -> bool:
    parsed = parse_content(kind, content)
    statement = (
        pg_insert(GenerationCandidate)
        .values(
            job_id=job_id,
            level=level,
            kind=kind,
            content=parsed.model_dump(),
            content_key=content_key(kind, parsed),
            content_hash=content_hash(kind, parsed),
        )
        .on_conflict_do_nothing(index_elements=["job_id", "content_hash"])
        .returning(GenerationCandidate.id)
    )
    return (await session.execute(statement)).scalar_one_or_none() is not None
```

- [ ] **Step 4: Đổi `run_job`**

```python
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
    params = JobParams.model_validate(job.params)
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
            llm, kind=params.kind, topic_name=topic.name, chunk=chunk, counts=counts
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
        job.result = {"generated": generated, "duplicate_in_job": duplicate_in_job}
        job.heartbeat_at = now()
        await session.commit()

    if settings is not None:
        await annotate_candidates(
            session, job, embedder=embedder, settings=settings
        )
    job.result = {
        "generated": generated,
        "duplicate_in_job": duplicate_in_job,
        "chunks_failed": 0,
    }
    await session.commit()
    return dict(job.result)
```

- [ ] **Step 5: Viết `annotate_candidates`**

```python
async def annotate_candidates(
    session: AsyncSession,
    job: GenerationJob,
    *,
    embedder: Embeddings | None,
    settings: Settings,
) -> None:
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
    if embedder is not None and candidates:
        try:
            vectors = await embedder.embed([c.content_key for c in candidates])
            for candidate, vector in zip(candidates, vectors, strict=True):
                candidate.embedding = vector
        except EmbeddingError as exc:
            log.warning("Bỏ qua so khớp ngữ nghĩa: %s", exc)

    for candidate in candidates:
        matches = await find_matches(
            session,
            kind=candidate.kind,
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
```

- [ ] **Step 6: Chạy test generation**

Run: `cd backend && uv run pytest tests/test_generation.py -q`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add backend/app/generation.py backend/tests/test_generation.py
git commit -m "feat(generation): write reviewed candidates instead of draft items"
```

---

### Task 5: Runner trong `api`, xoá worker

**Files:**
- Create: `backend/app/generation_runner.py`
- Delete: `backend/app/worker.py`, `backend/tests/test_worker.py`
- Modify: `backend/app/main.py`
- Modify: `backend/app/models/generation.py`
- Modify: `backend/app/admin/jobs.py`
- Modify: `backend/tests/conftest.py`
- Test: `backend/tests/test_generation_runner.py`

**Interfaces:**
- Produces: `GenerationRunner(engine, sessionmaker, settings, llm, embedder)` với `async start() -> bool`, `async stop() -> None`, `async run_once() -> bool`.
- Consumes: `claim_next`, `heartbeat`, `reclaim_stale`, `finish`, `run_job`.

- [ ] **Step 1: Viết test runner**

`backend/tests/test_generation_runner.py`:

```python
import asyncio

from sqlalchemy import select

from app.clock import utcnow
from app.generation_runner import GenerationRunner
from app.models import GenerationCandidate, GenerationJob, Item
from tests.fake_llm import FakeLlm, batch, flashcard


async def _job(app, make_topic, make_source, make_job, **kwargs):
    topic = await make_topic("Tài chính")
    source = await make_source()
    return await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
        **kwargs,
    )


async def test_runner_completes_a_job_without_creating_items(
    app, settings, make_topic, make_source, make_job
):
    job = await _job(app, make_topic, make_source, make_job)
    runner = GenerationRunner(
        engine=app.state.engine,
        sessionmaker=app.state.sessionmaker,
        settings=settings,
        llm=FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))]),
        embedder=None,
    )
    assert await runner.start() is True
    try:
        assert await runner.run_once() is True
    finally:
        await runner.stop()

    async with app.state.sessionmaker() as session:
        stored = await session.get(GenerationJob, job.id)
        candidates = list((await session.execute(select(GenerationCandidate))).scalars())
        items = list((await session.execute(select(Item))).scalars())
    assert stored.status == "succeeded"
    assert stored.finished_at is not None
    assert len(candidates) == 1
    assert items == []


async def test_second_runner_cannot_take_the_lock(app, settings):
    first = GenerationRunner(
        engine=app.state.engine,
        sessionmaker=app.state.sessionmaker,
        settings=settings,
        llm=FakeLlm([]),
        embedder=None,
    )
    second = GenerationRunner(
        engine=app.state.engine,
        sessionmaker=app.state.sessionmaker,
        settings=settings,
        llm=FakeLlm([]),
        embedder=None,
    )
    assert await first.start() is True
    try:
        assert await second.start() is False
    finally:
        await first.stop()


async def test_stop_cancels_the_loop(app, settings):
    runner = GenerationRunner(
        engine=app.state.engine,
        sessionmaker=app.state.sessionmaker,
        settings=settings,
        llm=FakeLlm([]),
        embedder=None,
    )
    await runner.start()
    await runner.stop()
    assert runner.running is False
```

- [ ] **Step 2: Chạy test để thấy fail**

Run: `cd backend && uv run pytest tests/test_generation_runner.py -q`
Expected: FAIL `ModuleNotFoundError: app.generation_runner`.

- [ ] **Step 3: Viết runner**

`backend/app/generation_runner.py`:

```python
"""Runner sinh nội dung chạy trong process api, bầu chọn bằng advisory lock."""

import asyncio
import contextlib
import logging

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.clock import utcnow
from app.config import Settings
from app.embeddings import Embeddings
from app.generation import GenerationError, run_job
from app.jobs import claim_next, finish, heartbeat, reclaim_stale
from app.llm import JsonLlm
from app.models import GenerationJob

log = logging.getLogger(__name__)


class GenerationRunner:
    def __init__(
        self,
        *,
        engine: AsyncEngine,
        sessionmaker: async_sessionmaker[AsyncSession],
        settings: Settings,
        llm: JsonLlm,
        embedder: Embeddings | None,
    ) -> None:
        self._engine = engine
        self._sessionmaker = sessionmaker
        self._settings = settings
        self._llm = llm
        self._embedder = embedder
        self._task: asyncio.Task[None] | None = None
        self._stop = asyncio.Event()
        self._lock_connection = None

    @property
    def running(self) -> bool:
        return self._task is not None and not self._task.done()

    async def start(self) -> bool:
        connection = await self._engine.connect()
        locked = await connection.scalar(
            select(func.pg_try_advisory_lock(self._settings.runner_lock_key))
        )
        if not locked:
            await connection.close()
            return False
        self._lock_connection = connection
        self._task = asyncio.create_task(self._loop(), name="generation-runner")
        return True

    async def stop(self) -> None:
        self._stop.set()
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None
        if self._lock_connection is not None:
            with contextlib.suppress(Exception):
                await self._lock_connection.execute(
                    text("select pg_advisory_unlock(:key)"),
                    {"key": self._settings.runner_lock_key},
                )
            await self._lock_connection.close()
            self._lock_connection = None

    async def _loop(self) -> None:
        while not self._stop.is_set():
            did_work = await self.run_once()
            if not did_work:
                with contextlib.suppress(asyncio.TimeoutError):
                    await asyncio.wait_for(
                        self._stop.wait(),
                        timeout=self._settings.worker_poll_seconds,
                    )

    async def run_once(self) -> bool:
        async with self._sessionmaker() as session:
            await reclaim_stale(
                session,
                now=utcnow,
                stale_seconds=self._settings.worker_stale_seconds,
                max_attempts=self._settings.worker_max_attempts,
            )
            job = await claim_next(session, now=utcnow)
        if job is None:
            return False
        job_id = job.id
        beat = asyncio.create_task(self._heartbeat(job_id))
        try:
            async with self._sessionmaker() as session:
                stored = await session.get(GenerationJob, job_id)
                assert stored is not None
                result = await run_job(
                    session,
                    stored,
                    llm=self._llm,
                    embedder=self._embedder,
                    settings=self._settings,
                    now=utcnow,
                )
            async with self._sessionmaker() as session:
                await finish(session, job_id, status="succeeded", result=result)
        except GenerationError as exc:
            async with self._sessionmaker() as session:
                await finish(session, job_id, status="failed", error=str(exc))
        except Exception as exc:  # noqa: BLE001 - không để runner chết
            log.exception("Job %s thất bại", job_id)
            async with self._sessionmaker() as session:
                await finish(session, job_id, status="failed", error=str(exc))
        finally:
            beat.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await beat
        return True

    async def _heartbeat(self, job_id: int) -> None:
        while True:
            await asyncio.sleep(self._settings.worker_heartbeat_seconds)
            async with self._sessionmaker() as session:
                if not await heartbeat(session, job_id, now=utcnow):
                    return
```

- [ ] **Step 4: Cập nhật `finish` để ghi `finished_at`**

Trong `backend/app/jobs.py`:

```python
    job.status = status
    if status in ("succeeded", "failed"):
        job.finished_at = now()
```

Nhưng `finish` hiện không nhận `now`; thêm tham số `now: Clock = utcnow` hoặc dùng `utcnow` trực tiếp. Đổi signature thành `finish(..., now: Clock = utcnow)` và truyền `now=utcnow` trong runner.

- [ ] **Step 5: Nối vào `lifespan`**

`backend/app/main.py`:

```python
from app.embeddings import OpenAiEmbeddings
from app.generation_runner import GenerationRunner
from app.llm import OpenAiJsonLlm

def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    engine = make_engine(settings.database_url)
    sessionmaker = make_sessionmaker(engine)
    embedder = (
        OpenAiEmbeddings(settings) if settings.embedding_model else None
    )
    runner = GenerationRunner(
        engine=engine,
        sessionmaker=sessionmaker,
        settings=settings,
        llm=OpenAiJsonLlm(settings),
        embedder=embedder,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if settings.generation_enabled:
            if not await runner.start():
                log.info("Instance này không giữ advisory lock generation")
        yield
        await runner.stop()
        await engine.dispose()
```

Gán `app.state.sessionmaker = sessionmaker` như cũ.

- [ ] **Step 6: Tắt runner trong test mặc định**

`backend/tests/conftest.py`:

```python
@pytest.fixture
def settings() -> Settings:
    return Settings(
        database_url=TEST_DB_URL,
        app_origin=ORIGIN,
        environment="prod",
        generation_enabled=False,
    )
```

- [ ] **Step 7: Mở rộng `JobOut`**

Thêm `finished_at: datetime | None`, `reviewed_at: datetime | None`, `candidate_count: int`. Với `candidate_count`, tính bằng subquery hoặc để 0 khi list; dùng:

```python
class JobOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source_id: int
    topic_id: int
    params: dict[str, Any]
    status: str
    attempts: int
    result: dict[str, Any] | None
    error: str | None
    heartbeat_at: datetime | None
    created_at: datetime
    finished_at: datetime | None
    reviewed_at: datetime | None
    candidate_count: int = 0
```

Trong hai endpoint list/get, query thêm `func.count(GenerationCandidate.id)` group by job; hoặc đơn giản trả `candidate_count` bằng subquery scalar. Viết helper `_job_out(db, job)`.

- [ ] **Step 8: Xoá worker**

```bash
git rm backend/app/worker.py backend/tests/test_worker.py
```

Sửa `Makefile`: xoá target `worker` và dòng help; thêm `QUIZZ_LLM_*` export cho `api` (giữ mặc định `http://127.0.0.1:9/v1` khi dev).

Sửa `deploy/docker-compose.yml`: xoá service `worker`; chuyển `QUIZZ_LLM_BASE_URL/API_KEY/MODEL`, `QUIZZ_EMBEDDING_*` vào `environment` của `api`.

- [ ] **Step 9: Chạy test**

```bash
cd backend && uv run pytest tests/test_generation_runner.py tests/test_job_queue.py -q
```
Expected: PASS.

- [ ] **Step 10: Commit**

```bash
git add -A backend Makefile deploy/docker-compose.yml
git commit -m "feat(generation): run jobs inside api and remove the worker process"
```

---

### Task 6: API candidate và commit

**Files:**
- Create: `backend/app/admin/candidates.py`
- Modify: `backend/app/main.py`
- Modify: `backend/app/admin/jobs.py`
- Test: `backend/tests/test_candidates_api.py`

**Interfaces:**
- Produces endpoints ở spec §7.1.
- Consumes: `find_matches`, `content_key`, `content_hash`, `parse_content`, `GenerationCandidate`.

- [ ] **Step 1: Viết test API**

`backend/tests/test_candidates_api.py`:

Thêm fixture dùng chung vào `backend/tests/conftest.py` (các test khác cũng dùng):

```python
@pytest_asyncio.fixture
async def admin_client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    await _make_user_for_login(app, "root", "correct-horse", role="admin")
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url=ORIGIN,
        headers={"origin": ORIGIN},
    ) as c:
        response = await login(c, "root", "correct-horse")
        assert response.status_code == 200
        yield c


@pytest_asyncio.fixture
async def user_client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    await _make_user_for_login(app, "reader", "correct-horse", role="user")
    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url=ORIGIN,
        headers={"origin": ORIGIN},
    ) as c:
        response = await login(c, "reader", "correct-horse")
        assert response.status_code == 200
        yield c
```

`_make_user_for_login` dùng cùng thân với fixture `make_user`; tách hàm và để fixture gọi lại:

```python
async def _make_user_for_login(app, username, password, *, role):
    async with app.state.sessionmaker() as session:
        await create_user(session, username=username, password=password, role=role)
        await session.commit()
```

```python
async def _seed_job(app, make_topic, make_source, make_job):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id,
        topic_id=topic.id,
        params={"kind": "question", "levels": [{"level": "easy", "count": 1}]},
    )
    async with app.state.sessionmaker() as session:
        job = await session.get(GenerationJob, job.id)
        job.status = "succeeded"
        session.add(
            GenerationCandidate(
                job_id=job.id,
                level="easy",
                kind="question",
                content={
                    "type": "mcq",
                    "prompt": "2 + 2 bằng mấy?",
                    "options": ["3", "4", "5"],
                    "answer": "4",
                    "explanation": "Số học cơ bản.",
                },
                content_key="2 + 2 bằng mấy?",
                content_hash="hash-1",
            )
        )
        await session.commit()
    return job


async def test_list_and_edit_candidate(client, app, admin_client, make_topic, make_source, make_job):
    job = await _seed_job(app, make_topic, make_source, make_job)
    response = await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")
    assert response.status_code == 200
    candidate = response.json()[0]
    response = await admin_client.patch(
        f"/api/admin/jobs/{job.id}/candidates/{candidate['id']}",
        json={"content": {**candidate["content"], "answer": "5", "options": ["3", "5"]}},
    )
    assert response.status_code == 422  # answer not in options


async def test_commit_creates_draft_items_and_is_idempotent(
    client, app, admin_client, make_topic, make_source, make_job
):
    job = await _seed_job(app, make_topic, make_source, make_job)
    candidates = (
        await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")
    ).json()
    payload = {
        "publish": False,
        "items": [{"candidate_id": candidates[0]["id"], "include": True}],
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
```

Dùng fixture `admin_client` (thêm vào conftest: `make_user(role="admin")` + login). Nếu chưa có, tạo trong test bằng `make_user` + `login`.

- [ ] **Step 2: Chạy test để thấy fail**

Run: `cd backend && uv run pytest tests/test_candidates_api.py -q`
Expected: 404 vì endpoint chưa có.

- [ ] **Step 3: Viết router**

`backend/app/admin/candidates.py`: khai báo `SimilarOut`, `CandidateOut`, `CandidatePatch`, `CommitIn`, `CommitOut`; router prefix `/api/admin/jobs`, dependencies `require_admin`.

Logic commit (rút gọn, viết đủ trong file):

```python
@router.post("/{job_id}/commit", response_model=CommitOut)
async def commit(
    job_id: int,
    body: CommitIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> CommitOut:
    settings: Settings = request.app.state.settings
    job = await _get_job(db, job_id)
    if job.status != "succeeded":
        raise HTTPException(409, "Job chưa sinh xong")
    candidates = {
        c.id: c
        for c in (
            await db.execute(
                select(GenerationCandidate).where(
                    GenerationCandidate.job_id == job_id
                )
            )
        ).scalars()
    }
    saved = 0
    skipped: list[dict] = []
    created: list[Item] = []
    embedder = request.app.state.embedder
    for entry in body.items:
        candidate = candidates.get(entry.candidate_id)
        if candidate is None:
            skipped.append({"candidate_id": entry.candidate_id, "reason": "missing"})
            continue
        if not entry.include:
            candidate.status = "discarded"
            continue
        if candidate.status == "saved":
            continue
        try:
            parsed = parse_content(candidate.kind, entry.content or candidate.content)
        except ValidationError as exc:
            raise HTTPException(422, detail={"message": "Invalid content"}) from exc
        level = entry.level or candidate.level
        key = content_key(candidate.kind, parsed)
        digest = content_hash(candidate.kind, parsed)
        vector = candidate.embedding
        if entry.content is not None and embedder is not None:
            try:
                vector = (await embedder.embed([key]))[0]
            except EmbeddingError:
                vector = None
        matches = await find_matches(
            db,
            kind=candidate.kind,
            topic_id=job.topic_id,
            key=key,
            content_hash_value=digest,
            embedding=vector,
            settings=settings,
        )
        blocking = [m for m in matches if m.blocking]
        if blocking:
            candidate.status = "discarded"
            skipped.append(
                {
                    "candidate_id": candidate.id,
                    "reason": "duplicate",
                    "item_id": blocking[0].item_id,
                }
            )
            continue
        warnings = [m for m in matches if not m.blocking]
        if warnings and not entry.force:
            raise HTTPException(
                422,
                detail={
                    "message": "similar items found",
                    "candidate_id": candidate.id,
                    "matches": [m.as_dict() for m in warnings],
                },
            )
        statement = (
            pg_insert(Item)
            .values(
                topic_id=job.topic_id,
                level=level,
                kind=candidate.kind,
                content=parsed.model_dump(),
                status="published" if body.publish else "draft",
                source_id=job.source_id,
                content_hash=digest,
                content_key=key,
                embedding=vector,
            )
            .on_conflict_do_nothing(index_elements=["topic_id", "content_hash"])
            .returning(Item)
        )
        item = (await db.execute(statement)).scalar_one_or_none()
        if item is None:
            candidate.status = "discarded"
            skipped.append(
                {"candidate_id": candidate.id, "reason": "duplicate", "item_id": None}
            )
            continue
        candidate.status = "saved"
        created.append(item)
        saved += 1
    job.reviewed_at = job.reviewed_at or utcnow()
    await db.commit()
    for item in created:
        await db.refresh(item)
    return CommitOut(saved=saved, skipped=skipped, items=[ItemOut.model_validate(i) for i in created])
```

`request.app.state.embedder` phải được gán trong `create_app`.

- [ ] **Step 4: Đăng ký router**

Trong `backend/app/main.py`: `app.include_router(admin_candidates_router)` sau `admin_jobs_router`.

- [ ] **Step 5: Chạy test**

Run: `cd backend && uv run pytest tests/test_candidates_api.py -q`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/admin/candidates.py backend/app/main.py backend/tests/test_candidates_api.py
git commit -m "feat(admin): review, edit and commit generation candidates"
```

---

### Task 7: Check-duplicate, force và CLI backfill

**Files:**
- Modify: `backend/app/admin/items.py`
- Modify: `backend/app/cli.py`
- Test: `backend/tests/test_items.py`, `backend/tests/test_cli.py`

**Interfaces:**
- Produces: `POST /api/admin/items/check-duplicate`.
- Produces: `ItemIn.force`, `ItemPatch.force`.
- Produces: CLI `backfill-embeddings`.

- [ ] **Step 1: Viết test**

Trong `backend/tests/test_items.py`:

```python
async def test_check_duplicate_returns_warning_for_similar_content(
    admin_client, app, make_topic
):
    topic = await make_topic("Tài chính")
    # tạo item gốc qua API
    await admin_client.post(
        "/api/admin/items",
        json={
            "topic_id": topic.id,
            "level": "easy",
            "kind": "flashcard",
            "content": {"front": "lãi kép", "back": "b"},
        },
    )
    response = await admin_client.post(
        "/api/admin/items/check-duplicate",
        json={
            "topic_id": topic.id,
            "level": "easy",
            "kind": "flashcard",
            "content": {"front": "lãi kép", "back": "khác"},
        },
    )
    assert response.status_code == 200
    assert response.json()["blocking"] is True


async def test_create_item_rejects_exact_duplicate_with_409(admin_client, make_topic):
    topic = await make_topic("Toán")
    payload = {
        "topic_id": topic.id,
        "level": "easy",
        "kind": "flashcard",
        "content": {"front": "đạo hàm", "back": "tốc độ thay đổi"},
    }
    first = await admin_client.post("/api/admin/items", json=payload)
    assert first.status_code == 201
    second = await admin_client.post("/api/admin/items", json=payload)
    assert second.status_code == 409
```

- [ ] **Step 2: Thêm endpoint và `force`**

Trong `backend/app/admin/items.py`:

```python
class ItemIn(BaseModel):
    topic_id: int
    level: Level
    kind: Kind
    content: dict[str, Any]
    force: bool = False


class DuplicateIn(BaseModel):
    topic_id: int
    kind: Kind
    level: Level
    content: dict[str, Any]
    exclude_item_id: int | None = None


@router.post("/check-duplicate")
async def check_duplicate(
    body: DuplicateIn, db: AsyncSession = Depends(get_db)
) -> dict[str, Any]:
    parsed = _validated(body.kind, body.content)
    key = content_key(body.kind, parsed)
    digest = content_hash(body.kind, parsed)
    settings: Settings = request.app.state.settings
    embedding = None
    if request.app.state.embedder is not None:
        try:
            embedding = (await request.app.state.embedder.embed([key]))[0]
        except EmbeddingError:
            embedding = None
    matches = await find_matches(
        db,
        kind=body.kind,
        topic_id=body.topic_id,
        key=key,
        content_hash_value=digest,
        embedding=embedding,
        exclude_item_id=body.exclude_item_id,
        settings=settings,
    )
    return {
        "matches": [m.as_dict() for m in matches],
        "blocking": any(m.blocking for m in matches),
    }
```

Chú ý thứ tự route: `/check-duplicate` phải khai báo **trước** `/{item_id}` để FastAPI không bắt nhầm.

Trong `add_item`/`patch_item`: sau khi tính `matches`, nếu có warning và `not body.force` → 422; nếu có blocking → 409. Exact duplicate đã có unique constraint; giữ 409 hiện tại.

- [ ] **Step 3: Tính embedding khi tạo/sửa item**

Thêm helper trong `app/admin/items.py`:

```python
async def _embedding_or_none(request: Request, key: str) -> list[float] | None:
    embedder = getattr(request.app.state, "embedder", None)
    if embedder is None:
        return None
    try:
        return (await embedder.embed([key]))[0]
    except EmbeddingError:
        return None
```

Gán `item.embedding = await _embedding_or_none(...)` và `item.content_key = key`.

- [ ] **Step 4: CLI backfill**

`backend/app/cli.py` thêm subcommand:

```python
backfill = sub.add_parser("backfill-embeddings")
backfill.add_argument("--limit", type=int, default=500)
```

Hàm:

```python
async def backfill_embeddings(settings: Settings, limit: int) -> None:
    from sqlalchemy import select
    from app.embeddings import OpenAiEmbeddings
    from app.models import Item

    embedder = OpenAiEmbeddings(settings)
    engine = make_engine(settings.database_url)
    try:
        async with make_sessionmaker(engine)() as session:
            items = list(
                (
                    await session.execute(
                        select(Item)
                        .where(Item.embedding.is_(None))
                        .limit(limit)
                    )
                ).scalars()
            )
            for start in range(0, len(items), 64):
                batch = items[start : start + 64]
                vectors = await embedder.embed([i.content_key for i in batch])
                for item, vector in zip(batch, vectors, strict=True):
                    item.embedding = vector
            await session.commit()
    finally:
        await engine.dispose()
```

- [ ] **Step 5: Chạy test**

Run: `cd backend && uv run pytest tests/test_items.py tests/test_cli.py -q`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add backend/app/admin/items.py backend/app/cli.py backend/tests/test_items.py backend/tests/test_cli.py
git commit -m "feat(admin): duplicate checks and embedding backfill"
```

---

### Task 8: Hợp đồng, tài liệu, dọn dẹp

**Files:**
- Modify: `docs/architecture/openapi.json`
- Modify: `web/scripts/check-contract.mjs`
- Modify: `docs/architecture/ai-pipeline.md`, `docs/architecture/deploy.md`
- Modify: `docs/huong-dan-su-dung.md`, `docs/huong-dan-chay-local.md`
- Modify: `Makefile`

- [ ] **Step 1: Cập nhật contract check**

Thêm vào `REQUIRED`:

```js
  "/api/admin/jobs/{job_id}/candidates": ["get"],
  "/api/admin/jobs/{job_id}/candidates/{candidate_id}": ["patch", "delete"],
  "/api/admin/jobs/{job_id}/commit": ["post"],
  "/api/admin/items/check-duplicate": ["post"],
```

- [ ] **Step 2: Xuất OpenAPI và kiểm**

```bash
make openapi
pnpm --dir web run gen:api
pnpm --dir web run check:contract
```
Expected: `check-contract: ok`.

- [ ] **Step 3: Viết lại tài liệu pipeline**

`docs/architecture/ai-pipeline.md`: thay mục luồng/worker bằng runner in-process, candidate, commit, dedupe, extension, biến môi trường. Xoá mọi câu nói "worker".

`docs/huong-dan-su-dung.md`: bỏ `make worker`, còn 2 terminal; mô tả luồng Nguồn → Job → modal duyệt → lưu; mô tả cảnh báo trùng.

`docs/huong-dan-chay-local.md` và `docs/architecture/deploy.md`: thêm `make db-extensions`, bỏ service worker, thêm env LLM/embeddings cho `api`.

- [ ] **Step 4: Grep sạch "worker"**

```bash
rg -n "worker" backend deploy Makefile docs --glob '!docs/plans/**' --glob '!docs/specs/**'
```
Expected: chỉ còn trong tài liệu lịch sử/plan cũ. Sửa những chỗ còn nói worker đang chạy.

- [ ] **Step 5: Chạy toàn bộ check backend**

```bash
make test-backend
make check-backend
```
Expected: PASS, ruff + mypy sạch.

- [ ] **Step 6: Commit**

```bash
git add docs backend Makefile web/scripts/check-contract.mjs
git commit -m "docs(generation): document in-process runner, candidates and dedupe"
```

---

## Self-review notes

- Spec §4.4 commit semantics → Task 6.
- Spec §5.1–5.4 dedupe → Task 3, Task 6, Task 7.
- Spec §5.5 extension → Task 1.
- Spec §6 schema/migration → Task 1.
- Spec §7.1–7.2 API → Task 6, Task 7.
- Spec §10 rollout → Task 8.
- Chưa cover: `GET /api/admin/overview` (thuộc plan admin console) và UI duyệt (plan admin console).
