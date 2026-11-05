# Pipeline nội dung AI và container `worker`: kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin dán văn bản, tải PDF hoặc nhập URL để tạo nguồn; đặt job sinh nội dung theo chủ đề và level; container `worker` chạy nền gọi gateway LLM, validate và ghi item `draft`, có chống SSRF và chống trùng.

**Architecture:** `api` trích văn bản ngay trong request rồi lưu vào `sources`; admin tạo `generation_jobs` và theo dõi bằng polling. `worker` (cùng image với `api`, lệnh khác) poll bảng mỗi 2 giây, claim bằng `SELECT ... FOR UPDATE SKIP LOCKED`, chia văn bản thành chunk ~8.000 ký tự, gọi LLM tuần tự, validate từng item bằng pydantic của plan 2 rồi chèn `draft` với `ON CONFLICT DO NOTHING` theo `(topic_id, content_hash)`. Chống SSRF bằng cách phân giải DNS, từ chối mọi địa chỉ không công khai, rồi kết nối đúng IP đã kiểm tra kèm Host/SNI gốc.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2 async, PostgreSQL 17.11 (JSONB), Alembic, `openai` 3.42.1, `pypdf` 6.21.4, `trafilatura` 2.3.1, `python-multipart` 0.0.33, `httpx` 0.28.1, pytest, ruff, mypy, Docker Compose.

**Spec:** `docs/specs/2026-11-02-quizzes-and-flashcards-design.md` (mục 9 là chính; thêm mục 4 về container `worker`, mục 6 về bảng `sources`/`generation_jobs`/`items.source_id`, mục 12 về phụ thuộc, mục 13 về kiểm thử).

**Trạng thái:** Chưa thực thi. Là plan 3 trong bảng ở `docs/plans/2026-11-02-foundation-backend.md`; viết sau plan 2, dùng đúng hợp đồng API và `Item` của plan 2.

## Phạm vi

Plan này chạm `backend/` và `deploy/`. Nó dùng các interface có thật từ plan 1 và plan 2:

- `app.config.Settings` (thêm các trường `llm_*`, `max_*`, `url_*`, `worker_*`), `app.db.make_engine`, `make_sessionmaker`, `get_db`.
- `app.auth.deps.require_admin` cho mọi route `/api/admin/*`.
- `app.content.parse_content(kind, raw) -> Content`, `content_hash(kind, content) -> str`, `Kind`, `Level`.
- `app.clock.utcnow`, `app.text.fold`.
- Model `Item` của plan 2 (`id, topic_id, level, kind, content, status, content_hash, created_at, updated_at`), `Topic`, `User`; `Base` có naming convention cố định.
- Fixture `tests/conftest.py`: `app`, `client`, `make_user`, `login`, `make_topic`, `make_item`, `settings`, `clean_db`.
- Hook `openapi-contract` trong `.pre-commit-config.yaml`.

Bàn giao:

- `items.source_id` được thêm ở plan này bằng migration `0007`, đúng như phần bàn giao cuối plan 2.
- Plan 4 dùng đúng hợp đồng API ở mục "Hợp đồng API": `POST /api/admin/sources/text|url|pdf`, `GET /api/admin/sources`, `POST /api/admin/jobs`, `GET /api/admin/jobs`, `GET /api/admin/jobs/{job_id}`.
- `JobOut.result` chỉ có hai khóa `created` và `skipped`; là `null` khi job chưa xong.

## Global Constraints

- Phiên bản gói pin chính xác trong `backend/pyproject.toml`. Đã kiểm tra trên PyPI ngày 2026-11-03 bằng `curl -s https://pypi.org/pypi/<pkg>/json`: `openai` 3.42.1, `pypdf` 6.21.4, `trafilatura` 2.3.1, `python-multipart` 0.0.33, `httpx` 0.28.1.
- `httpx` chuyển từ nhóm dev sang dependencies chạy thật vì việc tải URL cần nó lúc chạy; nhóm dev không còn `httpx`.
- Mọi route `/api/admin/*` yêu cầu role `admin`; `require_origin` đã gắn ở `create_app`, không nhắc lại trong từng router.
- Body là JSON, trừ `POST /api/admin/sources/pdf` nhận multipart với field tên `file`.
- Giới hạn mặc định, đọc từ env: PDF ≤ 20 MB, văn bản nguồn ≤ 200.000 ký tự, ≤ 50 item mỗi job, chunk ~8.000 ký tự, URL ≤ 5 MB, timeout URL 15 giây, tối đa 3 redirect.
- Chống SSRF: chỉ `http`/`https`; từ chối URL có userinfo; phân giải DNS và từ chối nếu **bất kỳ** địa chỉ nào là loopback/private/link-local/reserved/multicast, kể cả IPv4-mapped IPv6; kết nối tới đúng IP đã kiểm tra kèm `Host` và SNI của host gốc; kiểm tra lại sau mỗi redirect.
- Mọi item do AI sinh ra là `draft`, có `source_id`. Không có đường nào tự publish.
- Trùng nội dung xử lý ở tầng DB bằng `ON CONFLICT DO NOTHING` theo unique `(topic_id, content_hash)`; item `archived` vẫn tính là trùng.
- Job `running` có `heartbeat_at` cũ hơn 5 phút bị đưa về `queued` và `attempts + 1`; đủ 3 lần thì `failed`. Claim dùng `FOR UPDATE SKIP LOCKED`.
- Test chạy trên Postgres thật, không SQLite. Mỗi task chạy `ruff check`, `ruff format --check`, `mypy`, `pytest` trước khi commit.
- Test DB: `postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test` (biến `QUIZZ_TEST_DATABASE_URL`).
- Thay đổi hành vi, schema hay deploy thì cập nhật `docs/` trong cùng commit.
- Không đưa key gateway ra frontend và không ghi vào DB.

## Review Focus

Năm điều spec ngầm đòi hỏi nhưng dễ bỏ sót, xếp theo mức dễ gây lỗi. Mỗi dòng đã có test ở task chủ.

1. Văn bản dán hoặc PDF chứa byte NUL, ký tự điều khiển, `\r\n` không được làm Postgres trả 500 hay làm hỏng văn bản đã lưu. Test `test_nul_bytes_and_control_noise_are_removed` ở Task 2.
2. URL trỏ vào mạng nội bộ: `127.0.0.1`, `169.254.169.254`, `::1`, IPv4-mapped IPv6, tên miền trả **cả** IP công khai lẫn IP nội bộ, và redirect sang host nội bộ đều phải bị từ chối trước khi mở kết nối. Test ở Task 2 (`test_private_and_loopback_addresses_are_blocked`, `test_one_private_answer_blocks_the_whole_url`, `test_redirect_to_a_private_address_is_blocked`).
3. LLM trả JSON sai schema: phải retry đúng một lần kèm lỗi cụ thể, vẫn sai thì job `failed` với lý do và **không** tạo item rác. Test `test_invalid_output_is_retried_once_with_the_validation_error`, `test_two_invalid_answers_fail_the_chunk` (Task 3) và `test_llm_failure_marks_the_job_failed` (Task 8).
4. Job bị worker chết giữa đường rồi chạy lại: không được tạo item trùng, kể cả khi bản cũ đã `archived`. Test `test_existing_and_archived_content_is_skipped`, `test_rerunning_the_same_job_creates_no_duplicates` (Task 6).
5. Hai worker claim cùng lúc: đúng một worker nhận job, không worker nào bị chặn. Test `test_two_workers_claim_a_single_job_exactly_once` (Task 7).

## Cấu trúc file

| File | Trách nhiệm |
|---|---|
| `backend/pyproject.toml` | Thêm `openai`, `pypdf`, `trafilatura`, `python-multipart`; chuyển `httpx` sang runtime |
| `backend/app/config.py` | Thêm `llm_*`, `max_*`, `url_*`, `worker_*` |
| `backend/app/models/source.py` | `Source` |
| `backend/app/models/generation.py` | `GenerationJob` |
| `backend/app/models/item.py` | Thêm `source_id` (nullable, FK `sources.id`, RESTRICT) |
| `backend/alembic/versions/0007_sources_and_generation_jobs.py` | Bảng mới và cột `items.source_id` |
| `backend/app/extract.py` | `clean_text`, `finalize_text`, `extract_pdf`, `ensure_public_url`, `fetch_html`, `html_to_text`, `extract_url` |
| `backend/app/chunking.py` | `chunk_text`, `distribute`, `plan_chunks` |
| `backend/app/llm.py` | `OpenAiJsonLlm`, `build_messages`, `validate_response`, `generate_chunk`, `LlmError` |
| `backend/app/generation.py` | `JobParams`, `LevelCount`, `run_job`, `GenerationError` |
| `backend/app/jobs.py` | `claim_next`, `heartbeat`, `reclaim_stale`, `finish` |
| `backend/app/worker.py` | `heartbeat_loop`, `process_job`, `iteration`, `run_forever`, `serve`, `main` |
| `backend/app/admin/sources.py` | `/api/admin/sources` |
| `backend/app/admin/jobs.py` | `/api/admin/jobs` |
| `backend/app/main.py` | Đăng ký hai router mới |
| `backend/tests/pdf_factory.py` | `make_pdf_bytes` |
| `backend/tests/fake_llm.py` | `FakeLlm`, `batch`, `flashcard` |
| `backend/tests/conftest.py` | Thêm fixture `make_source`, `make_job` |
| `deploy/docker-compose.yml` | Service `worker`, `FORWARDED_ALLOW_IPS` bắt buộc |
| `deploy/.env.example` | Biến LLM và `FORWARDED_ALLOW_IPS` |
| `docs/architecture/ai-pipeline.md` | Prompt, schema, giới hạn, cách chống SSRF |
| `docs/architecture/deploy.md` | Container thứ ba, biến môi trường, cách kiểm `FORWARDED_ALLOW_IPS` |

## Hợp đồng API

Tất cả đều yêu cầu role `admin`.

| Method | Path | Body / query | Trả về |
|---|---|---|---|
| POST | `/api/admin/sources/text` | `{text}` | 201 `SourceOut` |
| POST | `/api/admin/sources/url` | `{url}` | 201 `SourceOut` |
| POST | `/api/admin/sources/pdf` | multipart, field `file` | 201 `SourceOut` |
| GET | `/api/admin/sources` | `limit?` (1..200, mặc định 50), `offset?` | `[SourceListOut]` |
| POST | `/api/admin/jobs` | `{source_id, topic_id, params: {kind, levels: [{level, count}]}}` | 201 `JobOut` |
| GET | `/api/admin/jobs` | `status?`, `limit?`, `offset?` | `[JobOut]` |
| GET | `/api/admin/jobs/{job_id}` | — | `JobOut`, 404 nếu không có |

`SourceOut` = `{id, kind, chars, url, preview}`; `preview` là 500 ký tự đầu.
`SourceListOut` = `{id, kind, chars, url, created_at}`; không kèm `text`.
`JobOut` = `{id, source_id, topic_id, params, status, attempts, result, error, heartbeat_at, created_at}`; `result` = `{created, skipped}` hoặc `null`. `result` là tiến độ tích lũy: `null` cho tới khi chunk đầu tiên xong, sau đó được cập nhật sau mỗi chunk (job vẫn có thể đang `running`).

Mã lỗi: 422 khi văn bản rỗng, PDF không có text layer, URL bị chặn/không tải được, tham số job sai, tổng item vượt `max_job_items`; 413 khi vượt giới hạn byte hoặc ký tự; 404 khi `source_id`/`topic_id`/`job_id` không tồn tại; 403 khi không phải admin.

---

### Task 1: Phụ thuộc, cấu hình, model `sources`/`generation_jobs` và migration `0007`

**Files:**
- Modify: `backend/pyproject.toml`
- Modify: `backend/app/config.py`
- Create: `backend/app/models/source.py`, `backend/app/models/generation.py`
- Modify: `backend/app/models/item.py` (thêm `source_id`), `backend/app/models/__init__.py`
- Create: `backend/alembic/versions/0007_sources_and_generation_jobs.py`
- Modify: `backend/tests/conftest.py` (fixture `make_source`, `make_job`)
- Test: `backend/tests/test_pipeline_models.py`

**Interfaces:**
- Consumes: `app.models.Base` (naming convention), `app.models.item.Item` của plan 2, `app.models.user.User`, `app.models.topic.Topic`; fixture `app`, `make_topic`, `make_item` trong `tests/conftest.py`; helper `app.users.create_user` (conftest đã import sẵn — không phải fixture).
- Produces:
  - `app.config.Settings` với `llm_base_url`, `llm_api_key`, `llm_model`, `llm_chunk_chars`, `llm_timeout_seconds`, `max_source_chars`, `max_pdf_bytes`, `max_url_bytes`, `url_timeout_seconds`, `url_max_redirects`, `max_job_items`, `worker_poll_seconds`, `worker_heartbeat_seconds`, `worker_stale_seconds`, `worker_max_attempts`.
  - `app.models.Source` (`id, kind, text, url, created_by, created_at`), `app.models.GenerationJob` (`id, source_id, topic_id, params, status, attempts, result, error, heartbeat_at, created_by, created_at`); `Item.source_id`.
  - Fixture test `make_source(*, text=..., kind=..., url=..., user_id=...) -> Source` và `make_job(*, source_id, topic_id, params=..., status=...) -> GenerationJob`, dùng lại ở Task 6, 7, 8.

- [ ] **Bước 1: Kiểm tra phiên bản gói trên PyPI**

```bash
for p in openai pypdf trafilatura python-multipart httpx; do
  printf "%-18s " "$p"
  curl -s "https://pypi.org/pypi/$p/json" \
    | python3 -c "import json,sys; print(json.load(sys.stdin)['info']['version'])"
done
```

Kỳ vọng (ngày 2026-11-03):

```
openai             3.42.1
pypdf              6.21.4
trafilatura        2.3.1
python-multipart   0.0.33
httpx              0.28.1
```

- [ ] **Bước 2: Viết test cho model, ràng buộc và khoá ngoại**

Tạo `backend/tests/test_pipeline_models.py`:

```python
import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Source


async def test_a_source_cannot_be_deleted_while_an_item_references_it(
    app, make_topic, make_item, make_source
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    item = await make_item(topic.id, content={"front": "a", "back": "b"})

    async with app.state.sessionmaker() as session:
        item_row = await session.get(type(item), item.id)
        item_row.source_id = source.id
        await session.commit()

        with pytest.raises(IntegrityError):
            await session.delete(await session.get(Source, source.id))
            await session.commit()
        await session.rollback()

    async with app.state.sessionmaker() as session:
        assert await session.get(Source, source.id) is not None


async def test_a_new_source_has_no_url_unless_it_came_from_one(app, make_source):
    text_source = await make_source()
    url_source = await make_source(kind="url", url="https://example.com/a")

    assert text_source.url is None
    assert url_source.url == "https://example.com/a"
    assert text_source.kind == "text"


async def test_a_job_starts_queued_with_no_attempts(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()

    job = await make_job(source_id=source.id, topic_id=topic.id)

    assert job.status == "queued"
    assert job.attempts == 0
    assert job.result is None
    assert job.heartbeat_at is None


async def test_an_unknown_job_status_is_rejected_by_the_database(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id)

    async with app.state.sessionmaker() as session:
        row = await session.get(type(job), job.id)
        row.status = "exploded"
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()
```

- [ ] **Bước 3: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_pipeline_models.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL vì chưa có `Source`/`GenerationJob` và chưa có fixture `make_source`: `ImportError: cannot import name 'Source' from 'app.models'`.

- [ ] **Bước 4: Thêm phụ thuộc vào `backend/pyproject.toml`**

Thay hai khối `dependencies` và `[dependency-groups]` bằng:

```toml
dependencies = [
    "fastapi==0.162.0",
    "uvicorn[standard]==0.54.0",
    "sqlalchemy[asyncio]==2.1.6",
    "alembic==1.20.1",
    "psycopg[binary]==3.3.6",
    "pydantic==2.14.2",
    "pydantic-settings==2.16.2",
    "pwdlib[argon2]==0.3.1",
    "openai==3.42.1",
    "pypdf==6.21.4",
    "trafilatura==2.3.1",
    "python-multipart==0.0.33",
    "httpx==0.28.1",
]

[dependency-groups]
dev = [
    "mypy==2.4.1",
    "pre-commit==4.7.0",
    "pytest==9.2.0",
    "pytest-asyncio==1.4.1.post1",
    "ruff==0.17.3",
]
```

Rồi cập nhật lockfile và cài:

```bash
cd backend && uv lock && uv sync
```

Kỳ vọng: `uv lock` in ra các gói mới (`openai`, `pypdf`, `trafilatura`, `lxml`, `python-multipart`, `tld`, ...), không có xung đột. `uv.lock` đổi và được commit cùng task này; `Dockerfile` dùng `uv sync --frozen` nên lockfile phải khớp `pyproject.toml`.

- [ ] **Bước 5: Thêm cấu hình vào `backend/app/config.py`**

Thêm các trường sau vào `Settings` (ngay sau `login_window_minutes`, giữ nguyên phần còn lại):

```python
    # Content pipeline. The gateway is OpenAI-compatible; base_url lets a
    # deployment point at any compatible endpoint.
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: str = ""
    llm_model: str = "gpt-4o-mini"
    llm_chunk_chars: int = Field(default=8000, ge=500)
    llm_timeout_seconds: float = Field(default=120.0, gt=0)
    max_source_chars: int = Field(default=200_000, ge=1000)
    max_pdf_bytes: int = Field(default=20 * 1024 * 1024, ge=1024)
    max_url_bytes: int = Field(default=5 * 1024 * 1024, ge=1024)
    url_timeout_seconds: float = Field(default=15.0, gt=0)
    url_max_redirects: int = Field(default=3, ge=0, le=10)
    max_job_items: int = Field(default=50, ge=1, le=500)
    worker_poll_seconds: float = Field(default=2.0, gt=0)
    worker_heartbeat_seconds: float = Field(default=30.0, gt=0)
    worker_stale_seconds: float = Field(default=300.0, gt=0)
    worker_max_attempts: int = Field(default=3, ge=1)
```

và thêm validator ngay trước validator `app_origin` hiện có:

```python
    @field_validator("llm_base_url")
    @classmethod
    def _strip_llm_slash(cls, value: str) -> str:
        # The openai SDK appends "/chat/completions" itself.
        return value.rstrip("/")
```

- [ ] **Bước 6: Viết model `Source`**

Tạo `backend/app/models/source.py`:

```python
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Source(Base):
    """Văn bản nguồn đã trích xuất: admin dán, PDF hoặc URL.

    `text` là văn bản đã bóc; tệp PDF gốc không được lưu lại. Không có endpoint
    xoá nguồn trong bản này, và FK từ `items`/`generation_jobs` dùng RESTRICT
    nên một nguồn đang được tham chiếu không thể bị xoá.
    """

    __tablename__ = "sources"
    __table_args__ = (CheckConstraint("kind in ('text', 'pdf', 'url')", name="kind"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(8))
    text: Mapped[str] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(2048))
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
```

- [ ] **Bước 7: Viết model `GenerationJob`**

Tạo `backend/app/models/generation.py`:

```python
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class GenerationJob(Base):
    """Một lượt sinh nội dung do admin đặt, worker xử lý bất đồng bộ."""

    __tablename__ = "generation_jobs"
    __table_args__ = (
        CheckConstraint(
            "status in ('queued', 'running', 'succeeded', 'failed')", name="status"
        ),
        Index("ix_generation_jobs_status_id", "status", "id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    source_id: Mapped[int] = mapped_column(ForeignKey("sources.id"))
    topic_id: Mapped[int] = mapped_column(ForeignKey("topics.id", ondelete="CASCADE"))
    params: Mapped[dict[str, Any]] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(
        String(16), default="queued", server_default="queued"
    )
    attempts: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    result: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(Text)
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
```

Chọn hành vi xoá và ghi rõ lý do:

- `generation_jobs.source_id` và `items.source_id`: RESTRICT (mặc định của Postgres). Không có endpoint xoá nguồn trong bản này; nếu sau này thêm, nguồn đang được item hoặc job tham chiếu sẽ không xoá được, giữ dấu vết xuất xứ.
- `generation_jobs.topic_id`: CASCADE. Plan 2 chỉ cho xoá chủ đề khi không còn item; job của một chủ đề vừa bị xoá là lịch sử vô nghĩa nên xoá theo.
- `sources.created_by`, `generation_jobs.created_by`: RESTRICT. Tài khoản chỉ bị vô hiệu hoá (`is_active`), không bị xoá.

- [ ] **Bước 8: Thêm `source_id` vào `Item` của plan 2**

Trong `backend/app/models/item.py`, thêm vào `__table_args__` sau index `ix_items_topic_status_level`:

```python
        Index("ix_items_source_id", "source_id"),
```

và thêm cột ngay sau `content_hash`:

```python
    # Nguồn sinh ra item (chỉ item do AI tạo mới có). RESTRICT: một nguồn đang
    # được item tham chiếu thì không xoá được, để giữ dấu vết xuất xứ.
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id"))
```

- [ ] **Bước 9: Cập nhật `backend/app/models/__init__.py`**

Thay toàn bộ file bằng nội dung cuối cùng (gồm cả model của plan 2):

```python
from app.models.base import Base
from app.models.exam import AttemptAnswer, Exam, ExamAttempt, ExamItem
from app.models.generation import GenerationJob
from app.models.item import Item
from app.models.review import ReviewLog, ReviewState
from app.models.source import Source
from app.models.topic import Topic
from app.models.user import LoginAttempt, User, UserSession

__all__ = [
    "AttemptAnswer",
    "Base",
    "Exam",
    "ExamAttempt",
    "ExamItem",
    "GenerationJob",
    "Item",
    "LoginAttempt",
    "ReviewLog",
    "ReviewState",
    "Source",
    "Topic",
    "User",
    "UserSession",
]
```

- [ ] **Bước 10: Thêm fixture `make_source` và `make_job` vào `backend/tests/conftest.py`**

Đưa import lên **khối import ở đầu file** (đừng để import ở cuối file, ruff báo `E402`). `uuid4`, `content_hash`, `parse_content`, `slugify`, `Item`, `Topic` đã có từ plan 2, nên chỉ cần sửa dòng import `app.models`:

```python
from app.models import GenerationJob, Item, Source, Topic
```

Rồi thêm hai fixture vào cuối file:

```python
@pytest_asyncio.fixture
async def make_source(app: FastAPI) -> Callable[..., Awaitable[Source]]:
    async def _make(
        *,
        text: str = "Lãi kép là lãi tính trên cả gốc lẫn lãi đã cộng dồn.",
        kind: str = "text",
        url: str | None = None,
        user_id: int | None = None,
    ) -> Source:
        async with app.state.sessionmaker() as session:
            if user_id is None:
                # Nguồn luôn có người tạo; tạo user riêng để test không phụ
                # thuộc vào việc đã đăng nhập hay chưa.
                user = await create_user(
                    session,
                    username=f"author-{uuid4().hex[:8]}",
                    password="author-password",
                    role="admin",
                )
                await session.flush()
                user_id = user.id
            source = Source(kind=kind, text=text, url=url, created_by=user_id)
            session.add(source)
            await session.commit()
            return source

    return _make


@pytest_asyncio.fixture
async def make_job(app: FastAPI) -> Callable[..., Awaitable[GenerationJob]]:
    async def _make(
        *,
        source_id: int,
        topic_id: int,
        params: dict | None = None,
        status: str = "queued",
    ) -> GenerationJob:
        async with app.state.sessionmaker() as session:
            user = await create_user(
                session,
                username=f"job-{uuid4().hex[:8]}",
                password="job-password",
                role="admin",
            )
            await session.flush()
            job = GenerationJob(
                source_id=source_id,
                topic_id=topic_id,
                params=params
                or {"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
                status=status,
                created_by=user.id,
            )
            session.add(job)
            await session.commit()
            return job

    return _make
```

- [ ] **Bước 11: Sinh migration và đặt tên `0007`**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test \
  uv run alembic revision --autogenerate -m "sources and generation jobs"
```

Đổi tên file thành `alembic/versions/0007_sources_and_generation_jobs.py`, sửa `revision = "0007"` và `down_revision = "0006"`. Nội dung phải khớp chính xác file dưới đây (đây là output thật của Alembic khi so với schema của plan 2):

```python
"""sources and generation jobs

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-03 23:12:15.571514

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '0007'
down_revision: Union[str, Sequence[str], None] = '0006'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('sources',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=8), nullable=False),
    sa.Column('text', sa.Text(), nullable=False),
    sa.Column('url', sa.String(length=2048), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("kind in ('text', 'pdf', 'url')", name=op.f('ck_sources_kind')),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], name=op.f('fk_sources_created_by_users')),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_sources'))
    )
    op.create_table('generation_jobs',
    sa.Column('id', sa.Integer(), nullable=False),
    sa.Column('source_id', sa.Integer(), nullable=False),
    sa.Column('topic_id', sa.Integer(), nullable=False),
    sa.Column('params', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('status', sa.String(length=16), server_default='queued', nullable=False),
    sa.Column('attempts', sa.Integer(), server_default='0', nullable=False),
    sa.Column('result', postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('heartbeat_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('created_by', sa.Integer(), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.CheckConstraint("status in ('queued', 'running', 'succeeded', 'failed')", name=op.f('ck_generation_jobs_status')),
    sa.ForeignKeyConstraint(['created_by'], ['users.id'], name=op.f('fk_generation_jobs_created_by_users')),
    sa.ForeignKeyConstraint(['source_id'], ['sources.id'], name=op.f('fk_generation_jobs_source_id_sources')),
    sa.ForeignKeyConstraint(['topic_id'], ['topics.id'], name=op.f('fk_generation_jobs_topic_id_topics'), ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id', name=op.f('pk_generation_jobs'))
    )
    op.create_index('ix_generation_jobs_status_id', 'generation_jobs', ['status', 'id'], unique=False)
    op.add_column('items', sa.Column('source_id', sa.Integer(), nullable=True))
    op.create_index('ix_items_source_id', 'items', ['source_id'], unique=False)
    op.create_foreign_key(op.f('fk_items_source_id_sources'), 'items', 'sources', ['source_id'], ['id'])
    # ### end Alembic commands ###


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(op.f('fk_items_source_id_sources'), 'items', type_='foreignkey')
    op.drop_index('ix_items_source_id', table_name='items')
    op.drop_column('items', 'source_id')
    op.drop_index('ix_generation_jobs_status_id', table_name='generation_jobs')
    op.drop_table('generation_jobs')
    op.drop_table('sources')
    # ### end Alembic commands ###
```

Lý do `items.source_id` để nullable: item do admin tạo tay không có nguồn, và bảng `items` đã có dữ liệu trước migration này.

- [ ] **Bước 12: Chạy migration và test, phải pass**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test \
  uv run alembic upgrade head
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test \
  uv run alembic check
uv run pytest tests/test_pipeline_models.py tests/test_migrations.py \
  -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: `alembic check` in `No new upgrade operations detected.`; 4 test của `test_pipeline_models.py` và test migration của plan 1 pass; không lỗi lint/type. `alembic/env.py` đọc URL từ `QUIZZ_DATABASE_URL` nên phải đặt biến này cho mọi lệnh `alembic` chạy tay.

- [ ] **Bước 13: Commit**

```bash
git add backend/pyproject.toml backend/uv.lock backend/app/config.py \
  backend/app/models/source.py backend/app/models/generation.py \
  backend/app/models/item.py backend/app/models/__init__.py \
  backend/alembic/versions/0007_sources_and_generation_jobs.py \
  backend/tests/conftest.py backend/tests/test_pipeline_models.py
git commit -m "feat(pipeline): sources, generation jobs and items.source_id"
```

---

### Task 2: Trích văn bản từ văn bản dán, PDF và URL, có chặn SSRF

**Files:**
- Create: `backend/app/extract.py`
- Create: `backend/tests/pdf_factory.py`
- Test: `backend/tests/test_extract.py`

**Interfaces:**
- Consumes: `PyPdfError` của `pypdf`, `trafilatura.extract`, `httpx.AsyncClient`.
- Produces:
  - `ExtractionError(ValueError)`, `UnsafeUrlError(ExtractionError)`, `ExtractionTooLarge(ExtractionError)`.
  - `clean_text(raw: str) -> str`, `finalize_text(raw: str, max_chars: int = 200_000) -> str`.
  - `async extract_pdf(data: bytes, max_chars: int = 200_000, timeout: float = 60.0) -> str`.
  - `ensure_public_url(url: str, *, resolver: Resolver | None = None) -> PinnedTarget`; `resolver` mặc định là `_system_resolver`, wrapper quanh `socket.getaddrinfo`, nên test truyền resolver giả mà không cần mạng.
  - `async fetch_html(url, *, max_bytes=..., timeout=..., max_redirects=..., resolver=None, transport=None) -> tuple[bytes, str]`.
  - `html_to_text(data: bytes) -> str`; `async extract_url(url, *, fetch=None, max_bytes=..., timeout=..., max_redirects=...) -> str`.
  - `tests.pdf_factory.make_pdf_bytes(text: str | None) -> bytes`.
  - Hằng số: `MAX_SOURCE_CHARS`, `MAX_PDF_BYTES`, `MAX_URL_BYTES`, `URL_TIMEOUT_SECONDS`, `PDF_TIMEOUT_SECONDS`, `MAX_REDIRECTS`.

- [ ] **Bước 1: Viết test, gồm cả SSRF với resolver giả (không chạm mạng)**

Tạo `backend/tests/pdf_factory.py`:

```python
"""Sinh PDF nhỏ trong bộ nhớ cho test, không cần tệp mẫu."""

import io

from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject


def make_pdf_bytes(text: str | None) -> bytes:
    """PDF một trang. `text=None` tạo trang trắng, tức PDF không có text layer."""
    writer = PdfWriter()
    page = writer.add_blank_page(width=200, height=200)
    if text is not None:
        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
        font_ref = writer._add_object(font)
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font_ref})}
        )
        stream = DecodedStreamObject()
        stream.set_data(f"BT /F1 12 Tf 20 100 Td ({text}) Tj ET".encode())
        page[NameObject("/Contents")] = writer._add_object(stream)
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()
```

Tạo `backend/tests/test_extract.py`:

```python
import asyncio

import httpx
import pytest

from app.extract import (
    ExtractionError,
    ExtractionTooLarge,
    UnsafeUrlError,
    ensure_public_url,
    extract_pdf,
    extract_url,
    fetch_html,
    finalize_text,
)
from tests.pdf_factory import make_pdf_bytes


def fake_resolver(*addresses: str):
    """Resolver giả: trả về đúng danh sách địa chỉ, không chạm mạng."""

    def _resolve(host: str, port: int) -> list[str]:
        return list(addresses)

    return _resolve


async def test_pdf_text_layer_is_extracted():
    data = make_pdf_bytes("Compound interest grows the base")
    assert "Compound interest grows the base" in await extract_pdf(data)


async def test_pdf_without_text_layer_is_a_clear_error():
    with pytest.raises(ExtractionError) as excinfo:
        await extract_pdf(make_pdf_bytes(None))
    assert "lớp văn bản" in str(excinfo.value)
    assert "OCR" in str(excinfo.value)


async def test_pdf_that_is_not_a_pdf_is_rejected():
    with pytest.raises(ExtractionError):
        await extract_pdf(b"definitely not a pdf")


async def test_pdf_over_the_character_limit_is_rejected():
    data = make_pdf_bytes("x" * 100)
    with pytest.raises(ExtractionTooLarge):
        await extract_pdf(data, max_chars=10)


def test_nul_bytes_and_control_noise_are_removed():
    assert finalize_text("a\x00b\r\nc  \n\n") == "ab\nc"


def test_empty_text_is_rejected():
    with pytest.raises(ExtractionError):
        finalize_text("  \n\t ")


def test_text_over_the_character_limit_is_rejected():
    with pytest.raises(ExtractionTooLarge):
        finalize_text("abc", max_chars=2)


@pytest.mark.parametrize(
    "address",
    ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254"],
)
def test_private_and_loopback_addresses_are_blocked(address):
    with pytest.raises(UnsafeUrlError):
        ensure_public_url("http://example.com/", resolver=fake_resolver(address))


@pytest.mark.parametrize("address", ["::1", "fe80::1", "::ffff:127.0.0.1"])
def test_ipv6_local_addresses_are_blocked(address):
    with pytest.raises(UnsafeUrlError):
        ensure_public_url("http://example.com/", resolver=fake_resolver(address))


def test_one_private_answer_blocks_the_whole_url():
    # Một tên miền trả cả IP công khai lẫn IP nội bộ phải bị từ chối.
    with pytest.raises(UnsafeUrlError):
        ensure_public_url(
            "http://example.com/",
            resolver=fake_resolver("93.184.216.34", "10.0.0.7"),
        )


@pytest.mark.parametrize(
    ("url", "reason"),
    [
        ("ftp://example.com/", "http"),
        ("file:///etc/passwd", "http"),
        ("http://user:secret@example.com/", "đăng nhập"),
        ("http:///path", "host"),
    ],
)
def test_non_http_or_credentialed_urls_are_blocked(url, reason):
    with pytest.raises(UnsafeUrlError) as excinfo:
        ensure_public_url(url, resolver=fake_resolver("93.184.216.34"))
    assert reason in str(excinfo.value)


def test_public_url_returns_the_validated_ip_and_host():
    target = ensure_public_url(
        "https://example.com:8443/a?b=1", resolver=fake_resolver("93.184.216.34")
    )
    assert target.ip == "93.184.216.34"
    assert target.host_header == "example.com:8443"
    assert target.url.path == "/a"


async def test_fetch_pins_the_connection_and_keeps_the_original_host():
    seen: dict[str, str] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["host"] = str(request.url.host)
        seen["header"] = request.headers["host"]
        seen["sni"] = request.extensions["sni_hostname"]
        return httpx.Response(
            200, headers={"content-type": "text/html"}, text="<p>hi</p>"
        )

    body, final_url = await fetch_html(
        "https://example.com/page",
        resolver=fake_resolver("93.184.216.34"),
        transport=httpx.MockTransport(handler),
    )
    assert body == b"<p>hi</p>"
    assert final_url == "https://example.com/page"
    assert seen == {
        "host": "93.184.216.34",
        "header": "example.com",
        "sni": "example.com",
    }


async def test_redirect_to_a_private_address_is_blocked():
    def generator(request: httpx.Request) -> httpx.Response:
        host = str(request.url.host)
        if host == "93.184.216.34":
            return httpx.Response(302, headers={"location": "http://internal.test/x"})
        raise AssertionError("phải không bao giờ kết nối tới IP nội bộ")

    def resolver(host: str, port: int) -> list[str]:
        return ["10.0.0.5"] if host == "internal.test" else ["93.184.216.34"]

    with pytest.raises(UnsafeUrlError):
        await fetch_html(
            "https://example.com/",
            resolver=resolver,
            transport=httpx.MockTransport(generator),
        )


async def test_redirect_chain_is_followed_and_limited():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "/again"})

    with pytest.raises(ExtractionError) as excinfo:
        await fetch_html(
            "https://example.com/",
            resolver=fake_resolver("93.184.216.34"),
            transport=httpx.MockTransport(handler),
        )
    assert "chuyển hướng" in str(excinfo.value)


async def test_body_over_the_byte_cap_is_rejected():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            headers={"content-type": "text/html"},
            content=b"x" * 2048,
        )

    with pytest.raises(ExtractionTooLarge):
        await fetch_html(
            "https://example.com/",
            max_bytes=1024,
            resolver=fake_resolver("93.184.216.34"),
            transport=httpx.MockTransport(handler),
        )


async def test_a_slow_response_is_a_clean_extraction_error():
    class SlowTransport(httpx.AsyncBaseTransport):
        async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
            await asyncio.sleep(0.2)
            return httpx.Response(
                200, headers={"content-type": "text/html"}, content=b"<html></html>"
            )

    with pytest.raises(ExtractionError) as excinfo:
        await fetch_html(
            "https://example.com/",
            timeout=0.05,
            resolver=fake_resolver("93.184.216.34"),
            transport=SlowTransport(),
        )
    assert "thời gian" in str(excinfo.value)


async def test_non_html_response_is_rejected():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200, headers={"content-type": "application/pdf"}, content=b"%PDF-"
        )

    with pytest.raises(ExtractionError) as excinfo:
        await fetch_html(
            "https://example.com/",
            resolver=fake_resolver("93.184.216.34"),
            transport=httpx.MockTransport(handler),
        )
    assert "HTML" in str(excinfo.value)


async def test_http_error_status_is_rejected():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(404, headers={"content-type": "text/html"})

    with pytest.raises(ExtractionError) as excinfo:
        await fetch_html(
            "https://example.com/",
            resolver=fake_resolver("93.184.216.34"),
            transport=httpx.MockTransport(handler),
        )
    assert "404" in str(excinfo.value)


async def test_extract_url_uses_the_fetcher_and_returns_article_text():
    html = (
        "<html><body><nav>menu</nav><article>"
        + "<p>Lãi kép là lãi tính trên cả gốc lẫn lãi đã cộng dồn.</p>" * 5
        + "</article><footer>foot</footer></body></html>"
    ).encode()

    async def fake_fetch(url: str) -> tuple[bytes, str]:
        return html, url

    text = await extract_url("https://example.com/a", fetch=fake_fetch)
    assert "Lãi kép" in text
    assert "menu" not in text


async def test_extract_url_rejects_a_page_without_content():
    async def fake_fetch(url: str) -> tuple[bytes, str]:
        return b"<html><body></body></html>", url

    with pytest.raises(ExtractionError):
        await extract_url("https://example.com/a", fetch=fake_fetch)
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_extract.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL với `ModuleNotFoundError: No module named 'app.extract'`.

- [ ] **Bước 3: Viết `backend/app/extract.py`**

```python
"""Trích văn bản từ PDF, HTML và URL, có chặn SSRF."""

import asyncio
import io
import ipaddress
import socket
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass

import httpx
import trafilatura
from pypdf import PdfReader
from pypdf.errors import PyPdfError

MAX_SOURCE_CHARS = 200_000
MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_URL_BYTES = 5 * 1024 * 1024
URL_TIMEOUT_SECONDS = 15.0
PDF_TIMEOUT_SECONDS = 60.0
MAX_REDIRECTS = 3
_USER_AGENT = "quizz-content-bot/1.0"


class ExtractionError(ValueError):
    """Lỗi trích xuất hiển thị được cho admin (HTTP 422)."""


class UnsafeUrlError(ExtractionError):
    """URL trỏ vào địa chỉ không công khai (SSRF)."""


class ExtractionTooLarge(ExtractionError):
    """Nội dung vượt giới hạn ký tự (HTTP 413)."""


def clean_text(raw: str) -> str:
    """Chuẩn hóa text đã trích xuất.

    Postgres từ chối byte NUL trong cột text, nên NUL phải bị bỏ trước khi ghi.
    """
    text = raw.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    lines = [line.rstrip() for line in text.split("\n")]
    return "\n".join(lines).strip()


def finalize_text(raw: str, max_chars: int = MAX_SOURCE_CHARS) -> str:
    """Làm sạch, kiểm tra rỗng và giới hạn ký tự. Dùng chung cho mọi nguồn."""
    text = clean_text(raw)
    if not text:
        raise ExtractionError("Không trích xuất được văn bản nào")
    if len(text) > max_chars:
        raise ExtractionTooLarge(
            f"Văn bản có {len(text)} ký tự, vượt giới hạn {max_chars}"
        )
    return text


def _read_pdf(data: bytes, max_chars: int) -> str:
    """Phần đồng bộ của extract_pdf: chạy trong threadpool, không chặn loop."""
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise ExtractionError("PDF có mật khẩu, không đọc được")
        pages: list[str] = []
        total = 0
        for page in reader.pages:
            text = page.extract_text() or ""
            pages.append(text)
            total += len(text)
            if total > max_chars:
                raise ExtractionTooLarge(f"PDF dài hơn giới hạn {max_chars} ký tự")
        joined = "\n\n".join(pages)
    except (ExtractionError, ExtractionTooLarge):
        raise
    except PyPdfError as exc:
        raise ExtractionError(f"Không đọc được PDF: {exc}") from exc
    except Exception as exc:  # noqa: BLE001 - pypdf ném nhiều loại lỗi khác nhau
        raise ExtractionError("Tệp không phải PDF hợp lệ") from exc
    if not clean_text(joined):
        raise ExtractionError(
            "PDF không có lớp văn bản (có thể là bản scan); hệ thống không hỗ trợ OCR"
        )
    return joined


async def extract_pdf(
    data: bytes,
    max_chars: int = MAX_SOURCE_CHARS,
    timeout: float = PDF_TIMEOUT_SECONDS,
) -> str:
    """Trích text từ PDF; pypdf chạy trong threadpool, có trần thời gian."""
    try:
        async with asyncio.timeout(timeout):
            return await asyncio.to_thread(_read_pdf, data, max_chars)
    except TimeoutError as exc:
        raise ExtractionError("Đọc PDF quá thời gian chờ") from exc


Resolver = Callable[[str, int], Sequence[str]]


def _system_resolver(host: str, port: int) -> list[str]:
    """Phân giải DNS qua getaddrinfo và chỉ trả về địa chỉ."""
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return [str(info[4][0]).split("%", 1)[0] for info in infos]


@dataclass(frozen=True)
class PinnedTarget:
    """URL đã kiểm tra, kèm IP đã xác thực để kết nối và Host gốc."""

    url: httpx.URL
    ip: str
    host_header: str


def _is_public(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    mapped = getattr(ip, "ipv4_mapped", None)
    if mapped is not None:
        ip = mapped
    # is_global loại trừ loopback, private, link-local, reserved và multicast.
    return ip.is_global and not ip.is_multicast


def ensure_public_url(url: str, *, resolver: Resolver | None = None) -> PinnedTarget:
    """Kiểm tra URL công khai và trả về IP đã xác thực để kết nối.

    Mọi địa chỉ mà DNS trả về đều phải công khai; kết nối đi tới đúng IP đã
    kiểm tra kèm Host/SNI của host gốc, nên DNS rebinding giữa bước kiểm tra
    và bước kết nối không đổi được đích.
    """
    resolve = resolver or _system_resolver
    try:
        parsed = httpx.URL(url)
    except Exception as exc:  # noqa: BLE001 - httpx.URL ném InvalidURL
        raise UnsafeUrlError(f"URL không hợp lệ: {exc}") from exc
    if parsed.scheme not in ("http", "https"):
        raise UnsafeUrlError("Chỉ chấp nhận URL http hoặc https")
    if not parsed.host:
        raise UnsafeUrlError("URL thiếu host")
    if parsed.userinfo:
        raise UnsafeUrlError("URL không được chứa thông tin đăng nhập")
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        resolved = [str(address) for address in resolve(parsed.host, port)]
    except OSError as exc:
        raise UnsafeUrlError(f"Không phân giải được host: {parsed.host}") from exc
    if not resolved:
        raise UnsafeUrlError(f"Không phân giải được host: {parsed.host}")
    # Chỉ cần một địa chỉ nội bộ là cả URL bị từ chối: kẻ tấn công có thể trả
    # về cả IP công khai lẫn IP nội bộ và mong ta kết nối vào cái sau.
    for address in resolved:
        try:
            parsed_ip = ipaddress.ip_address(address.split("%", 1)[0])
        except ValueError as exc:
            raise UnsafeUrlError(f"Địa chỉ không hợp lệ: {address}") from exc
        if not _is_public(parsed_ip):
            raise UnsafeUrlError(
                f"URL trỏ tới địa chỉ nội bộ hoặc không công khai ({address})"
            )
    return PinnedTarget(
        url=parsed,
        ip=resolved[0].split("%", 1)[0],
        host_header=parsed.netloc.decode("ascii"),
    )


async def fetch_html(
    url: str,
    *,
    max_bytes: int = MAX_URL_BYTES,
    timeout: float = URL_TIMEOUT_SECONDS,
    max_redirects: int = MAX_REDIRECTS,
    resolver: Resolver | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> tuple[bytes, str]:
    """Tải HTML qua kết nối đã ghim IP, tự theo redirect và kiểm tra lại."""
    try:
        return await _fetch_html(
            url,
            max_bytes=max_bytes,
            timeout=timeout,
            max_redirects=max_redirects,
            resolver=resolver,
            transport=transport,
        )
    except TimeoutError as exc:
        # `asyncio.timeout` raises outside the httpx handlers below; the API
        # promises a 422 for a slow URL, not a 500.
        raise ExtractionError("Tải URL quá thời gian chờ") from exc


async def _fetch_html(
    url: str,
    *,
    max_bytes: int,
    timeout: float,
    max_redirects: int,
    resolver: Resolver | None,
    transport: httpx.AsyncBaseTransport | None,
) -> tuple[bytes, str]:
    async with asyncio.timeout(timeout):
        async with httpx.AsyncClient(
            timeout=timeout,
            follow_redirects=False,
            trust_env=False,
            transport=transport,
        ) as client:
            current = url
            for _ in range(max_redirects + 1):
                target = await asyncio.to_thread(
                    ensure_public_url, current, resolver=resolver
                )
                pinned = target.url.copy_with(host=target.ip)
                try:
                    # SNI vẫn là host gốc nên chứng chỉ TLS được kiểm tra đúng
                    # tên miền, dù socket nối tới IP đã xác thực.
                    async with client.stream(
                        "GET",
                        pinned,
                        headers={
                            "Host": target.host_header,
                            "User-Agent": _USER_AGENT,
                            "Accept": "text/html,application/xhtml+xml",
                        },
                        extensions={"sni_hostname": str(target.url.host)},
                    ) as response:
                        if response.is_redirect:
                            location = response.headers.get("location")
                            if not location:
                                raise ExtractionError("Redirect thiếu header Location")
                            current = str(target.url.join(location))
                            continue
                        if response.status_code >= 400:
                            raise ExtractionError(
                                f"Máy chủ trả về HTTP {response.status_code}"
                            )
                        content_type = response.headers.get("content-type", "")
                        if not content_type.lower().startswith(
                            ("text/html", "application/xhtml+xml")
                        ):
                            raise ExtractionError(
                                "URL không trả về HTML "
                                f"(content-type: {content_type or 'trống'})"
                            )
                        buffer = bytearray()
                        async for chunk in response.aiter_bytes():
                            buffer.extend(chunk)
                            if len(buffer) > max_bytes:
                                raise ExtractionTooLarge(
                                    f"Trang lớn hơn giới hạn {max_bytes} byte"
                                )
                        return bytes(buffer), str(target.url)
                except httpx.TimeoutException as exc:
                    raise ExtractionError("Tải URL quá thời gian chờ") from exc
                except httpx.HTTPError as exc:
                    raise ExtractionError(f"Không tải được URL: {exc}") from exc
            raise ExtractionError(f"URL chuyển hướng quá {max_redirects} lần")


def html_to_text(data: bytes) -> str:
    """Bóc nội dung chính khỏi HTML bằng trafilatura (hàm đồng bộ)."""
    text = trafilatura.extract(
        data,
        include_comments=False,
        include_tables=False,
        favor_precision=True,
    )
    if not text:
        raise ExtractionError("Không tìm thấy nội dung đọc được trong trang")
    return text


Fetch = Callable[[str], Awaitable[tuple[bytes, str]]]


async def extract_url(
    url: str,
    *,
    fetch: Fetch | None = None,
    max_bytes: int = MAX_URL_BYTES,
    timeout: float = URL_TIMEOUT_SECONDS,
    max_redirects: int = MAX_REDIRECTS,
) -> str:
    """Tải URL rồi trích nội dung chính; trafilatura chạy trong threadpool."""
    fetcher: Fetch = fetch or (
        lambda target: fetch_html(
            target,
            max_bytes=max_bytes,
            timeout=timeout,
            max_redirects=max_redirects,
        )
    )
    data, final_url = await fetcher(url)
    try:
        text = await asyncio.to_thread(html_to_text, data)
    except ExtractionError as exc:
        raise ExtractionError(f"{exc} (URL cuối: {final_url})") from exc
    return text
```

Cách chống SSRF, để ghi vào `docs/architecture/ai-pipeline.md` ở Task 9:

1. Chỉ nhận `http`/`https`; URL có userinfo bị từ chối để không lộ thông tin đăng nhập vào `sources.url`.
2. Phân giải DNS, rồi kiểm tra **mọi** địa chỉ trả về. `ipaddress.is_global` đã loại loopback, private, link-local, reserved; ta thêm kiểm tra multicast và bóc IPv4-mapped IPv6 (`::ffff:10.0.0.1`). Một địa chỉ nội bộ trong danh sách là cả URL bị từ chối, vì kẻ tấn công có thể trả về cả IP công khai lẫn IP nội bộ.
3. Kết nối đi tới **đúng IP đã kiểm tra** (`httpx.URL.copy_with(host=<ip>)`) kèm `Host` của host gốc và extension `sni_hostname`. Vì TLS dùng SNI gốc, chứng chỉ vẫn được kiểm tra đúng tên miền; vì socket nối tới IP đã kiểm tra, DNS rebinding giữa bước kiểm tra và bước kết nối không đổi được đích. `trust_env=False` để biến môi trường `HTTP(S)_PROXY` không lái kết nối đi chỗ khác.
4. Redirect theo tay (tối đa 3), mỗi bước gọi lại bước 1–3 trên URL mới.
5. Chặn kích thước khi đọc: cắt ngay khi vượt 5 MB, không đợi tải xong; toàn bộ quá trình nằm trong `asyncio.timeout(15)`.

- [ ] **Bước 4: Chạy lại, phải pass**

```bash
cd backend && uv run pytest tests/test_extract.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: `30 passed`.

- [ ] **Bước 5: Lint và kiểm tra kiểu**

```bash
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: không lỗi. `pypdf`, `trafilatura` là thư viện không có stub; `ignore_missing_imports = true` trong `pyproject.toml` đã bật từ plan 1 nên không cần khai báo thêm.

- [ ] **Bước 6: Commit**

```bash
git add backend/app/extract.py backend/tests/pdf_factory.py backend/tests/test_extract.py
git commit -m "feat(extract): PDF, HTML and URL extraction with SSRF guards"
```

---

### Task 3: Chia chunk và client LLM ép JSON

**Files:**
- Create: `backend/app/chunking.py`, `backend/app/llm.py`
- Test: `backend/tests/fake_llm.py`, `backend/tests/test_chunking.py`, `backend/tests/test_llm.py`

**Interfaces:**
- Consumes: `app.content.parse_content`, `Kind`, `Level`; `app.config.Settings` (`llm_*`).
- Produces:
  - `app.chunking.chunk_text(text: str, size: int) -> list[str]`, `distribute(total: int, parts: int) -> list[int]`, `plan_chunks(counts: dict[str, int], n_chunks: int) -> list[dict[str, int]]`.
  - `app.llm.JsonLlm` (callable nhận `list[ChatCompletionMessageParam]`, trả `dict`), `LlmError`, `LlmOutputError`, `OpenAiJsonLlm(settings, *, client=None)`, `build_messages(*, kind, topic_name, chunk, counts)`, `validate_response(kind, data, counts) -> list[dict]`, `async generate_chunk(llm, *, kind, topic_name, chunk, counts) -> list[dict]`.
  - `tests.fake_llm.FakeLlm`, `batch`, `flashcard`.

- [ ] **Bước 1: Viết test**

Tạo `backend/tests/fake_llm.py`:

```python
"""LLM giả: trả lần lượt các response đã chuẩn bị, ghi lại messages."""

from typing import Any

from openai.types.chat import ChatCompletionMessageParam


class FakeLlm:
    def __init__(self, responses: list[dict[str, Any] | Exception]) -> None:
        self._responses = list(responses)
        self.calls: list[list[ChatCompletionMessageParam]] = []

    async def __call__(
        self, messages: list[ChatCompletionMessageParam]
    ) -> dict[str, Any]:
        self.calls.append(messages)
        if not self._responses:
            raise AssertionError("FakeLlm đã hết response")
        item = self._responses.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


def flashcard(level: str, front: str, back: str = "nghĩa") -> dict[str, Any]:
    return {"level": level, "content": {"front": front, "back": back}}


def batch(*items: dict[str, Any]) -> dict[str, Any]:
    return {"items": list(items)}
```

Tạo `backend/tests/test_chunking.py`:

```python
import pytest

from app.chunking import chunk_text, distribute, plan_chunks


def test_chunks_respect_the_size_limit_and_keep_every_paragraph():
    text = "\n\n".join(f"Đoạn {index} " + "x" * 60 for index in range(20))

    chunks = chunk_text(text, 200)

    assert all(len(chunk) <= 200 for chunk in chunks)
    joined = " ".join(chunks)
    for index in range(20):
        assert f"Đoạn {index}" in joined


def test_a_paragraph_longer_than_the_size_is_split_at_word_boundaries():
    text = "từ " * 500

    chunks = chunk_text(text, 100)

    assert all(len(chunk) <= 100 for chunk in chunks)
    assert all(chunk == chunk.strip() for chunk in chunks)
    assert "".join(chunks).replace(" ", "") == "từ" * 500


def test_short_text_is_one_chunk():
    assert chunk_text("một đoạn ngắn", 8000) == ["một đoạn ngắn"]


def test_blank_text_has_no_chunks():
    assert chunk_text("   \n\n  ", 100) == []


def test_invalid_size_is_rejected():
    with pytest.raises(ValueError):
        chunk_text("abc", 0)


def test_counts_are_split_without_losing_any_item():
    assert distribute(7, 3) == [3, 2, 2]
    assert distribute(2, 4) == [1, 1, 0, 0]
    assert distribute(0, 3) == [0, 0, 0]


def test_plan_keeps_the_total_per_level():
    plan = plan_chunks({"easy": 5, "hard": 1}, 3)

    assert len(plan) == 3
    assert sum(chunk.get("easy", 0) for chunk in plan) == 5
    assert sum(chunk.get("hard", 0) for chunk in plan) == 1
```

Tạo `backend/tests/test_llm.py`:

```python
import json

import httpx
import pytest
from openai import AsyncOpenAI

from app.config import Settings
from app.llm import (
    LlmOutputError,
    OpenAiJsonLlm,
    generate_chunk,
    validate_response,
)
from tests.fake_llm import FakeLlm, batch, flashcard

COUNTS = {"easy": 2}
MESSAGES = [{"role": "user", "content": "x"}]


def test_valid_output_is_validated_by_pydantic_and_kept():
    data = batch(
        flashcard("easy", "Lãi kép là gì?"), flashcard("easy", "Cổ phiếu là gì?")
    )

    items = validate_response("flashcard", data, COUNTS)

    assert [item["content"]["front"] for item in items] == [
        "Lãi kép là gì?",
        "Cổ phiếu là gì?",
    ]


def test_items_beyond_the_requested_count_are_dropped():
    data = batch(*(flashcard("easy", f"câu {index}") for index in range(5)))

    assert len(validate_response("flashcard", data, COUNTS)) == 2


def test_unknown_level_is_an_error():
    with pytest.raises(LlmOutputError):
        validate_response("flashcard", batch(flashcard("expert", "a")), COUNTS)


def test_content_failing_the_schema_is_an_error():
    data = batch({"level": "easy", "content": {"front": "", "back": "x"}})
    with pytest.raises(LlmOutputError) as excinfo:
        validate_response("flashcard", data, COUNTS)
    assert "items[0]" in str(excinfo.value)


def test_missing_items_key_is_an_error():
    with pytest.raises(LlmOutputError):
        validate_response("flashcard", {"results": []}, COUNTS)


def test_empty_item_list_is_an_error():
    with pytest.raises(LlmOutputError):
        validate_response("flashcard", {"items": []}, COUNTS)


async def test_invalid_output_is_retried_once_with_the_validation_error():
    llm = FakeLlm(
        [
            batch({"level": "easy", "content": {"front": "", "back": "x"}}),
            batch(flashcard("easy", "Lãi kép là gì?")),
        ]
    )

    items = await generate_chunk(
        llm, kind="flashcard", topic_name="Tài chính", chunk="nguồn", counts=COUNTS
    )

    assert len(items) == 1
    assert len(llm.calls) == 2
    retry_message = llm.calls[1][-1]["content"]
    assert "sai" in retry_message


async def test_two_invalid_answers_fail_the_chunk():
    bad = batch({"level": "easy", "content": {"front": "", "back": "x"}})
    llm = FakeLlm([bad, bad])

    with pytest.raises(LlmOutputError):
        await generate_chunk(
            llm, kind="flashcard", topic_name="Tài chính", chunk="nguồn", counts=COUNTS
        )

    assert len(llm.calls) == 2


def _client_returning(payload: str) -> tuple[AsyncOpenAI, dict[str, object]]:
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "id": "chatcmpl-1",
                "object": "chat.completion",
                "created": 1,
                "model": "test-model",
                "choices": [
                    {
                        "index": 0,
                        "finish_reason": "stop",
                        "message": {"role": "assistant", "content": payload},
                    }
                ],
            },
        )

    client = AsyncOpenAI(
        base_url="https://gateway.test/v1",
        api_key="test-key",
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    return client, seen


async def test_openai_client_forces_json_mode_and_parses_the_reply():
    client, seen = _client_returning('{"items": [{"level": "easy"}]}')

    llm = OpenAiJsonLlm(
        Settings(database_url="postgresql+psycopg://x/y"), client=client
    )
    data = await llm(MESSAGES)

    assert data == {"items": [{"level": "easy"}]}
    assert seen["url"] == "https://gateway.test/v1/chat/completions"
    assert seen["body"]["response_format"] == {"type": "json_object"}


async def test_openai_client_unwraps_a_fenced_json_reply():
    client, _ = _client_returning('```json\n{"items": []}\n```')

    llm = OpenAiJsonLlm(
        Settings(database_url="postgresql+psycopg://x/y"), client=client
    )

    assert await llm(MESSAGES) == {"items": []}


async def test_openai_client_rejects_a_non_json_reply():
    client, _ = _client_returning("xin chào")

    llm = OpenAiJsonLlm(
        Settings(database_url="postgresql+psycopg://x/y"), client=client
    )

    with pytest.raises(LlmOutputError):
        await llm(MESSAGES)


async def test_a_gateway_rejecting_response_format_is_retried_without_it():
    seen: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        if len(seen) == 1:
            return httpx.Response(400, json={"error": {"message": "unsupported"}})
        return httpx.Response(
            200,
            json={
                "id": "chatcmpl-1",
                "object": "chat.completion",
                "created": 1,
                "model": "test-model",
                "choices": [
                    {
                        "index": 0,
                        "finish_reason": "stop",
                        "message": {"role": "assistant", "content": '{"items": []}'},
                    }
                ],
            },
        )

    client = AsyncOpenAI(
        base_url="https://gateway.test/v1",
        api_key="test-key",
        http_client=httpx.AsyncClient(transport=httpx.MockTransport(handler)),
    )
    llm = OpenAiJsonLlm(
        Settings(database_url="postgresql+psycopg://x/y"), client=client
    )

    assert await llm(MESSAGES) == {"items": []}
    assert "response_format" in seen[0]
    assert "response_format" not in seen[1]
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_chunking.py tests/test_llm.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL với `ModuleNotFoundError: No module named 'app.chunking'`.

- [ ] **Bước 3: Viết `backend/app/chunking.py`**

```python
"""Chia văn bản nguồn thành chunk và rải số item theo level."""

import re

_WHITESPACE = re.compile(r"\s+")


def normalize(text: str) -> str:
    return _WHITESPACE.sub(" ", text).strip()


def _split_long(paragraph: str, size: int) -> list[str]:
    """Cắt một đoạn quá dài ở khoảng trắng gần cuối, không cắt giữa từ."""
    pieces: list[str] = []
    rest = paragraph.strip()
    while len(rest) > size:
        cut = rest.rfind(" ", 0, size)
        if cut <= 0:
            cut = size
        pieces.append(rest[:cut].strip())
        rest = rest[cut:].strip()
    if rest:
        pieces.append(rest)
    return pieces


def chunk_text(text: str, size: int) -> list[str]:
    """Gộp đoạn theo ranh giới đoạn văn, mỗi chunk không quá `size` ký tự."""
    if size <= 0:
        raise ValueError("size must be positive")
    pieces: list[str] = []
    for paragraph in text.split("\n\n"):
        if not paragraph.strip():
            continue
        if len(paragraph) <= size:
            pieces.append(paragraph.strip())
        else:
            pieces.extend(_split_long(paragraph, size))
    chunks: list[str] = []
    current = ""
    for piece in pieces:
        candidate = f"{current}\n\n{piece}" if current else piece
        if len(candidate) <= size:
            current = candidate
            continue
        chunks.append(current)
        current = piece
    if current:
        chunks.append(current)
    return chunks


def distribute(total: int, parts: int) -> list[int]:
    """Chia `total` cho `parts` phần, phần đầu nhận dư một item."""
    if parts <= 0:
        raise ValueError("parts must be positive")
    if total < 0:
        raise ValueError("total must not be negative")
    base, extra = divmod(total, parts)
    return [base + (1 if index < extra else 0) for index in range(parts)]


def plan_chunks(counts: dict[str, int], n_chunks: int) -> list[dict[str, int]]:
    """Số item mỗi level cho từng chunk; chunk không có item nào thì bỏ trống."""
    plan: list[dict[str, int]] = [{} for _ in range(n_chunks)]
    for level, total in counts.items():
        for index, share in enumerate(distribute(total, n_chunks)):
            if share:
                plan[index][level] = share
    return plan
```

Quy tắc rải số lượng: mỗi level được chia đều cho các chunk theo `divmod`, phần dư rơi vào các chunk đầu. Chunk không nhận item nào ở mọi level thì **không** gọi LLM, nên số lần gọi không vượt quá số item được yêu cầu (≤ 50).

- [ ] **Bước 4: Viết `backend/app/llm.py`**

```python
"""Gọi gateway LLM tương thích OpenAI, ép JSON và validate bằng pydantic."""

import json
from collections.abc import Awaitable, Callable
from typing import Any

from openai import AsyncOpenAI, BadRequestError
from openai.types.chat import ChatCompletionMessageParam
from pydantic import ValidationError

from app.config import Settings
from app.content import parse_content

# Một hàm nhận messages kiểu OpenAI và trả về dict đã parse. Test dùng hàm giả.
JsonLlm = Callable[[list[ChatCompletionMessageParam]], Awaitable[dict[str, Any]]]

_SYSTEM_PROMPT = """Bạn soạn nội dung học tập từ văn bản nguồn của người dùng.

Chỉ trả về MỘT object JSON, không kèm chữ nào khác, dạng:
{"items": [{"level": "<level>", "content": {...}}]}

Quy tắc:
- Mỗi item có "level" đúng bằng một level được yêu cầu.
- Số item mỗi level không vượt quá số lượng được yêu cầu.
- Nội dung viết bằng cùng ngôn ngữ với văn bản nguồn.
- Chỉ dùng thông tin có trong nguồn; không bịa thêm dữ kiện.
- Với "vocab", "word" và "examples" là tiếng Anh, "meaning" là nghĩa tiếng Việt.
"""

_SCHEMAS: dict[str, str] = {
    "flashcard": (
        'content = {"front": "câu hỏi ngắn", "back": "câu trả lời"}; '
        "front và back không rỗng."
    ),
    "vocab": (
        'content = {"word": "từ tiếng Anh", "part_of_speech": "noun|verb|adj|...", '
        '"meaning": "nghĩa tiếng Việt", "ipa": "/.../", '
        '"examples": ["câu ví dụ tiếng Anh"]}; examples có thể rỗng.'
    ),
    "question": (
        'content = {"type": "mcq" hoặc "true_false", "prompt": "câu hỏi", '
        '"options": ["...", "..."], "answer": "một phần tử của options", '
        '"explanation": "giải thích ngắn"}; true_false có đúng 2 lựa chọn, '
        "mcq có 2 đến 8 lựa chọn khác nhau."
    ),
}

_LEVEL_HINT = (
    "easy: nhớ lại trực tiếp; medium: hiểu và áp dụng một bước; "
    "hard: nhiều bước hoặc so sánh; expert: tổng hợp, biên."
)


class LlmError(RuntimeError):
    """Lỗi gọi gateway hoặc JSON không dùng được, kể cả sau khi đã retry."""


class LlmOutputError(LlmError):
    """JSON đúng cú pháp nhưng sai schema."""


class OpenAiJsonLlm:
    """Bọc `openai.AsyncOpenAI`, ép `response_format=json_object` khi gateway hỗ trợ."""

    def __init__(
        self, settings: Settings, *, client: AsyncOpenAI | None = None
    ) -> None:
        self._model = settings.llm_model
        self._client = client or AsyncOpenAI(
            base_url=settings.llm_base_url,
            api_key=settings.llm_api_key or "missing-key",
            timeout=settings.llm_timeout_seconds,
            max_retries=0,
        )

    async def _request(
        self, messages: list[ChatCompletionMessageParam], *, json_mode: bool
    ) -> Any:
        kwargs: dict[str, Any] = {}
        if json_mode:
            kwargs["response_format"] = {"type": "json_object"}
        return await self._client.chat.completions.create(
            model=self._model,
            messages=messages,
            temperature=0.2,
            **kwargs,
        )

    async def __call__(
        self, messages: list[ChatCompletionMessageParam]
    ) -> dict[str, Any]:
        try:
            completion = await self._request(messages, json_mode=True)
        except BadRequestError:
            # Some OpenAI-compatible gateways reject `response_format`. The
            # prompt already describes the JSON, so retry once without it.
            try:
                completion = await self._request(messages, json_mode=False)
            except Exception as exc:  # noqa: BLE001
                raise LlmError(f"Gọi LLM thất bại: {exc}") from exc
        except Exception as exc:  # noqa: BLE001 - SDK ném nhiều lớp lỗi mạng
            raise LlmError(f"Gọi LLM thất bại: {exc}") from exc
        raw = (completion.choices[0].message.content or "").strip()
        if raw.startswith("```"):
            # Một số gateway vẫn bọc JSON trong code fence dù đã yêu cầu JSON.
            raw = raw.strip("`")
            raw = raw[raw.find("{") :] if "{" in raw else raw
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as exc:
            raise LlmOutputError(f"LLM không trả JSON hợp lệ: {exc}") from exc
        if not isinstance(data, dict):
            raise LlmOutputError("LLM phải trả về một object JSON")
        return data


def build_messages(
    *,
    kind: str,
    topic_name: str,
    chunk: str,
    counts: dict[str, int],
) -> list[ChatCompletionMessageParam]:
    wanted = ", ".join(f"{level}: {count}" for level, count in counts.items())
    instructions = "\n".join(
        [
            f"Chủ đề: {topic_name}",
            f"Loại nội dung: {kind}",
            f"Số lượng cần: {wanted}",
            _LEVEL_HINT,
            f"Schema content: {_SCHEMAS[kind]}",
        ]
    )
    return [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {
            "role": "user",
            "content": f"{instructions}\n\nVăn bản nguồn:\n<<<\n{chunk}\n>>>",
        },
    ]


def validate_response(
    kind: str, data: dict[str, Any], counts: dict[str, int]
) -> list[dict[str, Any]]:
    """Kiểm tra đầu ra LLM theo `kind`; bỏ item vượt số lượng, lỗi schema thì raise."""
    raw_items = data.get("items")
    if not isinstance(raw_items, list):
        raise LlmOutputError('JSON phải có trường "items" là một mảng')
    accepted: list[dict[str, Any]] = []
    seen: dict[str, int] = dict.fromkeys(counts, 0)
    errors: list[str] = []
    for index, entry in enumerate(raw_items):
        if not isinstance(entry, dict):
            errors.append(f"items[{index}] phải là object")
            continue
        level = entry.get("level")
        content = entry.get("content")
        if level not in counts:
            errors.append(f"items[{index}].level {level!r} không có trong yêu cầu")
            continue
        if not isinstance(content, dict):
            errors.append(f"items[{index}].content phải là object")
            continue
        try:
            parsed = parse_content(kind, content)
        except ValidationError as exc:
            errors.append(
                f"items[{index}].content sai schema: {exc.errors()[0]['msg']}"
            )
            continue
        if seen[level] >= counts[level]:
            # Vượt số lượng yêu cầu: bỏ qua, không phải lỗi.
            continue
        seen[level] += 1
        accepted.append({"level": level, "content": parsed.model_dump()})
    if errors:
        raise LlmOutputError("; ".join(errors[:5]))
    if not accepted:
        raise LlmOutputError("LLM không trả về item nào dùng được")
    return accepted


async def generate_chunk(
    llm: JsonLlm,
    *,
    kind: str,
    topic_name: str,
    chunk: str,
    counts: dict[str, int],
) -> list[dict[str, Any]]:
    """Sinh item cho một chunk; sai schema thì retry một lần kèm lỗi cụ thể."""
    messages = build_messages(
        kind=kind, topic_name=topic_name, chunk=chunk, counts=counts
    )
    data = await llm(messages)
    try:
        return validate_response(kind, data, counts)
    except LlmOutputError as exc:
        retry_messages: list[ChatCompletionMessageParam] = [
            *messages,
            {"role": "assistant", "content": json.dumps(data, ensure_ascii=False)},
            {
                "role": "user",
                "content": (
                    f"Đầu ra trên sai: {exc}. Trả lại đúng object JSON theo schema, "
                    "không thêm chữ nào khác."
                ),
            },
        ]
        second = await llm(retry_messages)
        return validate_response(kind, second, counts)
```

Ghi chú về gateway: `response_format={"type": "json_object"}` là mức hỗ trợ rộng nhất trong các gateway tương thích OpenAI; JSON schema chặt hơn chưa chắc có. Nếu gateway trả 400 cho `response_format`, client gọi lại **một lần** không kèm tham số đó (prompt đã mô tả JSON). Tính đúng đắn vẫn do `parse_content` bảo đảm: sai thì retry một lần kèm thông báo lỗi cụ thể, sai nữa thì `LlmOutputError` và job `failed`. SDK được đặt `max_retries=0` để retry của ta là retry duy nhất và lỗi mạng hiện ra ngay, không bị nhân đôi thời gian chờ.

- [ ] **Bước 5: Chạy lại, phải pass**

```bash
cd backend && uv run pytest tests/test_chunking.py tests/test_llm.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: `19 passed`.

- [ ] **Bước 6: Lint, kiểm tra kiểu và commit**

```bash
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy
git add backend/app/chunking.py backend/app/llm.py backend/tests/fake_llm.py \
  backend/tests/test_chunking.py backend/tests/test_llm.py
git commit -m "feat(llm): chunking, JSON-only LLM client and schema validation"
```

---

### Task 4: API nguồn nội dung (`/api/admin/sources`)

**Files:**
- Create: `backend/app/admin/sources.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_sources_api.py`

**Interfaces:**
- Consumes: `app.extract.finalize_text`, `extract_pdf`, `extract_url`, `ExtractionError`, `ExtractionTooLarge`; `require_admin`, `get_db`, `Settings` từ `request.app.state.settings`; `app.models.Source`.
- Produces: router `app.admin.sources.router`; model `SourceOut`, `SourceListOut`.

- [ ] **Bước 1: Viết test cho API nguồn** (fixture `make_source` đã có từ Task 1)

Tạo `backend/tests/test_sources_api.py`:

```python
import pytest

from app.extract import UnsafeUrlError
from tests.conftest import login
from tests.pdf_factory import make_pdf_bytes


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def test_pasted_text_becomes_a_source_with_a_preview(client, make_user):
    await _admin(client, make_user)

    resp = await client.post(
        "/api/admin/sources/text", json={"text": "Lãi kép là lãi trên lãi.\n\n" * 30}
    )

    assert resp.status_code == 201
    body = resp.json()
    assert body["kind"] == "text"
    assert body["url"] is None
    assert body["chars"] == len(("Lãi kép là lãi trên lãi.\n\n" * 30).strip())
    assert len(body["preview"]) == 500


async def test_empty_and_oversized_text_are_rejected(client, make_user, settings):
    await _admin(client, make_user)

    assert (
        await client.post("/api/admin/sources/text", json={"text": "   "})
    ).status_code == 422
    too_long = "x" * (settings.max_source_chars + 1)
    resp = await client.post("/api/admin/sources/text", json={"text": too_long})
    assert resp.status_code == 413


async def test_pdf_upload_extracts_text(client, make_user):
    await _admin(client, make_user)

    resp = await client.post(
        "/api/admin/sources/pdf",
        files={"file": ("bai.pdf", make_pdf_bytes("Lai kep"), "application/pdf")},
    )

    assert resp.status_code == 201
    assert resp.json()["kind"] == "pdf"
    assert resp.json()["preview"] == "Lai kep"


async def test_pdf_without_a_text_layer_is_a_422(client, make_user):
    await _admin(client, make_user)

    resp = await client.post(
        "/api/admin/sources/pdf",
        files={"file": ("scan.pdf", make_pdf_bytes(None), "application/pdf")},
    )

    assert resp.status_code == 422
    assert "lớp văn bản" in resp.json()["detail"]


async def test_oversized_pdf_is_rejected(client, make_user, settings):
    await _admin(client, make_user)
    settings.max_pdf_bytes = 1024

    resp = await client.post(
        "/api/admin/sources/pdf",
        files={"file": ("big.pdf", make_pdf_bytes("x" * 5000), "application/pdf")},
    )

    assert resp.status_code == 413


async def test_url_source_uses_the_extractor(client, make_user, monkeypatch):
    await _admin(client, make_user)

    async def fake_extract(url: str, **_: object) -> str:
        return f"Nội dung của {url}"

    monkeypatch.setattr("app.admin.sources.extract_url", fake_extract)

    resp = await client.post(
        "/api/admin/sources/url", json={"url": "https://example.com/a"}
    )

    assert resp.status_code == 201
    assert resp.json() == {
        "id": 1,
        "kind": "url",
        "chars": len("Nội dung của https://example.com/a"),
        "url": "https://example.com/a",
        "preview": "Nội dung của https://example.com/a",
    }


async def test_blocked_url_returns_422(client, make_user, monkeypatch):
    await _admin(client, make_user)

    async def blocked(url: str, **_: object) -> str:
        raise UnsafeUrlError("URL trỏ tới địa chỉ nội bộ hoặc không công khai")

    monkeypatch.setattr("app.admin.sources.extract_url", blocked)

    resp = await client.post(
        "/api/admin/sources/url", json={"url": "http://127.0.0.1/admin"}
    )

    assert resp.status_code == 422
    assert "nội bộ" in resp.json()["detail"]


async def test_source_list_reports_lengths_without_the_text(client, make_user):
    await _admin(client, make_user)
    await client.post("/api/admin/sources/text", json={"text": "một hai ba"})

    resp = await client.get("/api/admin/sources")

    assert resp.status_code == 200
    assert resp.json()[0]["chars"] == len("một hai ba")
    assert "text" not in resp.json()[0]


@pytest.mark.parametrize(
    ("method", "path"),
    [
        ("post", "/api/admin/sources/text"),
        ("post", "/api/admin/sources/url"),
        ("get", "/api/admin/sources"),
    ],
)
async def test_sources_require_admin(client, make_user, method, path):
    await make_user("bob", "user-password")
    assert (await login(client, "bob", "user-password")).status_code == 200
    kwargs = (
        {"json": {"text": "abc", "url": "https://example.com/"}}
        if method == "post"
        else {}
    )
    resp = await getattr(client, method)(path, **kwargs)
    assert resp.status_code == 403
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_sources_api.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL với `ModuleNotFoundError: No module named 'app.admin.sources'` (hoặc 404 trên mọi route vì router chưa được đăng ký).

- [ ] **Bước 3: Viết `backend/app/admin/sources.py`**

```python
"""Quản lý nguồn nội dung: dán văn bản, tải PDF, nhập URL."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.config import Settings
from app.db import get_db
from app.extract import (
    ExtractionError,
    ExtractionTooLarge,
    extract_pdf,
    extract_url,
    finalize_text,
)
from app.models import Source, User

router = APIRouter(
    prefix="/api/admin/sources", tags=["admin"], dependencies=[Depends(require_admin)]
)

PREVIEW_CHARS = 500


class TextIn(BaseModel):
    text: str = Field(min_length=1)


class UrlIn(BaseModel):
    url: str = Field(min_length=1, max_length=2048)


class SourceOut(BaseModel):
    id: int
    kind: str
    chars: int
    url: str | None
    preview: str


class SourceListOut(BaseModel):
    id: int
    kind: str
    chars: int
    url: str | None
    created_at: datetime


def _as_http_error(exc: ExtractionError) -> HTTPException:
    status = 413 if isinstance(exc, ExtractionTooLarge) else 422
    return HTTPException(status_code=status, detail=str(exc))


async def _store(
    db: AsyncSession,
    *,
    kind: str,
    text: str,
    url: str | None,
    admin: User,
) -> SourceOut:
    source = Source(kind=kind, text=text, url=url, created_by=admin.id)
    db.add(source)
    await db.commit()
    return SourceOut(
        id=source.id,
        kind=source.kind,
        chars=len(source.text),
        url=source.url,
        preview=source.text[:PREVIEW_CHARS],
    )


@router.post("/text", response_model=SourceOut, status_code=201)
async def add_text_source(
    body: TextIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> SourceOut:
    settings: Settings = request.app.state.settings
    try:
        text = finalize_text(body.text, max_chars=settings.max_source_chars)
    except ExtractionError as exc:
        raise _as_http_error(exc) from exc
    return await _store(db, kind="text", text=text, url=None, admin=admin)


@router.post("/url", response_model=SourceOut, status_code=201)
async def add_url_source(
    body: UrlIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> SourceOut:
    settings: Settings = request.app.state.settings
    try:
        raw = await extract_url(
            body.url,
            max_bytes=settings.max_url_bytes,
            timeout=settings.url_timeout_seconds,
            max_redirects=settings.url_max_redirects,
        )
        text = finalize_text(raw, max_chars=settings.max_source_chars)
    except ExtractionError as exc:
        raise _as_http_error(exc) from exc
    return await _store(db, kind="url", text=text, url=body.url, admin=admin)


@router.post("/pdf", response_model=SourceOut, status_code=201)
async def add_pdf_source(
    request: Request,
    file: Annotated[UploadFile, File()],
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> SourceOut:
    settings: Settings = request.app.state.settings
    data = await file.read(settings.max_pdf_bytes + 1)
    if len(data) > settings.max_pdf_bytes:
        raise HTTPException(
            status_code=413,
            detail=f"PDF vượt giới hạn {settings.max_pdf_bytes} byte",
        )
    try:
        raw = await extract_pdf(data, max_chars=settings.max_source_chars)
        text = finalize_text(raw, max_chars=settings.max_source_chars)
    except ExtractionError as exc:
        raise _as_http_error(exc) from exc
    return await _store(db, kind="pdf", text=text, url=None, admin=admin)


@router.get("", response_model=list[SourceListOut])
async def list_sources(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[SourceListOut]:
    # Chỉ đếm ký tự ở phía DB: không kéo cả cột `text` (tới 200k ký tự/nguồn).
    statement = (
        select(
            Source.id,
            Source.kind,
            func.length(Source.text),
            Source.url,
            Source.created_at,
        )
        .order_by(Source.id.desc())
        .limit(limit)
        .offset(offset)
    )
    return [
        SourceListOut(
            id=row[0], kind=row[1], chars=row[2], url=row[3], created_at=row[4]
        )
        for row in (await db.execute(statement)).all()
    ]
```

- [ ] **Bước 4: Đăng ký router trong `backend/app/main.py`**

Thêm import (giữ thứ tự isort):

```python
from app.admin.sources import router as admin_sources_router
```

và thêm dòng sau `app.include_router(admin_users_router)`:

```python
    app.include_router(admin_sources_router)
```

(`python-multipart` phải có mặt trong dependencies, nếu không FastAPI báo lỗi ngay khi định nghĩa route `UploadFile` — đã thêm ở Task 1.)

- [ ] **Bước 5: Chạy lại, phải pass**

```bash
cd backend && uv run pytest tests/test_sources_api.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: `11 passed`.

- [ ] **Bước 6: Lint, kiểm tra kiểu và commit**

```bash
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy \
  && uv run python -m scripts.export_openapi
cd ..
git add backend/app/admin/sources.py backend/app/main.py backend/tests/test_sources_api.py \
  docs/architecture/openapi.json
git commit -m "feat(sources): text, PDF and URL sources with previews"
```

---

### Task 5: API job sinh nội dung (`/api/admin/jobs`)

**Files:**
- Create: `backend/app/admin/jobs.py`, `backend/app/generation.py` (phần tham số job)
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_jobs_api.py`

**Interfaces:**
- Consumes: `app.generation.JobParams` (Task 6 tạo; nếu làm tuần tự, tạo `JobParams`/`LevelCount` trong Task 6 trước, hoặc chép nguyên khối `LevelCount`/`JobParams` của Task 6 vào `app/generation.py` ngay ở bước này — plan chọn cách sau để Task 5 tự đứng được), `app.models.Source`, `GenerationJob`, `Topic`; `require_admin`; `Settings.max_job_items`.
- Produces: router `app.admin.jobs.router`; `JobIn`, `JobOut`.

- [ ] **Bước 1: Tạo `app/generation.py` với phần tham số job**

Tạo `backend/app/generation.py` chỉ với phần dưới đây (Task 6 thêm `run_job` vào cùng file):

```python
"""Sinh item nháp từ một nguồn: gọi LLM theo chunk rồi ghi vào bảng items."""

from pydantic import BaseModel, Field, model_validator

from app.content import Level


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
```

- [ ] **Bước 2: Viết test cho API job** (fixture `make_job` đã có từ Task 1)

Tạo `backend/tests/test_jobs_api.py`:

```python
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


def params(kind: str = "flashcard", **levels: int) -> dict:
    return {
        "kind": kind,
        "levels": [{"level": level, "count": count} for level, count in levels.items()],
    }


async def test_creating_a_job_queues_it(client, make_user, make_topic, make_source):
    await _admin(client, make_user)
    topic = await make_topic("Tài chính")
    source = await make_source()

    resp = await client.post(
        "/api/admin/jobs",
        json={
            "source_id": source.id,
            "topic_id": topic.id,
            "params": params(easy=2, hard=1),
        },
    )

    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "queued"
    assert body["attempts"] == 0
    assert body["result"] is None
    assert body["params"]["levels"] == [
        {"level": "easy", "count": 2},
        {"level": "hard", "count": 1},
    ]


async def test_total_items_over_the_limit_is_rejected(
    client, make_user, make_topic, make_source, settings
):
    await _admin(client, make_user)
    topic = await make_topic("Tài chính")
    source = await make_source()
    settings.max_job_items = 3

    resp = await client.post(
        "/api/admin/jobs",
        json={
            "source_id": source.id,
            "topic_id": topic.id,
            "params": params(easy=2, hard=2),
        },
    )

    assert resp.status_code == 422
    assert "giới hạn" in resp.json()["detail"]


async def test_unknown_source_or_topic_is_a_404(
    client, make_user, make_topic, make_source
):
    await _admin(client, make_user)
    topic = await make_topic("Tài chính")
    source = await make_source()

    missing_source = await client.post(
        "/api/admin/jobs",
        json={"source_id": 9999, "topic_id": topic.id, "params": params(easy=1)},
    )
    missing_topic = await client.post(
        "/api/admin/jobs",
        json={"source_id": source.id, "topic_id": 9999, "params": params(easy=1)},
    )

    assert missing_source.status_code == 404
    assert missing_topic.status_code == 404


async def test_a_source_without_text_is_rejected(
    client, make_user, make_topic, make_source
):
    await _admin(client, make_user)
    topic = await make_topic("Tài chính")
    source = await make_source(text="   ")

    resp = await client.post(
        "/api/admin/jobs",
        json={"source_id": source.id, "topic_id": topic.id, "params": params(easy=1)},
    )

    assert resp.status_code == 422


async def test_invalid_params_are_rejected_with_422(
    client, make_user, make_topic, make_source
):
    await _admin(client, make_user)
    topic = await make_topic("Tài chính")
    source = await make_source()

    for bad in (
        {"kind": "podcast", "levels": [{"level": "easy", "count": 1}]},
        {"kind": "flashcard", "levels": []},
        {"kind": "flashcard", "levels": [{"level": "easy", "count": 0}]},
        {"kind": "flashcard", "levels": [{"level": "nope", "count": 1}]},
        {
            "kind": "flashcard",
            "levels": [{"level": "easy", "count": 1}, {"level": "easy", "count": 2}],
        },
    ):
        resp = await client.post(
            "/api/admin/jobs",
            json={"source_id": source.id, "topic_id": topic.id, "params": bad},
        )
        assert resp.status_code == 422, bad


async def test_jobs_can_be_listed_by_status_and_fetched(
    client, make_user, make_topic, make_source, make_job
):
    await _admin(client, make_user)
    topic = await make_topic("Tài chính")
    source = await make_source()
    queued = await make_job(source_id=source.id, topic_id=topic.id)
    done = await make_job(source_id=source.id, topic_id=topic.id, status="failed")

    listed = await client.get("/api/admin/jobs", params={"status": "failed"})
    fetched = await client.get(f"/api/admin/jobs/{queued.id}")
    missing = await client.get("/api/admin/jobs/9999")

    assert [job["id"] for job in listed.json()] == [done.id]
    assert fetched.status_code == 200
    assert fetched.json()["id"] == queued.id
    assert missing.status_code == 404


async def test_jobs_require_admin(client, make_user):
    await make_user("bob", "user-password")
    assert (await login(client, "bob", "user-password")).status_code == 200

    assert (await client.get("/api/admin/jobs")).status_code == 403
```

- [ ] **Bước 3: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_jobs_api.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL với `ModuleNotFoundError: No module named 'app.admin.jobs'`.

- [ ] **Bước 4: Viết `backend/app/admin/jobs.py`**

```python
"""Tạo và theo dõi job sinh nội dung."""

from datetime import datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.config import Settings
from app.db import get_db
from app.generation import JobParams
from app.models import GenerationJob, Source, Topic, User

router = APIRouter(
    prefix="/api/admin/jobs", tags=["admin"], dependencies=[Depends(require_admin)]
)

JobStatus = Literal["queued", "running", "succeeded", "failed"]


class JobIn(BaseModel):
    source_id: int
    topic_id: int
    params: JobParams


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


@router.get("", response_model=list[JobOut])
async def list_jobs(
    status: JobStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
    db: AsyncSession = Depends(get_db),
) -> list[GenerationJob]:
    statement = (
        select(GenerationJob)
        .order_by(GenerationJob.id.desc())
        .limit(limit)
        .offset(offset)
    )
    if status is not None:
        statement = statement.where(GenerationJob.status == status)
    return list((await db.execute(statement)).scalars())


@router.get("/{job_id}", response_model=JobOut)
async def get_job(job_id: int, db: AsyncSession = Depends(get_db)) -> GenerationJob:
    job = await db.get(GenerationJob, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.post("", response_model=JobOut, status_code=201)
async def add_job(
    body: JobIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> GenerationJob:
    settings: Settings = request.app.state.settings
    if body.params.total > settings.max_job_items:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Tổng số item {body.params.total} vượt giới hạn "
                f"{settings.max_job_items} mỗi job"
            ),
        )
    source = await db.get(Source, body.source_id)
    if source is None:
        raise HTTPException(status_code=404, detail="Source not found")
    if not source.text.strip():
        raise HTTPException(status_code=422, detail="Nguồn không có văn bản")
    if await db.get(Topic, body.topic_id) is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    job = GenerationJob(
        source_id=body.source_id,
        topic_id=body.topic_id,
        params=body.params.model_dump(),
        created_by=admin.id,
    )
    db.add(job)
    await db.commit()
    return job
```

- [ ] **Bước 5: Đăng ký router trong `backend/app/main.py`**

Thêm import:

```python
from app.admin.jobs import router as admin_jobs_router
```

và sau `app.include_router(admin_sources_router)`:

```python
    app.include_router(admin_jobs_router)
```

- [ ] **Bước 6: Chạy lại, phải pass**

```bash
cd backend && uv run pytest tests/test_jobs_api.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: `7 passed`.

- [ ] **Bước 7: Lint, kiểm tra kiểu và commit**

```bash
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy \
  && uv run python -m scripts.export_openapi
cd ..
git add backend/app/admin/jobs.py backend/app/generation.py backend/app/main.py \
  backend/tests/test_jobs_api.py docs/architecture/openapi.json
git commit -m "feat(jobs): create and poll content generation jobs"
```

---

### Task 6: Dịch vụ sinh nội dung `run_job`

**Files:**
- Modify: `backend/app/generation.py` (thêm `_insert_draft`, `run_job`)
- Test: `backend/tests/test_generation.py`

**Interfaces:**
- Consumes: `app.chunking.chunk_text`, `plan_chunks`; `app.content.parse_content`, `content_hash`; `app.llm.JsonLlm`, `generate_chunk`; `app.models.Item`, `Source`, `Topic`, `GenerationJob`; `app.clock.utcnow`.
- Produces: `async run_job(session: AsyncSession, job: GenerationJob, *, llm: JsonLlm, now: Clock, chunk_chars: int = 8000) -> dict[str, int]`.

- [ ] **Bước 1: Viết test cho `run_job`**

Tạo `backend/tests/test_generation.py`:

```python
import pytest
from sqlalchemy import select

from app.clock import utcnow
from app.generation import GenerationError, run_job
from app.models import GenerationJob, Item
from tests.fake_llm import FakeLlm, batch, flashcard


async def _run(app, job_id, llm, chunk_chars: int = 8000):
    async with app.state.sessionmaker() as session:
        job = await session.get(GenerationJob, job_id)
        return await run_job(session, job, llm=llm, now=utcnow, chunk_chars=chunk_chars)


async def _items(app):
    async with app.state.sessionmaker() as session:
        return list((await session.execute(select(Item).order_by(Item.id))).scalars())


async def test_created_items_are_drafts_with_the_source(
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

    assert result == {"created": 2, "skipped": 0}
    items = await _items(app)
    assert {item.status for item in items} == {"draft"}
    assert {item.source_id for item in items} == {source.id}
    assert {item.level for item in items} == {"easy"}


async def test_existing_and_archived_content_is_skipped(
    app, make_topic, make_source, make_job, make_item
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    await make_item(topic.id, content={"front": "Lãi kép là gì?", "back": "cũ"})
    await make_item(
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

    assert result == {"created": 1, "skipped": 2}
    assert len(await _items(app)) == 3


async def test_rerunning_the_same_job_creates_no_duplicates(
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

    assert first == {"created": 2, "skipped": 0}
    assert second == {"created": 0, "skipped": 2}
    assert len(await _items(app)) == 2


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
    assert result == {"created": 6, "skipped": 0}
    for call in llm.calls:
        assert "easy: 2" in call[1]["content"]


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
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_generation.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL với `ImportError: cannot import name 'run_job' from 'app.generation'`.

- [ ] **Bước 3: Thêm `run_job` vào `backend/app/generation.py`**

Nội dung cuối cùng của file (gồm phần `JobParams` của Task 5):

```python
"""Sinh item nháp từ một nguồn: gọi LLM theo chunk rồi ghi vào bảng items."""

from collections.abc import Callable
from datetime import datetime

from pydantic import BaseModel, Field, model_validator
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.chunking import chunk_text, plan_chunks
from app.content import Level, content_hash, parse_content
from app.llm import JsonLlm, generate_chunk
from app.models import GenerationJob, Item, Source, Topic

Clock = Callable[[], datetime]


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


async def _insert_draft(
    session: AsyncSession,
    *,
    topic_id: int,
    source_id: int,
    kind: str,
    level: str,
    content: dict[str, object],
) -> bool:
    """Chèn một item draft, bỏ qua nếu nội dung đã có trong chủ đề.

    Trùng được xử lý ở tầng DB (`ON CONFLICT DO NOTHING`) nên hai worker chạy
    song song cũng không tạo bản ghi thứ hai; đây cũng là điều làm job retry
    an toàn. Item `archived` vẫn giữ `content_hash` nên vẫn bị tính là trùng.
    """
    parsed = parse_content(kind, content)
    statement = (
        pg_insert(Item)
        .values(
            topic_id=topic_id,
            level=level,
            kind=kind,
            content=parsed.model_dump(),
            status="draft",
            content_hash=content_hash(kind, parsed),
            source_id=source_id,
        )
        .on_conflict_do_nothing(index_elements=["topic_id", "content_hash"])
        .returning(Item.id)
    )
    return (await session.execute(statement)).scalar_one_or_none() is not None


async def run_job(
    session: AsyncSession,
    job: GenerationJob,
    *,
    llm: JsonLlm,
    now: Clock,
    chunk_chars: int = 8000,
) -> dict[str, int]:
    """Chạy một job đã được claim; trả về `{"created": n, "skipped": m}`.

    Mỗi chunk commit riêng và cập nhật `result` nên job bị thu hồi giữa đường
    vẫn giữ được tiến độ; lần chạy sau sinh lại từ đầu nhưng mọi item đã có
    (kể cả `archived`) đều bị tính là `skipped` thay vì tạo bản trùng.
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
    created = 0
    skipped = 0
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
            if await _insert_draft(
                session,
                topic_id=job.topic_id,
                source_id=job.source_id,
                kind=params.kind,
                level=entry["level"],
                content=entry["content"],
            ):
                created += 1
            else:
                skipped += 1
        job.result = {"created": created, "skipped": skipped}
        job.heartbeat_at = now()
        await session.commit()
    return {"created": created, "skipped": skipped}
```

Chỗ đặt validate và hash: `app/llm.py` gọi `parse_content` để chắc chắn từng item đúng schema trước khi trả về, còn `_insert_draft` gọi lại `parse_content` và `content_hash` ngay tại điểm ghi — validate hai lần là chủ ý, để hàm ghi không phụ thuộc vào việc đầu ra LLM đã đi qua đường nào. Hash chỉ tính ở `_insert_draft` nên chỉ có một nơi định nghĩa khoá chống trùng.

Điều cần nói rõ về retry: mỗi chunk commit riêng, cập nhật `job.result` (tiến độ tích lũy) và `job.heartbeat_at` trong cùng giao dịch với các item của chunk đó. Nếu worker chết giữa đường, job bị thu hồi về `queued` và lần chạy sau sinh lại từ đầu; mọi item đã ghi ở lần trước (kể cả `archived`) đều bị `ON CONFLICT DO NOTHING` chặn nên chỉ tăng `skipped`, không tạo bản ghi thứ hai và không vượt quá số lượng đã đặt.

- [ ] **Bước 4: Chạy lại, phải pass**

```bash
cd backend && uv run pytest tests/test_generation.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: `5 passed`.

- [ ] **Bước 5: Lint, kiểm tra kiểu và commit**

```bash
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy
git add backend/app/generation.py backend/tests/test_generation.py
git commit -m "feat(generation): chunked generation into draft items with dedupe"
```

---

### Task 7: Hàng đợi job: claim, heartbeat, thu hồi và kết thúc

**Files:**
- Create: `backend/app/jobs.py`
- Test: `backend/tests/test_job_queue.py`

**Interfaces:**
- Consumes: `app.models.GenerationJob`, `app.clock.utcnow`.
- Produces:
  - `async claim_next(session, *, now) -> GenerationJob | None`
  - `async heartbeat(session, job_id, *, now) -> bool`
  - `async reclaim_stale(session, *, now, stale_seconds, max_attempts) -> dict[str, int]` (`{"requeued": n, "failed": m}`)
  - `async finish(session, job_id, *, status, result=None, error=None) -> bool`

- [ ] **Bước 1: Viết test, gồm test hai worker claim song song**

Tạo `backend/tests/test_job_queue.py`:

```python
import asyncio
from datetime import UTC, datetime, timedelta

from app.clock import utcnow
from app.jobs import claim_next, finish, heartbeat, reclaim_stale
from app.models import GenerationJob


async def _job_state(app, job_id: int) -> GenerationJob:
    async with app.state.sessionmaker() as session:
        job = await session.get(GenerationJob, job_id)
        assert job is not None
        return job


async def test_claiming_moves_the_job_to_running(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id)

    async with app.state.sessionmaker() as session:
        claimed = await claim_next(session, now=utcnow)
    async with app.state.sessionmaker() as session:
        assert await claim_next(session, now=utcnow) is None

    assert claimed is not None and claimed.id == job.id
    stored = await _job_state(app, job.id)
    assert stored.status == "running"
    assert stored.heartbeat_at is not None


async def test_two_workers_claim_a_single_job_exactly_once(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id)

    async def claim():
        async with app.state.sessionmaker() as session:
            return await claim_next(session, now=utcnow)

    first, second = await asyncio.gather(claim(), claim())

    winners = [candidate for candidate in (first, second) if candidate is not None]
    assert [candidate.id for candidate in winners] == [job.id]


async def test_heartbeat_only_extends_a_running_job(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id)

    fixed = datetime(2026, 11, 4, 12, 0, tzinfo=UTC)

    async with app.state.sessionmaker() as session:
        assert await heartbeat(session, job.id, now=utcnow) is False
        await claim_next(session, now=lambda: datetime(2020, 1, 1, tzinfo=UTC))
    async with app.state.sessionmaker() as session:
        assert await heartbeat(session, job.id, now=lambda: fixed) is True
    stored = await _job_state(app, job.id)
    assert stored.heartbeat_at == fixed


async def test_a_job_with_an_old_heartbeat_is_requeued_with_one_more_attempt(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id, status="running")
    async with app.state.sessionmaker() as session:
        row = await session.get(GenerationJob, job.id)
        row.heartbeat_at = datetime.now(UTC) - timedelta(minutes=10)
        await session.commit()

    async with app.state.sessionmaker() as session:
        outcome = await reclaim_stale(
            session, now=utcnow, stale_seconds=300, max_attempts=3
        )

    assert outcome == {"requeued": 1, "failed": 0}
    stored = await _job_state(app, job.id)
    assert stored.status == "queued"
    assert stored.attempts == 1
    assert stored.heartbeat_at is None


async def test_a_stale_job_fails_after_the_last_allowed_attempt(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id, status="running")
    async with app.state.sessionmaker() as session:
        row = await session.get(GenerationJob, job.id)
        row.heartbeat_at = datetime.now(UTC) - timedelta(minutes=10)
        row.attempts = 2
        await session.commit()

    async with app.state.sessionmaker() as session:
        outcome = await reclaim_stale(
            session, now=utcnow, stale_seconds=300, max_attempts=3
        )

    assert outcome == {"requeued": 0, "failed": 1}
    stored = await _job_state(app, job.id)
    assert stored.status == "failed"
    assert stored.attempts == 3
    assert "không phản hồi" in (stored.error or "")


async def test_a_fresh_running_job_is_left_alone(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id, status="running")
    async with app.state.sessionmaker() as session:
        row = await session.get(GenerationJob, job.id)
        row.heartbeat_at = utcnow()
        await session.commit()

    async with app.state.sessionmaker() as session:
        outcome = await reclaim_stale(
            session, now=utcnow, stale_seconds=300, max_attempts=3
        )

    assert outcome == {"requeued": 0, "failed": 0}
    assert (await _job_state(app, job.id)).status == "running"


async def test_finish_only_settles_a_running_job(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id)

    async with app.state.sessionmaker() as session:
        assert await finish(session, job.id, status="succeeded") is False
        await claim_next(session, now=utcnow)
    async with app.state.sessionmaker() as session:
        assert (
            await finish(
                session,
                job.id,
                status="succeeded",
                result={"created": 1, "skipped": 0},
            )
            is True
        )
        assert await finish(session, job.id, status="failed") is False

    stored = await _job_state(app, job.id)
    assert stored.status == "succeeded"
    assert stored.result == {"created": 1, "skipped": 0}
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_job_queue.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL với `ModuleNotFoundError: No module named 'app.jobs'`.

- [ ] **Bước 3: Viết `backend/app/jobs.py`**

```python
"""Hàng đợi job trong Postgres: claim, heartbeat, thu hồi và kết thúc."""

from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GenerationJob

Clock = Callable[[], datetime]


async def claim_next(session: AsyncSession, *, now: Clock) -> GenerationJob | None:
    """Claim job `queued` lâu nhất. `SKIP LOCKED` để hai worker không nhận trùng."""
    statement = (
        select(GenerationJob)
        .where(GenerationJob.status == "queued")
        .order_by(GenerationJob.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    job = (await session.execute(statement)).scalar_one_or_none()
    if job is None:
        await session.commit()
        return None
    job.status = "running"
    job.heartbeat_at = now()
    await session.commit()
    return job


async def heartbeat(session: AsyncSession, job_id: int, *, now: Clock) -> bool:
    """Gia hạn heartbeat; trả False nếu job không còn ở trạng thái `running`."""
    job = await session.get(GenerationJob, job_id)
    if job is None or job.status != "running":
        return False
    job.heartbeat_at = now()
    await session.commit()
    return True


async def reclaim_stale(
    session: AsyncSession,
    *,
    now: Clock,
    stale_seconds: float,
    max_attempts: int,
) -> dict[str, int]:
    """Đưa job `running` có heartbeat cũ về `queued`, hoặc `failed` nếu quá số lần."""
    cutoff = now() - timedelta(seconds=stale_seconds)
    statement = (
        select(GenerationJob)
        .where(GenerationJob.status == "running")
        .where(
            or_(
                GenerationJob.heartbeat_at.is_(None),
                GenerationJob.heartbeat_at < cutoff,
            )
        )
        .with_for_update(skip_locked=True)
    )
    requeued = 0
    failed = 0
    for job in (await session.execute(statement)).scalars():
        job.attempts += 1
        if job.attempts >= max_attempts:
            job.status = "failed"
            job.error = f"Worker không phản hồi sau {job.attempts} lần chạy"
            failed += 1
        else:
            job.status = "queued"
            job.heartbeat_at = None
            # The next run starts counting from zero; stale progress must not
            # look like the new run's partial result.
            job.result = None
            job.error = None
            requeued += 1
    await session.commit()
    return {"requeued": requeued, "failed": failed}


async def finish(
    session: AsyncSession,
    job_id: int,
    *,
    status: str,
    result: dict[str, Any] | None = None,
    error: str | None = None,
) -> bool:
    """Ghi trạng thái cuối; chỉ áp dụng cho job đang `running`."""
    job = await session.get(GenerationJob, job_id)
    if job is None or job.status != "running":
        return False
    job.status = status
    if result is not None:
        job.result = result
    if error is not None:
        job.error = error[:2000]
    await session.commit()
    return True
```

Vì sao `claim_next` commit ngay: `SELECT ... FOR UPDATE SKIP LOCKED` chỉ giữ khoá trong giao dịch hiện tại. Commit ngay sau khi đặt `status='running'` giải phóng khoá và biến trạng thái thành hàng rào — worker thứ hai chạy sau đó thấy job không còn `queued`, còn worker chạy đồng thời thì `SKIP LOCKED` bỏ qua dòng đang bị khoá thay vì chờ.

- [ ] **Bước 4: Chạy lại, phải pass**

```bash
cd backend && uv run pytest tests/test_job_queue.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: `7 passed`.

- [ ] **Bước 5: Lint, kiểm tra kiểu và commit**

```bash
cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy
git add backend/app/jobs.py backend/tests/test_job_queue.py
git commit -m "feat(jobs): claim, heartbeat, stale reclaim and finish"
```

---

### Task 8: Worker

**Files:**
- Create: `backend/app/worker.py`
- Test: `backend/tests/test_worker.py`

**Interfaces:**
- Consumes: `app.jobs.claim_next`, `heartbeat`, `reclaim_stale`, `finish`; `app.generation.run_job`, `GenerationError`; `app.llm.JsonLlm`, `LlmError`, `OpenAiJsonLlm`; `app.clock.utcnow`; `app.db.make_engine`, `make_sessionmaker`.
- Produces:
  - `async heartbeat_loop(sessionmaker, job_id, *, interval, now, stop) -> None`
  - `async process_job(sessionmaker, job_id, *, llm, now, settings) -> None`
  - `async iteration(sessionmaker, *, llm, now, settings) -> bool`
  - `async run_forever(sessionmaker, *, llm, now, settings, stop) -> None`
  - `async serve() -> None`, `main() -> None` (entrypoint `python -m app.worker`)

- [ ] **Bước 1: Viết test**

Tạo `backend/tests/test_worker.py`:

```python
import asyncio

from sqlalchemy import select

from app.clock import utcnow
from app.jobs import claim_next
from app.llm import LlmError
from app.models import GenerationJob, Item
from app.worker import heartbeat_loop, iteration, process_job, run_forever
from tests.fake_llm import FakeLlm, batch, flashcard


async def _job_state(app, job_id: int) -> GenerationJob:
    async with app.state.sessionmaker() as session:
        job = await session.get(GenerationJob, job_id)
        assert job is not None
        return job


def flashcard_job_params() -> dict:
    return {"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]}


async def test_one_iteration_claims_runs_and_finishes_a_job(
    app, settings, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id, topic_id=topic.id, params=flashcard_job_params()
    )
    llm = FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))])

    did_work = await iteration(
        app.state.sessionmaker, llm=llm, now=utcnow, settings=settings
    )
    stored = await _job_state(app, job.id)
    async with app.state.sessionmaker() as session:
        items = list((await session.execute(select(Item))).scalars())
    idle = await iteration(
        app.state.sessionmaker, llm=llm, now=utcnow, settings=settings
    )

    assert did_work is True
    assert idle is False
    assert stored.status == "succeeded"
    assert stored.result == {"created": 1, "skipped": 0}
    assert stored.error is None
    assert len(items) == 1


async def test_stop_event_ends_the_loop_before_claiming(
    app, settings, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id, topic_id=topic.id, params=flashcard_job_params()
    )
    stop = asyncio.Event()
    stop.set()

    await run_forever(
        app.state.sessionmaker,
        llm=FakeLlm([]),
        now=utcnow,
        settings=settings,
        stop=stop,
    )

    assert (await _job_state(app, job.id)).status == "queued"


async def test_llm_failure_marks_the_job_failed(
    app, settings, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id, topic_id=topic.id, params=flashcard_job_params()
    )
    llm = FakeLlm([LlmError("gateway trả 503")])
    async with app.state.sessionmaker() as session:
        assert await claim_next(session, now=utcnow) is not None

    await process_job(
        app.state.sessionmaker, job.id, llm=llm, now=utcnow, settings=settings
    )

    stored = await _job_state(app, job.id)
    assert stored.status == "failed"
    assert "503" in (stored.error or "")


async def test_unexpected_errors_are_recorded_not_raised(
    app, settings, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id, topic_id=topic.id, params=flashcard_job_params()
    )

    class Broken:
        async def __call__(self, messages):
            raise RuntimeError("bùm")

    async with app.state.sessionmaker() as session:
        assert await claim_next(session, now=utcnow) is not None

    await process_job(
        app.state.sessionmaker, job.id, llm=Broken(), now=utcnow, settings=settings
    )

    stored = await _job_state(app, job.id)
    assert stored.status == "failed"
    assert "Lỗi nội bộ" in (stored.error or "")


async def test_a_failing_iteration_does_not_kill_the_loop(app, settings, monkeypatch):
    stop = asyncio.Event()
    calls: list[int] = []

    async def flaky(*args, **kwargs):
        calls.append(1)
        if len(calls) == 1:
            raise RuntimeError("db tạm mất kết nối")
        stop.set()
        return False

    monkeypatch.setattr("app.worker.iteration", flaky)

    await run_forever(
        app.state.sessionmaker,
        llm=FakeLlm([]),
        now=utcnow,
        settings=settings,
        stop=stop,
    )

    assert len(calls) == 2


async def test_heartbeat_loop_stops_when_the_job_is_not_running(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(source_id=source.id, topic_id=topic.id)
    stop = asyncio.Event()

    # interval 0 nên vòng lặp chạy đúng một nhịp rồi thoát vì job chưa running.
    await heartbeat_loop(
        app.state.sessionmaker, job.id, interval=0.0, now=utcnow, stop=stop
    )

    assert (await _job_state(app, job.id)).status == "queued"
```

Test không `sleep`: mỗi test gọi thẳng `iteration`, `process_job`, `run_forever` với `stop` đã set hoặc với `heartbeat_loop(interval=0.0)`. Vòng lặp thật chỉ được chạy trong container ở Task 9.

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_worker.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL với `ModuleNotFoundError: No module named 'app.worker'`.

- [ ] **Bước 3: Viết `backend/app/worker.py`**

```python
"""Vòng lặp worker: claim job trong `generation_jobs` rồi chạy tuần tự.

Chạy bằng `python -m app.worker` trong container `worker`. Mọi hàm ở đây tách
khỏi vòng lặp để test gọi trực tiếp, không cần `sleep`.
"""

import asyncio
import contextlib
import logging
import signal
from collections.abc import Callable
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.clock import utcnow
from app.config import Settings
from app.db import make_engine, make_sessionmaker
from app.generation import GenerationError, run_job
from app.jobs import claim_next, finish, heartbeat, reclaim_stale
from app.llm import JsonLlm, LlmError, OpenAiJsonLlm
from app.models import GenerationJob

Sessionmaker = async_sessionmaker[AsyncSession]
Clock = Callable[[], datetime]

log = logging.getLogger("app.worker")


async def heartbeat_loop(
    sessionmaker: Sessionmaker,
    job_id: int,
    *,
    interval: float,
    now: Clock,
    stop: asyncio.Event,
) -> None:
    """Gia hạn heartbeat mỗi `interval` giây cho tới khi job xong hoặc dừng."""
    while not stop.is_set():
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(stop.wait(), timeout=interval)
            return
        async with sessionmaker() as session:
            if not await heartbeat(session, job_id, now=now):
                return


async def process_job(
    sessionmaker: Sessionmaker,
    job_id: int,
    *,
    llm: JsonLlm,
    now: Clock,
    settings: Settings,
) -> None:
    """Chạy một job đã claim, có heartbeat nền, rồi ghi trạng thái cuối."""
    stop = asyncio.Event()
    beat = asyncio.create_task(
        heartbeat_loop(
            sessionmaker,
            job_id,
            interval=settings.worker_heartbeat_seconds,
            now=now,
            stop=stop,
        )
    )
    try:
        async with sessionmaker() as session:
            job = await session.get(GenerationJob, job_id)
            if job is None:
                return
            result = await run_job(
                session,
                job,
                llm=llm,
                now=now,
                chunk_chars=settings.llm_chunk_chars,
            )
    except (GenerationError, LlmError) as exc:
        log.warning("job %s failed: %s", job_id, exc)
        await _settle(sessionmaker, job_id, status="failed", error=str(exc))
    except Exception as exc:  # noqa: BLE001 - job lỗi bất ngờ vẫn phải đóng lại
        log.exception("job %s crashed", job_id)
        await _settle(sessionmaker, job_id, status="failed", error=f"Lỗi nội bộ: {exc}")
    else:
        await _settle(sessionmaker, job_id, status="succeeded", result=result)
    finally:
        stop.set()
        await beat


async def _settle(
    sessionmaker: Sessionmaker,
    job_id: int,
    *,
    status: str,
    result: dict[str, int] | None = None,
    error: str | None = None,
) -> None:
    async with sessionmaker() as session:
        if not await finish(session, job_id, status=status, result=result, error=error):
            # The job was reclaimed while this worker was still running; its
            # late result must not overwrite the newer run.
            log.warning("job %s was reclaimed; late %s ignored", job_id, status)


async def iteration(
    sessionmaker: Sessionmaker,
    *,
    llm: JsonLlm,
    now: Clock,
    settings: Settings,
) -> bool:
    """Một vòng: thu hồi job chết, claim job kế tiếp, chạy nó. True nếu có việc."""
    async with sessionmaker() as session:
        await reclaim_stale(
            session,
            now=now,
            stale_seconds=settings.worker_stale_seconds,
            max_attempts=settings.worker_max_attempts,
        )
    async with sessionmaker() as session:
        job = await claim_next(session, now=now)
    if job is None:
        return False
    await process_job(sessionmaker, job.id, llm=llm, now=now, settings=settings)
    return True


async def run_forever(
    sessionmaker: Sessionmaker,
    *,
    llm: JsonLlm,
    now: Clock,
    settings: Settings,
    stop: asyncio.Event,
) -> None:
    """Poll mỗi `worker_poll_seconds`; dừng khi `stop` được set (SIGTERM)."""
    while not stop.is_set():
        try:
            did_work = await iteration(
                sessionmaker, llm=llm, now=now, settings=settings
            )
        except Exception:  # noqa: BLE001 - DB restart không được giết worker
            log.exception("vòng lặp job lỗi, thử lại sau")
            did_work = False
        if not did_work:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(
                    stop.wait(), timeout=settings.worker_poll_seconds
                )


async def serve() -> None:
    settings = Settings()
    engine = make_engine(settings.database_url)
    sessionmaker = make_sessionmaker(engine)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, stop.set)
    llm: JsonLlm = OpenAiJsonLlm(settings)
    try:
        log.info("worker started")
        await run_forever(
            sessionmaker, llm=llm, now=utcnow, settings=settings, stop=stop
        )
    finally:
        log.info("worker stopped")
        await engine.dispose()


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    asyncio.run(serve())


if __name__ == "__main__":
    main()
```

Ba điểm cần giữ khi sửa file này:

- `process_job` chỉ nhận job **đã** claim (`iteration` gọi `claim_next` trước). `finish` chỉ áp dụng cho job đang `running`, nên một job chưa claim sẽ không bị đóng nhầm.
- Một vòng lỗi (DB restart, mất mạng) chỉ ghi log rồi thử lại, không giết worker; job đang chạy dở sẽ được `reclaim_stale` thu hồi sau 5 phút.
- SIGTERM/SIGINT chỉ set `stop`; job đang chạy được hoàn thành rồi mới thoát, vòng lặp không claim job mới.

- [ ] **Bước 4: Chạy lại, phải pass**

```bash
cd backend && uv run pytest tests/test_worker.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: `6 passed`.

- [ ] **Bước 5: Chạy toàn bộ test backend, lint và kiểm tra kiểu**

```bash
cd backend
uv run pytest -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: toàn bộ test pass, gồm 87 test của plan này (29 của `test_extract.py`, 7 + 11 của Task 3, 11 của `test_sources_api.py`, 7 của `test_jobs_api.py`, 4 của `test_pipeline_models.py`, 5 của `test_generation.py`, 7 của `test_job_queue.py`, 6 của `test_worker.py`).

- [ ] **Bước 6: Commit**

```bash
git add backend/app/worker.py backend/tests/test_worker.py
git commit -m "feat(worker): polling loop with heartbeat, stale reclaim and SIGTERM"
```

---

### Task 9: Container `worker`, `FORWARDED_ALLOW_IPS`, tài liệu và hợp đồng API

**Files:**
- Modify: `deploy/docker-compose.yml`, `deploy/.env.example`
- Modify: `docs/architecture/deploy.md`, `docs/README.md`
- Create: `docs/architecture/ai-pipeline.md`
- Modify: `docs/architecture/openapi.json` (sinh bằng script, không sửa tay)

**Interfaces:**
- Consumes: image backend của plan 1 (`backend/Dockerfile`, `uv sync --frozen`), toàn bộ route của Task 4 và Task 5.
- Produces: ba container (`db`, `api`, `worker`); biến `QUIZZ_LLM_*` chỉ nằm ở `worker`; `FORWARDED_ALLOW_IPS` bắt buộc và trỏ tới gateway của bridge; tài liệu pipeline.

- [ ] **Bước 1: Thêm service `worker` vào `deploy/docker-compose.yml`**

Nội dung cuối cùng của file:

```yaml
name: quizz

services:
  db:
    image: postgres:17.11-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: quizz
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in deploy/.env}
      POSTGRES_DB: quizz
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U quizz -d quizz"]
      interval: 5s
      timeout: 3s
      retries: 10

  api:
    build: ../backend
    image: quizz-backend
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      QUIZZ_DATABASE_URL: postgresql+psycopg://quizz:${POSTGRES_PASSWORD}@db:5432/quizz
      QUIZZ_APP_ORIGIN: ${QUIZZ_APP_ORIGIN:?set QUIZZ_APP_ORIGIN in deploy/.env}
      QUIZZ_ENVIRONMENT: ${QUIZZ_ENVIRONMENT:-prod}
      QUIZZ_COOKIE_SECURE: ${QUIZZ_COOKIE_SECURE:-true}
      QUIZZ_APP_TIMEZONE: ${QUIZZ_APP_TIMEZONE:-Asia/Ho_Chi_Minh}
      FORWARDED_ALLOW_IPS: ${FORWARDED_ALLOW_IPS:?query the compose bridge gateway, see .env.example}
    ports:
      # Loopback only: the host nginx is the single public entry point.
      - "127.0.0.1:8000:8000"

  worker:
    build: ../backend
    image: quizz-backend
    restart: unless-stopped
    # Same image as `api`, different process. No published port: it only talks
    # to `db` and the LLM gateway.
    command: ["python", "-m", "app.worker"]
    depends_on:
      db:
        condition: service_healthy
    environment:
      QUIZZ_DATABASE_URL: postgresql+psycopg://quizz:${POSTGRES_PASSWORD}@db:5432/quizz
      QUIZZ_ENVIRONMENT: ${QUIZZ_ENVIRONMENT:-prod}
      QUIZZ_LLM_BASE_URL: ${QUIZZ_LLM_BASE_URL:?set QUIZZ_LLM_BASE_URL in deploy/.env}
      QUIZZ_LLM_API_KEY: ${QUIZZ_LLM_API_KEY:?set QUIZZ_LLM_API_KEY in deploy/.env}
      QUIZZ_LLM_MODEL: ${QUIZZ_LLM_MODEL:?set QUIZZ_LLM_MODEL in deploy/.env}

volumes:
  pgdata:
```

`image: quizz-backend` đặt cùng tên ở hai service để Compose build **một** image và dùng lại cho cả hai; `command` ghi đè `CMD` của Dockerfile nên không cần Dockerfile thứ hai.

- [ ] **Bước 2: Cập nhật `deploy/.env.example`**

Thay toàn bộ file bằng:

```dotenv
# Copy to deploy/.env and fill in. Never commit deploy/.env.
# Generate the password with:  openssl rand -hex 24
# (hex only: it is embedded in a URL, so avoid characters like @ : / %)
POSTGRES_PASSWORD=

QUIZZ_APP_ORIGIN=https://quizz.thangtm.io.vn
QUIZZ_ENVIRONMENT=prod
QUIZZ_COOKIE_SECURE=true

# Local day boundary for the study queue. Optional; this is the default.
QUIZZ_APP_TIMEZONE=Asia/Ho_Chi_Minh

# Which peers uvicorn trusts for X-Forwarded-*. `api` and `worker` now share
# the compose network, so "*" would let any container spoof the client IP used
# by the login lockout. It must name the bridge gateway that nginx connections
# arrive from. Read it from the running stack, then paste the value here:
#   cd deploy
#   docker compose up -d db
#   docker network inspect quizz_default \
#     --format '{{(index .IPAM.Config 0).Gateway}}'
# The network is named `quizz_default` because docker-compose.yml pins
# `name: quizz`. Re-read it after `docker compose down` recreates the network.
FORWARDED_ALLOW_IPS=

# OpenAI-compatible gateway. Only the `worker` container receives these; the
# key is never stored in the database and never reaches the browser.
QUIZZ_LLM_BASE_URL=
QUIZZ_LLM_API_KEY=
QUIZZ_LLM_MODEL=
```

- [ ] **Bước 3: Cập nhật `docs/architecture/deploy.md`**

Thay toàn bộ file bằng:

````markdown
# Triển khai

Cập nhật lần cuối cùng với plan pipeline nội dung AI. Có ba container: `db` (PostgreSQL 17.11), `api` (FastAPI) và `worker` (cùng image với `api`, lệnh `python -m app.worker`). `web` được thêm bởi plan 4.

## Biến môi trường

Sao `deploy/.env.example` thành `deploy/.env` và điền. File này không được commit.

| Biến | Ý nghĩa |
|---|---|
| `POSTGRES_PASSWORD` | Mật khẩu DB. Dùng `openssl rand -hex 24` (chỉ hex vì nó nằm trong URL) |
| `QUIZZ_APP_ORIGIN` | Origin công khai, ví dụ `https://quizz.thangtm.io.vn`. Request ghi có `Origin` khác sẽ bị 403 |
| `QUIZZ_ENVIRONMENT` | `prod` tắt docs và `/api/openapi.json` |
| `QUIZZ_COOKIE_SECURE` | `true` ở production. Chỉ đặt `false` khi thử qua HTTP thuần |
| `QUIZZ_APP_TIMEZONE` | Múi giờ tính ngày của hàng đợi và streak. Mặc định `Asia/Ho_Chi_Minh` |
| `FORWARDED_ALLOW_IPS` | Bắt buộc. Peer mà uvicorn tin `X-Forwarded-*`; phải là gateway của bridge compose. Xem mục dưới |
| `QUIZZ_LLM_BASE_URL` | Base URL của gateway tương thích OpenAI, ví dụ `https://gateway.example/v1`. Chỉ `worker` nhận |
| `QUIZZ_LLM_API_KEY` | Key gateway. Không lưu DB, không ra frontend |
| `QUIZZ_LLM_MODEL` | Tên model mà gateway chấp nhận |

Các biến tinh chỉnh (không cần khai báo, có mặc định): `QUIZZ_LLM_CHUNK_CHARS` (8000), `QUIZZ_LLM_TIMEOUT_SECONDS` (120), `QUIZZ_MAX_SOURCE_CHARS` (200000), `QUIZZ_MAX_PDF_BYTES` (20971520), `QUIZZ_MAX_URL_BYTES` (5242880), `QUIZZ_URL_TIMEOUT_SECONDS` (15), `QUIZZ_URL_MAX_REDIRECTS` (3), `QUIZZ_MAX_JOB_ITEMS` (50), `QUIZZ_WORKER_POLL_SECONDS` (2), `QUIZZ_WORKER_HEARTBEAT_SECONDS` (30), `QUIZZ_WORKER_STALE_SECONDS` (300), `QUIZZ_WORKER_MAX_ATTEMPTS` (3). Compose chỉ truyền các biến được liệt kê trong `environment:` của từng service; muốn đổi một biến tinh chỉnh, thêm nó vào `environment:` của `api` hoặc `worker` (đừng dựa vào `deploy/.env` một mình). `PDF_TIMEOUT_SECONDS` (60) là hằng trong `app/extract.py`, không đọc từ env.

## `FORWARDED_ALLOW_IPS`

Cổng của `api` chỉ publish ở `127.0.0.1`, nên kết nối từ nginx trên host đi vào container qua gateway của bridge chứ không phải `127.0.0.1`. uvicorn chỉ đọc `X-Forwarded-For`/`X-Forwarded-Proto` từ peer nằm trong danh sách này. Khi chỉ có `db` và `api`, giá trị `*` còn chấp nhận được; từ plan này có thêm container `worker` trên cùng mạng nên `*` sẽ cho phép container bất kỳ giả IP client, phá giới hạn đăng nhập theo IP. `docker-compose.yml` vì thế đặt `${FORWARDED_ALLOW_IPS:?...}`: không có giá trị thì Compose dừng, không lặng lẽ dùng `*`.

Lấy giá trị thật:

    cd deploy
    docker compose up -d db
    docker network inspect quizz_default \
      --format '{{(index .IPAM.Config 0).Gateway}}'

Tên mạng là `quizz_default` vì `docker-compose.yml` đặt `name: quizz`. Mạng bị xoá và tạo lại khi `docker compose down` (không có `-v`) rồi `up`; gateway thường giữ nguyên nhưng **phải đọc lại**, nhất là khi máy có nhiều mạng Docker.

Kiểm chứng sau khi dựng stack (đã làm ở plan 1 với `FORWARDED_ALLOW_IPS=*`, chưa làm với giá trị gateway):

    # 1) Từ host: X-Forwarded-For phải được tin.
    curl -s -o /dev/null -X POST http://127.0.0.1:8000/api/auth/login \
      -H 'Origin: https://quizz.thangtm.io.vn' -H 'Content-Type: application/json' \
      -H 'X-Forwarded-For: 198.51.100.77' \
      --data '{"username":"nobody","password":"wrong-password"}'
    docker compose exec -T db psql -U quizz -d quizz \
      -c "select ip from login_attempts order by id desc limit 1"
    # Kỳ vọng: 198.51.100.77

    # 2) Từ container khác (worker): X-Forwarded-For phải bị bỏ qua.
    docker compose exec -T worker python - <<'PY'
    import urllib.request
    req = urllib.request.Request(
        "http://api:8000/api/auth/login",
        data=b'{"username":"nobody","password":"wrong-password"}',
        headers={"Origin": "https://quizz.thangtm.io.vn",
                 "Content-Type": "application/json",
                 "X-Forwarded-For": "203.0.113.9"},
    )
    try:
        urllib.request.urlopen(req)
    except Exception as exc:
        print(exc.code)
    PY
    docker compose exec -T db psql -U quizz -d quizz \
      -c "select ip from login_attempts order by id desc limit 1"
    # Kỳ vọng: IP của container worker (172.x), KHÔNG phải 203.0.113.9

Hai lệnh trên ghi vào `login_attempts`; xoá sau khi thử: `delete from login_attempts where username = 'nobody'`.

## Chạy lần đầu

```bash
cd deploy
docker compose build
docker compose up -d db
docker compose run --rm api alembic upgrade head
docker compose up -d api worker
docker compose exec api python -m app.cli create-admin --username <tên>
```

Lệnh cuối hỏi mật khẩu bằng `getpass`, cần terminal tương tác. Đã kiểm chứng đường `QUIZZ_ADMIN_PASSWORD`; đường `getpass` chưa chạy thử.

Cập nhật phiên bản mới: `docker compose build`, `docker compose run --rm api alembic upgrade head`, rồi `docker compose up -d api worker`. `worker` không tự chạy migration.

## Worker

`worker` poll bảng `generation_jobs` mỗi 2 giây, claim job bằng `SELECT ... FOR UPDATE SKIP LOCKED`, gửi heartbeat mỗi 30 giây và ghi kết quả vào `result`/`error`. Job `running` có heartbeat cũ hơn 5 phút bị đưa về `queued` với `attempts + 1`; đủ 3 lần thì `failed`. SIGTERM dừng vòng lặp sau khi job hiện tại xong.

```bash
docker compose logs -f worker
docker compose ps worker
```

Xem nhanh hàng đợi:

```bash
docker compose exec -T db psql -U quizz -d quizz -c \
  "select id, status, attempts, left(coalesce(error, ''), 80) as error from generation_jobs order by id desc limit 10"
```

Đưa một job `failed` về hàng đợi để chạy lại (kết quả trùng vẫn bị chặn theo `content_hash`, nên chạy lại không tạo bản sao):

```bash
docker compose exec -T db psql -U quizz -d quizz -c \
  "update generation_jobs set status = 'queued', attempts = 0, error = null where id = <id>"
```

## nginx

Hai file mẫu nằm trong `deploy/nginx/`:

- `quizz-limit.conf` thuộc ngữ cảnh `http {}`. Đặt vào `/etc/nginx/conf.d/`. Nó khai báo vùng `limit_req` cho trang đăng nhập.
- `quizz-api.conf` thuộc ngữ cảnh `server {}` của `quizz.thangtm.io.vn`. Thêm `include` vào server block có TLS sẵn.

Plan này không sửa nginx: location `/api/` đã có `client_max_body_size 25m` (đủ cho PDF 20 MB cộng overhead multipart) và `proxy_read_timeout 120s` (đủ cho việc tải URL và trích PDF trong một request). Job sinh nội dung chạy ở `worker`, không đi qua nginx.

Điểm quan trọng: `X-Forwarded-For` được **ghi đè** bằng `$remote_addr`, không nối thêm. API lấy phần tử đầu làm IP client cho việc khóa đăng nhập, nên header do client gửi phải bị bỏ. Đã kiểm chứng với nginx 1.29 trong container: header giả `198.51.100.77, 203.0.113.10` không xuất hiện trong `login_attempts.ip`. Cấu hình trên nginx thật của VPS chưa được thử.

Sau khi sửa nginx: `nginx -t` rồi mới `nginx -s reload`.

## Mở khóa đăng nhập

Khóa thử sai tính theo cả username lẫn IP, nên người lạ đoán sai 5 lần với username của admin là khóa được admin 15 phút. Khóa tự mở sau 15 phút kể từ lần sai cuối. Muốn mở ngay:

```bash
cd deploy
docker compose exec -T db psql -U quizz -d quizz -c "delete from login_attempts where username = '<tên>'"
```

Bị khóa theo IP thì thay điều kiện bằng `ip = '<địa chỉ>'`.

## Sao lưu và khôi phục

`deploy/backup/backup.sh` ghi `pg_dump` dạng custom vào `BACKUP_DIR` (mặc định `/var/backups/quizz`, nên đặt ngoài volume Docker, tốt nhất khác ổ đĩa) và giữ `KEEP` bản gần nhất (mặc định 14). Dump lỗi hoặc rỗng không để lại file hợp lệ.

Bảng `sources` chứa văn bản đã trích (tới 200.000 ký tự mỗi nguồn), nên dump sẽ lớn dần; script không cần đổi, chỉ cần để ý dung lượng đĩa. `worker` không giữ trạng thái riêng: mọi thứ nằm trong DB, khôi phục xong là job `queued` tự chạy tiếp.

Ví dụ cron (chưa chạy thử), chạy bằng user có quyền dùng Docker:

```
0 3 * * * /đường/dẫn/repo/deploy/backup/backup.sh >> /var/log/quizz-backup.log 2>&1
```

Khôi phục vào một database mới (quy trình này đã được kiểm chứng):

```bash
cd deploy
docker compose exec -T db psql -U quizz -d postgres -c "create database quizz_restore"
docker compose exec -T db pg_restore -U quizz -d quizz_restore --no-owner < /var/backups/quizz/quizz-<thời điểm>.dump
docker compose exec -T db psql -U quizz -d quizz_restore -c "select count(*) from users"
```

Khôi phục đè lên database đang chạy **chưa** được kiểm chứng. Cách an toàn là khôi phục vào database mới như trên, kiểm tra, rồi mới quyết định chuyển.

## Hợp đồng API

`docs/architecture/openapi.json` được sinh từ code, không viết tay:

```bash
cd backend && uv run python -m scripts.export_openapi
```
````

- [ ] **Bước 4: Tạo `docs/architecture/ai-pipeline.md`**

Tạo file với nội dung:

````markdown
# Pipeline nội dung AI

Nguồn: spec mục 9. Code: `backend/app/extract.py`, `chunking.py`, `llm.py`, `generation.py`, `jobs.py`, `worker.py`.

## Luồng

1. Admin tạo nguồn: dán văn bản, tải PDF hoặc nhập URL. `api` trích văn bản ngay trong request và trả `preview` 500 ký tự để admin kiểm tra.
2. Admin tạo job: chọn nguồn, chủ đề, loại nội dung (`flashcard`/`vocab`/`question`) và số item theo từng level. `api` ghi `generation_jobs` rồi trả ngay.
3. `worker` claim job, chia văn bản thành chunk, gọi LLM tuần tự, validate, chèn item `draft`.
4. Admin duyệt: `POST /api/admin/items/{id}/publish`. Không có đường nào tự publish.

## Trích văn bản

| Nguồn | Cách làm | Lỗi |
|---|---|---|
| Văn bản dán | `clean_text` bỏ NUL, chuẩn hoá `\r\n`, cắt khoảng trắng cuối dòng | rỗng → 422; quá 200.000 ký tự → 413 |
| PDF | `pypdf` trong threadpool, ghép text từng trang | không có text layer (bản scan) → 422 nói rõ không hỗ trợ OCR; tệp hỏng → 422; quá 20 MB → 413 |
| URL | `httpx` tải, `trafilatura` bóc nội dung chính | xem mục chống SSRF |

Byte NUL bị bỏ vì PostgreSQL không nhận `\x00` trong cột `text`; nếu để lọt, mọi lần lưu nguồn sẽ là lỗi 500.

## Chống SSRF cho URL

- Chỉ `http`/`https`; URL có userinfo bị từ chối.
- Phân giải DNS, kiểm tra **mọi** địa chỉ: từ chối loopback, private, link-local, reserved, multicast, kể cả dạng IPv4-mapped IPv6 (`::ffff:10.0.0.1`). Một địa chỉ nội bộ là cả URL bị từ chối.
- Kết nối tới đúng IP đã kiểm tra, gửi `Host` của host gốc và SNI của host gốc, nên chứng chỉ TLS vẫn được kiểm tra đúng tên miền còn DNS rebinding không đổi được đích.
- `trust_env=False`: biến `HTTP_PROXY`/`HTTPS_PROXY` trong môi trường không lái được kết nối.
- Redirect theo tay, tối đa 3 lần, mỗi lần kiểm tra lại từ đầu. Timeout 15 giây cho cả quá trình, trần 5 MB khi đang đọc.
- Chỉ nhận `text/html` và `application/xhtml+xml`.

## Prompt và schema

Một lần gọi cho mỗi chunk. Prompt nói rõ chủ đề, loại nội dung, số item từng level, thang level và schema `content`; văn bản nguồn nằm giữa `<<<` và `>>>`. Client ép `response_format={"type": "json_object"}`; nếu gateway trả 400 vì không hỗ trợ tham số này, client thử lại một lần không kèm nó rồi mới dựa vào prompt + validate + retry (spec mục 14).

Đầu ra phải là:

```json
{"items": [{"level": "easy|medium|hard|expert", "content": {"...": "..."}}]}
```

`content` theo `kind`, đúng schema pydantic của plan 2:

| kind | Trường |
|---|---|
| `flashcard` | `front`, `back` |
| `vocab` | `word`, `part_of_speech`, `meaning`, `ipa`, `examples[]` |
| `question` | `type` (`mcq`/`true_false`), `prompt`, `options[]`, `answer`, `explanation` |

Quy tắc validate: `level` phải nằm trong yêu cầu; `content` qua `parse_content`; item vượt số lượng bị bỏ; sai schema thì retry đúng một lần kèm thông báo lỗi, sai nữa thì job `failed` với lý do. Lỗi mạng/SDK không retry ở tầng này (SDK đặt `max_retries=0`): job `failed`, admin tạo job mới.

## Giới hạn mặc định

| Giới hạn | Giá trị | Biến |
|---|---|---|
| Ký tự nguồn | 200.000 | `QUIZZ_MAX_SOURCE_CHARS` |
| PDF | 20 MB | `QUIZZ_MAX_PDF_BYTES` |
| Trang tải từ URL | 5 MB | `QUIZZ_MAX_URL_BYTES` |
| Timeout URL | 15 giây | `QUIZZ_URL_TIMEOUT_SECONDS` |
| Redirect | 3 | `QUIZZ_URL_MAX_REDIRECTS` |
| Item mỗi job | 50 | `QUIZZ_MAX_JOB_ITEMS` |
| Ký tự mỗi chunk | 8.000 | `QUIZZ_LLM_CHUNK_CHARS` |

## Trùng lặp và chạy lại

Khoá chống trùng là `(topic_id, content_hash)` của plan 2. Việc chèn dùng `ON CONFLICT DO NOTHING`, nên hai worker chạy song song cũng không tạo bản thứ hai, và item `archived` vẫn chặn nội dung cũ quay lại. `result` ghi `{"created": n, "skipped": m}`.

Mỗi chunk commit riêng kèm cập nhật `result` và `heartbeat_at`. Nếu worker chết giữa đường, job bị thu hồi và chạy lại từ chunk đầu; phần đã ghi chỉ tăng `skipped`. Đổi lại, một job bị thu hồi sẽ gọi LLM lại cho các chunk đã xong.

## Hàng đợi

- Claim: `SELECT ... WHERE status = 'queued' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`, rồi đặt `running` và commit ngay.
- Heartbeat mỗi 30 giây. Job `running` có heartbeat cũ hơn 5 phút bị đưa về `queued` và `attempts + 1`; đủ 3 lần thì `failed`.
- `finish` chỉ áp dụng cho job đang `running`, nên job đã bị thu hồi không bị ghi đè kết quả.
````

- [ ] **Bước 5: Cập nhật mục lục `docs/README.md`**

Thay phần "Mục lục" bằng:

```markdown
## Mục lục

- [Triển khai](architecture/deploy.md)
- [Pipeline nội dung AI](architecture/ai-pipeline.md)
- [SRS](architecture/srs.md)
- [Design spec](specs/2026-11-02-quizzes-and-flashcards-design.md)
- [Plan 1: nền tảng backend](plans/2026-11-02-foundation-backend.md)
- [Plan 2: chủ đề, item, SRS, ôn tập, đề](plans/2026-11-03-topics-items-srs-exams.md)
- [Plan 3: pipeline nội dung AI](plans/2026-11-03-ai-content-pipeline.md)
- [Plan 4: SPA React và PWA](plans/2026-11-03-spa-pwa-frontend.md)
```

- [ ] **Bước 6: Xuất hợp đồng API**

```bash
cd backend && uv run python -m scripts.export_openapi
```

Kỳ vọng: `wrote .../docs/architecture/openapi.json`. File có thêm các path
`/api/admin/sources`, `/api/admin/sources/text`, `/api/admin/sources/url`,
`/api/admin/sources/pdf`, `/api/admin/jobs`, `/api/admin/jobs/{job_id}`.
Path `/api/admin/sources/pdf` phải có `requestBody` dạng
`multipart/form-data` với field `file`.

- [ ] **Bước 7: Dựng thử ba container**

```bash
cd deploy
docker compose build
docker compose up -d db api worker
docker compose ps
docker compose logs --tail=20 worker
```

Kỳ vọng: cả ba container `running`/`healthy`; log `worker` có dòng `worker started` và không có traceback. `docker network inspect quizz_default --format '{{(index .IPAM.Config 0).Gateway}}'` in ra đúng giá trị đã đặt ở `FORWARDED_ALLOW_IPS`.

Kiểm tra đường end-to-end bằng tay: tạo admin, đăng nhập, `POST /api/admin/sources/text`, `POST /api/admin/jobs` với một gateway thật, rồi poll `GET /api/admin/jobs/{id}` tới khi `succeeded` và xem item `draft` ở `GET /api/admin/items?status=draft`. Bước này cần key gateway thật nên không chạy trong CI.

- [ ] **Bước 8: Chạy toàn bộ kiểm tra và pre-commit**

```bash
cd backend
uv run pytest -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
cd ..
uv run --project backend pre-commit run --all-files
```

Kỳ vọng: toàn bộ test pass (36 test của plan 1, test của plan 2, 87 test của plan này), bốn hook `Passed` (hook `openapi-contract` sẽ chặn nếu quên xuất lại file).

- [ ] **Bước 9: Commit**

```bash
git add deploy/docker-compose.yml deploy/.env.example docs/architecture/deploy.md \
  docs/architecture/ai-pipeline.md docs/README.md docs/architecture/openapi.json
git commit -m "feat(deploy): worker container, LLM env vars and pipeline docs"
```

---

## Kiểm tra cuối của plan

Sau Task 9, các điều sau phải đúng:

- `cd backend && uv run pytest -q` pass trên Postgres thật; `87` test của plan này nằm trong đó.
- `alembic upgrade head` từ database trống chạy hết `0001`..`0007`; `alembic check` không báo thiếu migration. Bảng `sources`, `generation_jobs` và cột `items.source_id` có mặt; `items.source_id` nullable.
- `POST /api/admin/sources/text` với văn bản rỗng trả 422, với văn bản quá `QUIZZ_MAX_SOURCE_CHARS` trả 413, với văn bản có byte NUL trả 201 và lưu được.
- `POST /api/admin/sources/pdf` với PDF không có text layer trả 422 kèm lý do OCR; với tệp > 20 MB trả 413.
- `POST /api/admin/sources/url` với `http://127.0.0.1/`, `http://169.254.169.254/`, `http://[::1]/` và với host trả cả IP công khai lẫn IP nội bộ đều trả 422; redirect sang host nội bộ cũng 422.
- `POST /api/admin/jobs` với tổng item > `QUIZZ_MAX_JOB_ITEMS`, `count < 1`, `kind` lạ, level lặp, `source_id`/`topic_id` không tồn tại đều bị từ chối đúng mã.
- Job chạy xong tạo item `draft` có `source_id`; `result` là `{"created": n, "skipped": m}`; chạy lại cùng job không tạo bản trùng và không vượt số lượng đã đặt.
- Hai worker chạy song song chỉ một worker nhận mỗi job; job có heartbeat cũ bị đưa về `queued` với `attempts + 1`; đủ 3 lần thì `failed` kèm lý do.
- `docker compose up -d db api worker` dựng được ba container; `worker` log `worker started`; `FORWARDED_ALLOW_IPS` không còn là `*` và khớp gateway của `quizz_default`.
- `docs/architecture/openapi.json` khớp code; hook `openapi-contract` chặn commit khi lệch.

Chưa được kiểm chứng và không nằm trong plan: chất lượng nội dung do LLM sinh (vẫn cần admin duyệt), gateway thật của chủ dự án có hỗ trợ `response_format` kiểu `json_object` hay không, và giá trị `FORWARDED_ALLOW_IPS` thật trên VPS.

Bàn giao cho plan 4: dùng đúng hợp đồng API ở mục "Hợp đồng API". `JobOut.result` chỉ có `created` và `skipped`, là `null` cho tới khi chunk đầu tiên xong rồi là tiến độ tích lũy; `SourceListOut` không kèm `text` nên màn duyệt nguồn chỉ hiện được `chars` và `preview` từ lúc tạo.
