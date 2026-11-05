# Chủ đề, item, SRS, ôn tập và đề kiểm tra: kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thêm kho nội dung dùng chung (chủ đề, item `flashcard`/`vocab`/`question`), lịch ôn ngắt quãng, hàng đợi ôn tập, thống kê và đề kiểm tra cố định do admin dựng, chấm ở server.

**Architecture:** Item giữ nội dung trong cột JSONB, validate bằng pydantic theo `kind`, nhận diện trùng bằng `content_hash` trên khóa nội dung đã chuẩn hóa. Hàm thuần `app.srs.schedule` là nơi duy nhất tính lịch; dịch vụ `app.reviews` ghi `review_states` + `review_logs` trong cùng giao dịch. Đề kiểm tra chốt `exam_items` lúc publish; đáp án chỉ chấm lúc nộp bài.

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2 async, PostgreSQL 17 (JSONB), Alembic, pytest. Không thêm dependency mới (dùng `zoneinfo` của stdlib).

**Spec:** `docs/specs/2026-11-02-quizzes-and-flashcards-design.md` (mục 6, 7, 8, 10 và mục 13).

**Trạng thái:** Chưa thực thi. Là plan 2 trong bảng ở `docs/plans/2026-11-02-foundation-backend.md`, viết sau khi plan 1 xong.

## Phạm vi

Plan này chỉ chạm `backend/`. Nó dùng các interface có thật từ plan 1:

- `app.config.Settings` (thêm trường `app_timezone`), `app.db.get_db`.
- `app.auth.deps.get_current_user`, `require_admin`, hằng `utcnow` không dùng — plan này có `app.clock.utcnow`.
- Model `User` với `daily_new_limit`; `Base` có naming convention cố định.
- `tests/conftest.py`: các fixture `app`, `client`, `other_client`, `make_user`, `clean_db`, `settings` và hàm `login` (import trực tiếp, không phải fixture).
- Hook `openapi-contract` trong `.pre-commit-config.yaml`.

Bàn giao:

- Plan 3 thêm bảng `sources`, `generation_jobs` và **thêm cột `items.source_id`** bằng migration riêng; plan này cố ý không tạo cột đó vì bảng `sources` chưa tồn tại.
- Plan 4 dùng đúng hợp đồng API ở mục "Hợp đồng API" bên dưới, không tự đoán tên trường.

## Global Constraints

- Mọi request ghi vẫn phải có `Origin` khớp domain; `require_origin` đã gắn ở `create_app`, không nhắc lại trong từng router.
- `/api/admin/*` yêu cầu role `admin`; route người dùng yêu cầu đăng nhập.
- `level` ∈ `easy`/`medium`/`hard`/`expert`; `kind` ∈ `flashcard`/`vocab`/`question`; `status` ∈ `draft`/`published`/`archived`.
- `content` validate bằng pydantic theo `kind`; lỗi trả 422, không phải 500.
- `content_hash` = sha256 của `kind` + khóa nội dung đã chuẩn hóa (Unicode NFC, casefold, gộp khoảng trắng). Khóa: `flashcard.front`, `vocab.word` + `vocab.part_of_speech`, `question.prompt`. Unique theo (`topic_id`, `content_hash`); item `archived` vẫn giữ hash.
- Sửa `answer` của câu hỏi đang nằm trong đề đã publish bị chặn (409); sửa các trường khác được phép.
- SRS: `again` +10 phút, `hard` ×1.2, `good` 1/3/`interval × ease`, `easy` như `good` rồi thêm; sàn `ease` 1.3. Câu quiz chỉ nhận `again`/`good`.
- Ngày của hàng đợi và streak tính theo `QUIZZ_APP_TIMEZONE`, mặc định `Asia/Ho_Chi_Minh`.
- Đề chỉ nhận item `question` đã `published`; `exam_items` khóa khi publish; đáp án không bao giờ có trong response trước khi nộp.
- Chấm điểm và ghi `review_logs`/`review_states` trong cùng một giao dịch lúc nộp bài. Kết quả cũ không đổi khi item bị sửa sau đó.
- Test chạy trên Postgres thật, không SQLite. Mỗi task chạy `ruff check`, `ruff format --check`, `mypy`, `pytest` trước khi commit.
- Thay đổi hành vi, schema hay deploy thì cập nhật `docs/` trong cùng commit.

## Review Focus

Năm chỗ dễ hỏng mà spec ngầm đòi hỏi, dễ gây lỗi nhất trước:

1. Item trùng sau khi chuẩn hóa (hoa/thường, khoảng trắng thừa, NFC) trong cùng chủ đề phải trả 409 chứ không tạo bản ghi thứ hai, kể cả khi bản cũ đã `archived`. Test ở Task 2.
2. Hàng đợi không được vượt `users.daily_new_limit` mỗi ngày và không được trả item `draft`/`archived`. Test ở Task 5.
3. Đáp án và giải thích không được xuất hiện trong response của người dùng trước khi nộp bài. Test ở Task 7.
4. Hai lần nộp cùng một attempt: lần hai phải 409, điểm và `review_states` không bị ghi đè lần nữa. Test ở Task 7.
5. Sửa `answer` của câu đang trong đề publish phải 409; sửa `explanation` vẫn được. Test ở Task 6.

## Cấu trúc file

| File | Trách nhiệm |
|---|---|
| `backend/app/text.py` | `normalize_ws`, `fold`, `slugify` |
| `backend/app/clock.py` | `utcnow`, `day_start` theo timezone cấu hình |
| `backend/app/content.py` | Pydantic schema cho 3 `kind`, `parse_content`, `content_key`, `content_hash` |
| `backend/app/models/topic.py` | `Topic` |
| `backend/app/models/item.py` | `Item` (JSONB content) |
| `backend/app/models/review.py` | `ReviewState`, `ReviewLog` |
| `backend/app/models/exam.py` | `Exam`, `ExamItem`, `ExamAttempt`, `AttemptAnswer` |
| `backend/app/srs.py` | Hàm thuần `schedule`, `SrsState`, `new_state` |
| `backend/app/reviews.py` | `apply_review`, hàng đợi, thống kê |
| `backend/app/exams.py` | Chọn câu theo `build_config`, chấm điểm |
| `backend/app/admin/topics.py` | `/api/admin/topics` |
| `backend/app/admin/items.py` | `/api/admin/items` |
| `backend/app/admin/exams.py` | `/api/admin/exams` |
| `backend/app/user/topics.py` | `GET /api/topics` |
| `backend/app/user/study.py` | hàng đợi, trả lời, câu sai, thống kê |
| `backend/app/user/exams.py` | đề published, attempt, nộp bài |
| `backend/app/main.py` | Đăng ký router mới |
| `backend/tests/conftest.py` | Thêm fixture `make_topic`, `make_item` |
| `docs/architecture/srs.md` | Tham số SRS và ví dụ |

## Hợp đồng API

Admin (đều yêu cầu role `admin`):

| Method | Path | Body / query | Trả về |
|---|---|---|---|
| GET | `/api/admin/topics` | — | `[{id, name, slug}]` |
| POST | `/api/admin/topics` | `{name}` | 201 `{id, name, slug}` |
| PATCH | `/api/admin/topics/{id}` | `{name}` | `{id, name, slug}` |
| DELETE | `/api/admin/topics/{id}` | — | 204, 409 nếu còn item |
| GET | `/api/admin/items` | `status? topic_id? kind? level? limit? offset?` | `[ItemOut]` |
| POST | `/api/admin/items` | `{topic_id, level, kind, content}` | 201 `ItemOut` |
| GET | `/api/admin/items/{id}` | — | `ItemOut` |
| PATCH | `/api/admin/items/{id}` | `{level?, content?}` | `ItemOut` |
| POST | `/api/admin/items/{id}/publish` | — | `ItemOut` |
| POST | `/api/admin/items/{id}/archive` | — | `ItemOut` |
| GET | `/api/admin/exams` | `status?` | `[{id, title, status, item_count}]` |
| POST | `/api/admin/exams/preview` | `{build_config, prefer_weak}` | `{items: [ItemOut], lines: [...], total}` |
| POST | `/api/admin/exams` | `{title, build_config, prefer_weak}` | 201 `ExamDetail` |
| GET | `/api/admin/exams/{id}` | — | `ExamDetail` |
| PATCH | `/api/admin/exams/{id}` | `{title?, item_ids?}` | `ExamDetail` |
| POST | `/api/admin/exams/{id}/publish` | — | `ExamDetail` |
| POST | `/api/admin/exams/{id}/archive` | — | `ExamDetail` |
| DELETE | `/api/admin/exams/{id}` | — | 204, chỉ khi `draft` |

`ItemOut` = `{id, topic_id, level, kind, content, status, content_hash, created_at, updated_at}`.

`ExamDetail` = `{id, title, status, build_config, created_at, items: [ItemOut]}` (item theo `position`).

Người dùng (yêu cầu đăng nhập):

| Method | Path | Body / query | Trả về |
|---|---|---|---|
| GET | `/api/topics` | — | `[{id, name, slug, published_items}]` |
| GET | `/api/study/queue` | `limit? topic_id? level?` | `[QueueCard]` |
| POST | `/api/review/answer` | `{item_id, grade, source?}` | `{item_id, due_at, interval_days, ease, reps, lapses}` |
| GET | `/api/review/wrong` | `limit?` | `[QueueCard]` |
| GET | `/api/stats` | — | `{due_today, new_remaining, reviews_today, accuracy_7d, streak_days}` |
| GET | `/api/exams` | — | `[{id, title, item_count}]` |
| GET | `/api/exams/{id}` | — | `{id, title, items: [{item_id, position, topic_id, level, question_type, prompt, options}]}` |
| POST | `/api/exams/{id}/attempts` | — | 201 (mới) / 200 (tiếp tục) `AttemptOut` |
| GET | `/api/attempts/{id}` | — | `AttemptOut` |
| PUT | `/api/attempts/{id}/answers/{item_id}` | `{answer}` | 204 |
| POST | `/api/attempts/{id}/submit` | — | `AttemptOut` |

`QueueCard` = `{item_id, topic_id, topic_name, kind, level, content, is_new, due_at}`.

> **Quyết định đã chốt:** với item `question`, `QueueCard.content` có cả `answer` và `explanation` để màn học tự chấm (`gradeForQuestion`). API đề vẫn không gửi đáp án trước khi nộp; tuy nhiên một người dùng đã đăng nhập có thể lấy đáp án qua hàng đợi học vì kho nội dung dùng chung. Đây là đánh đổi có chủ ý cho bản này. Muốn chặn hẳn, phải đổi `POST /api/review/answer` sang nhận lựa chọn và chấm ở server (việc riêng, không thuộc plan này).

`AttemptOut` = `{id, exam_id, submitted_at, score, items: [AttemptItem]}`; `AttemptItem` = `{item_id, position, topic_id, level, question_type, prompt, options, saved_answer, correct, answer, explanation}` — `correct`, `answer`, `explanation` là `null` cho tới khi nộp.

---

### Task 1: Chủ đề, slug và API admin

**Files:**
- Create: `backend/app/text.py`
- Create: `backend/app/models/topic.py`
- Modify: `backend/app/models/__init__.py`
- Create: `backend/app/admin/topics.py`
- Modify: `backend/app/main.py`
- Create: `backend/tests/test_admin_topics.py`
- Create: `backend/alembic/versions/0002_topics.py`

**Interfaces:**
- Consumes: `app.db.get_db`, `app.auth.deps.require_admin`, `app.models.base.Base`.
- Produces:
  - `app.text.normalize_ws(value: str) -> str`, `app.text.fold(value: str) -> str`, `app.text.slugify(value: str) -> str`.
  - `app.models.Topic` với `id: int`, `name: str`, `slug: str`, `created_at: datetime`.
  - Router `app.admin.topics.router`.

- [ ] **Bước 1: Viết test cho slug và quyền admin**

Tạo `backend/tests/test_admin_topics.py`:

```python
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def test_topics_are_admin_only(client, make_user):
    assert (await client.get("/api/admin/topics")).status_code == 401

    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/topics")).status_code == 403
    created = await client.post("/api/admin/topics", json={"name": "Toán"})
    assert created.status_code == 403


async def test_slugs_are_ascii_and_unique(client, make_user):
    await _admin(client, make_user)

    first = await client.post("/api/admin/topics", json={"name": "Lập trình"})
    second = await client.post("/api/admin/topics", json={"name": "  lập   TRÌNH "})

    assert first.status_code == second.status_code == 201
    assert first.json()["slug"] == "lap-trinh"
    assert second.json()["slug"] == "lap-trinh-2"
    listed = (await client.get("/api/admin/topics")).json()
    assert [topic["slug"] for topic in listed] == ["lap-trinh", "lap-trinh-2"]


async def test_rename_keeps_the_stable_slug(client, make_user):
    await _admin(client, make_user)
    topic_id = (
        await client.post("/api/admin/topics", json={"name": "Toán"})
    ).json()["id"]

    renamed = await client.patch(
        f"/api/admin/topics/{topic_id}", json={"name": "Toán học"}
    )

    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Toán học"
    assert renamed.json()["slug"] == "toan"
    assert (
        await client.patch("/api/admin/topics/9999", json={"name": "X"})
    ).status_code == 404


async def test_blank_or_oversized_names_are_422(client, make_user):
    await _admin(client, make_user)

    for payload in ({"name": ""}, {"name": "   "}, {"name": "x" * 121}):
        assert (
            await client.post("/api/admin/topics", json=payload)
        ).status_code == 422
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_admin_topics.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL vì `ImportError`/404 — `app.text` và router chưa tồn tại.

- [ ] **Bước 3: Viết `app/text.py`**

```python
import re
import unicodedata

_WHITESPACE = re.compile(r"\s+")
_NON_SLUG = re.compile(r"[^a-z0-9]+")


def normalize_ws(value: str) -> str:
    """Trim and collapse every run of whitespace to a single space."""
    return _WHITESPACE.sub(" ", value).strip()


def fold(value: str) -> str:
    """Unicode NFC, casefold and whitespace collapse: the dedupe key form."""
    return normalize_ws(unicodedata.normalize("NFC", value).casefold())


def slugify(value: str) -> str:
    """ASCII, lowercase, hyphen-separated slug. Vietnamese đ becomes d."""
    decomposed = unicodedata.normalize("NFD", value.casefold())
    ascii_only = "".join(c for c in decomposed if not unicodedata.combining(c))
    return _NON_SLUG.sub("-", ascii_only.replace("đ", "d")).strip("-")
```

- [ ] **Bước 4: Viết model `Topic`**

Tạo `backend/app/models/topic.py`:

```python
from datetime import datetime

from sqlalchemy import DateTime, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Topic(Base):
    __tablename__ = "topics"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    # Stable after creation: links and filters carry the topic id, but a slug
    # that silently changes would break anything copied out of the UI.
    slug: Mapped[str] = mapped_column(String(120), unique=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
```

Sửa `backend/app/models/__init__.py`:

```python
from app.models.base import Base
from app.models.topic import Topic
from app.models.user import LoginAttempt, User, UserSession

__all__ = ["Base", "LoginAttempt", "Topic", "User", "UserSession"]
```

- [ ] **Bước 5: Viết router admin cho chủ đề**

Tạo `backend/app/admin/topics.py`:

```python
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.db import get_db
from app.models import Topic
from app.text import normalize_ws, slugify

router = APIRouter(
    prefix="/api/admin/topics", tags=["admin"], dependencies=[Depends(require_admin)]
)


class TopicIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)

    @field_validator("name")
    @classmethod
    def _clean(cls, value: str) -> str:
        name = normalize_ws(value)
        if not name:
            raise ValueError("Name must not be blank")
        return name


class TopicOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    slug: str


async def _unique_slug(db: AsyncSession, name: str) -> str:
    base = slugify(name)
    if not base:
        raise HTTPException(
            status_code=422, detail="Name must contain a letter or digit"
        )
    slug = base
    suffix = 1
    while (await db.execute(select(Topic.id).where(Topic.slug == slug))).first():
        suffix += 1
        slug = f"{base}-{suffix}"
    return slug


@router.get("", response_model=list[TopicOut])
async def list_topics(db: AsyncSession = Depends(get_db)) -> list[Topic]:
    stmt = select(Topic).order_by(Topic.name)
    return list((await db.execute(stmt)).scalars())


@router.post("", response_model=TopicOut, status_code=201)
async def add_topic(body: TopicIn, db: AsyncSession = Depends(get_db)) -> Topic:
    topic = Topic(name=body.name, slug=await _unique_slug(db, body.name))
    db.add(topic)
    try:
        await db.flush()
    except IntegrityError as exc:
        # Two admins creating the same name at once can still race the slug
        # lookup. The unique constraint is the authority; the loser gets 409.
        await db.rollback()
        raise HTTPException(status_code=409, detail="Topic already exists") from exc
    await db.commit()
    return topic


@router.patch("/{topic_id}", response_model=TopicOut)
async def rename_topic(
    topic_id: int, body: TopicIn, db: AsyncSession = Depends(get_db)
) -> Topic:
    topic = await db.get(Topic, topic_id)
    if topic is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    topic.name = body.name
    await db.commit()
    return topic
```

- [ ] **Bước 6: Tạo migration và đăng ký router**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test \
  uv run alembic revision --autogenerate -m "topics"
```

Đổi tên file sinh ra thành `alembic/versions/0002_topics.py` và sửa hai dòng định danh:

```python
revision: str = "0002"
down_revision: Union[str, Sequence[str], None] = "0001"
```

Kỳ vọng: `upgrade()` có `op.create_table('topics', ...)` với `sa.UniqueConstraint('slug', name=op.f('uq_topics_slug'))` và `downgrade()` có `op.drop_table('topics')`.

Sửa `backend/app/main.py`: thêm import và `include_router`:

```python
from app.admin.topics import router as admin_topics_router
...
    app.include_router(auth_router)
    app.include_router(admin_users_router)
    app.include_router(admin_topics_router)
```

- [ ] **Bước 7: Chạy test, lint và kiểm tra kiểu, phải pass**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test uv run alembic upgrade head
uv run pytest tests/test_admin_topics.py -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: 4 test pass, `All checks passed!`, `Success: no issues found`.

- [ ] **Bước 8: Commit**

```bash
cd backend && uv run python -m scripts.export_openapi
cd ..
git add backend/app/text.py backend/app/models/topic.py backend/app/models/__init__.py \
  backend/app/admin/topics.py backend/app/main.py backend/tests/test_admin_topics.py \
  backend/alembic/versions/0002_topics.py docs/architecture/openapi.json
git commit -m "feat(topics): topic model, migration and admin API"
```

---

### Task 2: Nội dung item, model và API admin

**Files:**
- Create: `backend/app/content.py`
- Create: `backend/app/models/item.py`
- Modify: `backend/app/models/__init__.py`
- Create: `backend/app/admin/items.py`
- Modify: `backend/app/admin/topics.py` (thêm DELETE có chặn)
- Create: `backend/app/user/__init__.py` (file rỗng, theo convention của `app/admin` và `app/auth`)
- Create: `backend/app/user/topics.py`
- Modify: `backend/app/main.py`
- Modify: `backend/tests/conftest.py` (fixture `make_topic`, `make_item`)
- Create: `backend/tests/test_items.py`
- Create: `backend/alembic/versions/0003_items.py`

**Interfaces:**
- Consumes: `app.text.fold`, `app.models.Topic`, `app.admin.items._validated` (nội bộ), `require_admin`, `get_current_user`.
- Produces:
  - `app.content.Level`, `Kind`, `ItemStatus` (Literal), `FlashcardContent`, `VocabContent`, `QuestionContent`, `parse_content(kind, raw) -> Content`, `content_hash(kind, content) -> str`.
  - `app.models.Item` với `id, topic_id, level, kind, content: dict, status, content_hash, created_at, updated_at`.
  - Router `app.admin.items.router`, `app.user.topics.router`.
  - Hàm `app.admin.items.item_out(item: Item) -> dict` không có — response dùng `ItemOut.model_validate`.

- [ ] **Bước 1: Thêm fixture dùng chung cho test**

Tạo `backend/app/user/__init__.py` (file rỗng, cùng convention với `app/admin` và `app/auth`).

Sửa `backend/tests/conftest.py`. Thêm `from uuid import uuid4`; đổi dòng
`from app.models import User` thành `from app.models import Item, Topic, User`;
thêm `from app.content import content_hash, parse_content` và
`from app.text import slugify` (giữ thứ tự isort, không thêm dòng import trùng):

```python
from uuid import uuid4

from app.content import content_hash, parse_content
from app.models import Item, Topic, User
from app.text import slugify
```

Rồi thêm hai fixture vào cuối file:

```python
@pytest_asyncio.fixture
async def make_topic(app: FastAPI) -> Callable[..., Awaitable[Topic]]:
    async def _make(name: str = "Topic") -> Topic:
        async with app.state.sessionmaker() as session:
            topic = Topic(name=name, slug=f"{slugify(name)}-{uuid4().hex[:8]}")
            session.add(topic)
            await session.commit()
            return topic

    return _make


@pytest_asyncio.fixture
async def make_item(app: FastAPI) -> Callable[..., Awaitable[Item]]:
    async def _make(
        topic_id: int,
        *,
        kind: str = "flashcard",
        level: str = "easy",
        content: dict | None = None,
        status: str = "draft",
    ) -> Item:
        if content is None:
            # Unique per call: item content is unique per topic, so identical
            # defaults would collide as soon as a test creates two items.
            token = uuid4().hex[:8]
            content = {
                "flashcard": {"front": f"Front {token}", "back": "Back"},
                "vocab": {
                    "word": f"word-{token}",
                    "part_of_speech": "noun",
                    "meaning": "nghĩa",
                    "ipa": "",
                    "examples": [],
                },
                "question": {
                    "type": "mcq",
                    "prompt": f"2 + 2? ({token})",
                    "options": ["3", "4"],
                    "answer": "4",
                    "explanation": "Bốn",
                },
            }[kind]
        parsed = parse_content(kind, content)
        async with app.state.sessionmaker() as session:
            item = Item(
                topic_id=topic_id,
                kind=kind,
                level=level,
                content=parsed.model_dump(),
                content_hash=content_hash(kind, parsed),
                status=status,
            )
            session.add(item)
            await session.commit()
            return item

    return _make
```

- [ ] **Bước 2: Viết test cho validate, trùng lặp và catalog**

Tạo `backend/tests/test_items.py`:

```python
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def test_question_content_is_validated(client, make_user):
    await _admin(client, make_user)
    topic_id = (
        await client.post("/api/admin/topics", json={"name": "Toán"})
    ).json()["id"]
    base = {"topic_id": topic_id, "level": "easy", "kind": "question"}

    for content in (
        {
            "type": "mcq",
            "prompt": "2 + 2?",
            "options": ["4"],
            "answer": "4",
        },
        {
            "type": "mcq",
            "prompt": "2 + 2?",
            "options": ["3", "4"],
            "answer": "5",
        },
        {
            "type": "true_false",
            "prompt": "2 + 2 = 4?",
            "options": ["Đúng", "Sai", "Không rõ"],
            "answer": "Đúng",
        },
        {"type": "short_answer", "prompt": "2 + 2?", "options": ["4"], "answer": "4"},
    ):
        resp = await client.post("/api/admin/items", json={**base, "content": content})
        assert resp.status_code == 422, content

    ok = await client.post(
        "/api/admin/items",
        json={
            **base,
            "content": {
                "type": "mcq",
                "prompt": "2 + 2?",
                "options": ["3", "4"],
                "answer": "4",
            },
        },
    )
    assert ok.status_code == 201
    assert ok.json()["status"] == "draft"
    assert ok.json()["kind"] == "question"


async def test_duplicate_content_is_rejected_after_normalisation(client, make_user):
    await _admin(client, make_user)
    topic_id = (
        await client.post("/api/admin/topics", json={"name": "Anh"})
    ).json()["id"]
    other_id = (
        await client.post("/api/admin/topics", json={"name": "Khác"})
    ).json()["id"]

    def payload(topic: int, front: str):
        return {
            "topic_id": topic,
            "level": "easy",
            "kind": "flashcard",
            "content": {"front": front, "back": "nghĩa"},
        }

    first = await client.post("/api/admin/items", json=payload(topic_id, "  Hello   World "))
    assert first.status_code == 201
    assert (
        await client.post("/api/admin/items", json=payload(topic_id, "hello world"))
    ).status_code == 409
    assert (
        await client.post("/api/admin/items", json=payload(other_id, "hello world"))
    ).status_code == 201

    item_id = first.json()["id"]
    assert (
        await client.post(f"/api/admin/items/{item_id}/archive")
    ).status_code == 200
    # Archived items keep their hash: the same content must not come back.
    assert (
        await client.post("/api/admin/items", json=payload(topic_id, "HELLO WORLD"))
    ).status_code == 409


async def test_publish_and_archive_drive_the_catalog_count(client, make_user):
    await _admin(client, make_user)
    topic_id = (
        await client.post("/api/admin/topics", json={"name": "Toán"})
    ).json()["id"]
    created = await client.post(
        "/api/admin/items",
        json={
            "topic_id": topic_id,
            "level": "medium",
            "kind": "flashcard",
            "content": {"front": "một", "back": "1"},
        },
    )
    item_id = created.json()["id"]

    catalog = (await client.get("/api/topics")).json()
    assert catalog[0]["published_items"] == 0

    assert (
        await client.post(f"/api/admin/items/{item_id}/publish")
    ).status_code == 200
    assert (await client.get("/api/topics")).json()[0]["published_items"] == 1

    assert (
        await client.post(f"/api/admin/items/{item_id}/archive")
    ).status_code == 200
    assert (await client.get("/api/topics")).json()[0]["published_items"] == 0


async def test_the_catalog_requires_login(client):
    assert (await client.get("/api/topics")).status_code == 401


async def test_deleting_a_topic_requires_no_items(client, make_user):
    await _admin(client, make_user)
    empty = (
        await client.post("/api/admin/topics", json={"name": "Rỗng"})
    ).json()["id"]
    used = (
        await client.post("/api/admin/topics", json={"name": "Có item"})
    ).json()["id"]
    await client.post(
        "/api/admin/items",
        json={
            "topic_id": used,
            "level": "easy",
            "kind": "flashcard",
            "content": {"front": "a", "back": "b"},
        },
    )

    assert (await client.delete(f"/api/admin/topics/{used}")).status_code == 409
    assert (await client.delete(f"/api/admin/topics/{empty}")).status_code == 204
    assert (await client.delete("/api/admin/topics/9999")).status_code == 404
```

- [ ] **Bước 3: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_items.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL vì `app.content` và router chưa tồn tại.

- [ ] **Bước 4: Viết `app/content.py`**

```python
import hashlib
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

from app.text import fold

Level = Literal["easy", "medium", "hard", "expert"]
Kind = Literal["flashcard", "vocab", "question"]
ItemStatus = Literal["draft", "published", "archived"]


class FlashcardContent(BaseModel):
    front: str = Field(min_length=1, max_length=2000)
    back: str = Field(min_length=1, max_length=4000)


class VocabContent(BaseModel):
    word: str = Field(min_length=1, max_length=200)
    part_of_speech: str = Field(min_length=1, max_length=40)
    meaning: str = Field(min_length=1, max_length=2000)
    ipa: str = Field(default="", max_length=200)
    examples: list[str] = Field(default_factory=list, max_length=10)


class QuestionContent(BaseModel):
    type: Literal["mcq", "true_false"]
    prompt: str = Field(min_length=1, max_length=2000)
    options: list[str] = Field(min_length=2, max_length=8)
    answer: str = Field(min_length=1, max_length=2000)
    explanation: str = Field(default="", max_length=4000)

    @model_validator(mode="after")
    def _options_are_consistent(self) -> "QuestionContent":
        if self.type == "true_false" and len(self.options) != 2:
            raise ValueError("true_false questions need exactly two options")
        if len(set(self.options)) != len(self.options):
            raise ValueError("options must be unique")
        if self.answer not in self.options:
            raise ValueError("answer must be one of the options")
        return self


Content = FlashcardContent | VocabContent | QuestionContent

_SCHEMAS: dict[str, type[BaseModel]] = {
    "flashcard": FlashcardContent,
    "vocab": VocabContent,
    "question": QuestionContent,
}


def parse_content(kind: str, raw: dict[str, Any]) -> Content:
    """Validate one item's JSONB payload against its kind's schema."""
    return _SCHEMAS[kind].model_validate(raw)  # type: ignore[return-value]


def content_key(kind: str, content: Content) -> str:
    if kind == "flashcard":
        assert isinstance(content, FlashcardContent)
        return fold(content.front)
    if kind == "vocab":
        assert isinstance(content, VocabContent)
        return f"{fold(content.word)}\x1f{fold(content.part_of_speech)}"
    assert isinstance(content, QuestionContent)
    return fold(content.prompt)


def content_hash(kind: str, content: Content) -> str:
    return hashlib.sha256(f"{kind}\n{content_key(kind, content)}".encode()).hexdigest()
```

- [ ] **Bước 5: Viết model `Item`**

Tạo `backend/app/models/item.py`:

```python
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Item(Base):
    __tablename__ = "items"
    __table_args__ = (
        CheckConstraint("kind in ('flashcard', 'vocab', 'question')", name="kind"),
        CheckConstraint("level in ('easy', 'medium', 'hard', 'expert')", name="level"),
        CheckConstraint("status in ('draft', 'published', 'archived')", name="status"),
        UniqueConstraint("topic_id", "content_hash"),
        Index("ix_items_topic_status_level", "topic_id", "status", "level"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    topic_id: Mapped[int] = mapped_column(ForeignKey("topics.id", ondelete="CASCADE"))
    level: Mapped[str] = mapped_column(String(16))
    kind: Mapped[str] = mapped_column(String(16))
    content: Mapped[dict[str, Any]] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(
        String(16), default="draft", server_default="draft"
    )
    content_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
```

Cập nhật `backend/app/models/__init__.py`:

```python
from app.models.base import Base
from app.models.item import Item
from app.models.topic import Topic
from app.models.user import LoginAttempt, User, UserSession

__all__ = ["Base", "Item", "LoginAttempt", "Topic", "User", "UserSession"]
```

- [ ] **Bước 6: Viết router admin cho item**

Tạo `backend/app/admin/items.py`:

```python
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.content import (
    Content,
    ItemStatus,
    Kind,
    Level,
    content_hash,
    parse_content,
)
from app.db import get_db
from app.models import Item, Topic

router = APIRouter(
    prefix="/api/admin/items", tags=["admin"], dependencies=[Depends(require_admin)]
)


class ItemIn(BaseModel):
    topic_id: int
    level: Level
    kind: Kind
    content: dict[str, Any]


class ItemPatch(BaseModel):
    level: Level | None = None
    content: dict[str, Any] | None = None


class ItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    topic_id: int
    level: str
    kind: str
    content: dict[str, Any]
    status: str
    content_hash: str
    created_at: datetime
    updated_at: datetime


def _validated(kind: str, raw: dict[str, Any]) -> Content:
    try:
        return parse_content(kind, raw)
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail={
                "message": "Invalid content",
                "errors": [
                    {"loc": list(error["loc"]), "msg": error["msg"]}
                    for error in exc.errors()
                ],
            },
        ) from exc


async def _get_item(db: AsyncSession, item_id: int) -> Item:
    item = await db.get(Item, item_id)
    if item is None:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


@router.get("", response_model=list[ItemOut])
async def list_items(
    status: ItemStatus | None = None,
    topic_id: int | None = None,
    kind: Kind | None = None,
    level: Level | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[Item]:
    stmt = select(Item).order_by(Item.id.desc()).limit(limit).offset(offset)
    if status is not None:
        stmt = stmt.where(Item.status == status)
    if topic_id is not None:
        stmt = stmt.where(Item.topic_id == topic_id)
    if kind is not None:
        stmt = stmt.where(Item.kind == kind)
    if level is not None:
        stmt = stmt.where(Item.level == level)
    return list((await db.execute(stmt)).scalars())


@router.get("/{item_id}", response_model=ItemOut)
async def get_item(item_id: int, db: AsyncSession = Depends(get_db)) -> Item:
    return await _get_item(db, item_id)


@router.post("", response_model=ItemOut, status_code=201)
async def add_item(body: ItemIn, db: AsyncSession = Depends(get_db)) -> Item:
    if await db.get(Topic, body.topic_id) is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    parsed = _validated(body.kind, body.content)
    item = Item(
        topic_id=body.topic_id,
        level=body.level,
        kind=body.kind,
        content=parsed.model_dump(),
        content_hash=content_hash(body.kind, parsed),
    )
    db.add(item)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="This content already exists in the topic"
        ) from exc
    await db.commit()
    return item


@router.patch("/{item_id}", response_model=ItemOut)
async def patch_item(
    item_id: int, body: ItemPatch, db: AsyncSession = Depends(get_db)
) -> Item:
    item = await _get_item(db, item_id)
    if body.level is not None:
        item.level = body.level
    if body.content is not None:
        parsed = _validated(item.kind, body.content)
        item.content = parsed.model_dump()
        item.content_hash = content_hash(item.kind, parsed)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409, detail="This content already exists in the topic"
        ) from exc
    await db.commit()
    return item


@router.post("/{item_id}/publish", response_model=ItemOut)
async def publish_item(item_id: int, db: AsyncSession = Depends(get_db)) -> Item:
    item = await _get_item(db, item_id)
    item.status = "published"
    await db.commit()
    return item


@router.post("/{item_id}/archive", response_model=ItemOut)
async def archive_item(item_id: int, db: AsyncSession = Depends(get_db)) -> Item:
    item = await _get_item(db, item_id)
    item.status = "archived"
    await db.commit()
    return item
```

- [ ] **Bước 7: Thêm DELETE chủ đề có chặn item**

Sửa `backend/app/admin/topics.py`: thêm import

```python
from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, select

from app.models import Item, Topic
```

và thêm route cuối file:

```python
@router.delete("/{topic_id}", status_code=204)
async def delete_topic(topic_id: int, db: AsyncSession = Depends(get_db)) -> Response:
    topic = await db.get(Topic, topic_id)
    if topic is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    count = (
        await db.execute(
            select(func.count()).select_from(Item).where(Item.topic_id == topic_id)
        )
    ).scalar_one()
    if count:
        raise HTTPException(status_code=409, detail="Topic still has items")
    await db.delete(topic)
    await db.commit()
    return Response(status_code=204)
```

- [ ] **Bước 8: Thêm catalog người dùng**

Tạo `backend/app/user/topics.py`:

```python
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user
from app.db import get_db
from app.models import Item, Topic, User

router = APIRouter(prefix="/api", tags=["topics"])


class TopicCard(BaseModel):
    id: int
    name: str
    slug: str
    published_items: int


@router.get("/topics", response_model=list[TopicCard])
async def list_topics(
    db: AsyncSession = Depends(get_db),
    _: User = Depends(get_current_user),
) -> list[TopicCard]:
    stmt = (
        select(Topic.id, Topic.name, Topic.slug, func.count(Item.id))
        .outerjoin(Item, (Item.topic_id == Topic.id) & (Item.status == "published"))
        .group_by(Topic.id, Topic.name, Topic.slug)
        .order_by(Topic.name)
    )
    return [
        TopicCard(id=row[0], name=row[1], slug=row[2], published_items=row[3])
        for row in (await db.execute(stmt)).all()
    ]
```

- [ ] **Bước 9: Tạo migration và đăng ký router**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test \
  uv run alembic revision --autogenerate -m "items"
```

Đổi tên thành `alembic/versions/0003_items.py`, sửa `revision = "0003"`, `down_revision = "0002"`. Kỳ vọng: `op.create_table('items', ...)` có các check constraint `ck_items_kind`, `ck_items_level`, `ck_items_status`, unique `uq_items_topic_id`, index `ix_items_topic_status_level`; `downgrade()` drop bảng.

Sửa `backend/app/main.py`:

```python
from app.admin.items import router as admin_items_router
from app.user.topics import router as user_topics_router
...
    app.include_router(admin_items_router)
    app.include_router(user_topics_router)
```

- [ ] **Bước 10: Chạy test, lint và kiểm tra kiểu, phải pass**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test uv run alembic upgrade head
uv run pytest tests/test_items.py -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: 5 test pass, không lỗi lint/type.

- [ ] **Bước 11: Commit**

```bash
cd backend && uv run python -m scripts.export_openapi
cd ..
git add backend/app/content.py backend/app/models/item.py backend/app/models/__init__.py \
  backend/app/admin/items.py backend/app/admin/topics.py backend/app/user/__init__.py \
  backend/app/user/topics.py backend/app/main.py backend/tests/conftest.py \
  backend/tests/test_items.py backend/alembic/versions/0003_items.py \
  docs/architecture/openapi.json
git commit -m "feat(items): validated content, item model and admin API"
```

---

### Task 3: Hàm SRS thuần và tài liệu tham số

**Files:**
- Create: `backend/app/srs.py`
- Create: `backend/tests/test_srs.py`
- Create: `docs/architecture/srs.md`

**Interfaces:**
- Consumes: không (hàm thuần, không DB).
- Produces:
  - `app.srs.Grade` (Literal `again`/`hard`/`good`/`easy`), `SrsState` (frozen dataclass: `due_at`, `interval_days`, `ease`, `reps`, `lapses`), `new_state(now) -> SrsState`, `schedule(state, grade, now) -> SrsState`.
  - `docs/architecture/srs.md` để plan sau và admin đọc tham số.

- [ ] **Bước 1: Viết test cho các mốc SRS**

Tạo `backend/tests/test_srs.py`:

```python
from datetime import UTC, datetime, timedelta

import pytest

from app.srs import SrsState, new_state, schedule

NOW = datetime(2026, 11, 3, 12, 0, tzinfo=UTC)


def test_a_new_bad_card_has_the_documented_defaults():
    state = new_state(NOW)

    assert (state.interval_days, state.ease, state.reps, state.lapses) == (0, 2.5, 0, 0)
    assert state.due_at == NOW


def test_good_starts_at_one_then_three_days():
    first = schedule(new_state(NOW), "good", NOW)
    second = schedule(first, "good", NOW)

    assert (first.interval_days, first.reps) == (1, 1)
    assert first.due_at == NOW + timedelta(days=1)
    assert (second.interval_days, second.reps) == (3, 2)


def test_good_multiplies_by_ease_and_rounds_half_up():
    state = SrsState(due_at=NOW, interval_days=5, ease=2.5, reps=2)

    updated = schedule(state, "good", NOW)

    # 5 * 2.5 = 12.5 must round to 13, not banker's 12.
    assert updated.interval_days == 13
    assert updated.ease == 2.5
    assert updated.due_at == NOW + timedelta(days=13)


def test_easy_adds_a_day_then_a_thirty_percent_bonus():
    state = SrsState(due_at=NOW, interval_days=5, ease=2.5, reps=2)

    updated = schedule(state, "easy", NOW)

    # good interval is 13; easy takes max(13 + 1, round(13 * 1.3)) = 17.
    assert updated.interval_days == 17
    assert updated.ease == pytest.approx(2.65)
    assert updated.reps == 3


def test_again_resets_the_card_and_comes_back_in_ten_minutes():
    state = SrsState(
        due_at=NOW, interval_days=30, ease=2.5, reps=5, lapses=1
    )

    updated = schedule(state, "again", NOW)

    assert updated.due_at == NOW + timedelta(minutes=10)
    assert (updated.interval_days, updated.reps, updated.lapses) == (0, 0, 2)
    assert updated.ease == pytest.approx(2.3)


def test_hard_keeps_reps_and_clamps_ease_at_one_point_three():
    state = SrsState(due_at=NOW, interval_days=2, ease=1.35, reps=4)

    updated = schedule(state, "hard", NOW)

    assert updated.interval_days == 2
    assert updated.reps == 4
    assert updated.ease == pytest.approx(1.3)


def test_a_new_card_graded_easy_starts_at_two_days():
    updated = schedule(new_state(NOW), "easy", NOW)

    # good would be 1 day; easy takes max(2, round(1.3)) = 2.
    assert updated.interval_days == 2


def test_a_new_card_graded_hard_starts_at_one_day():
    updated = schedule(new_state(NOW), "hard", NOW)

    assert updated.interval_days == 1
    assert updated.reps == 0
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_srs.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL với `ModuleNotFoundError: No module named 'app.srs'`.

- [ ] **Bước 3: Viết `app/srs.py`**

```python
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

Grade = Literal["again", "hard", "good", "easy"]

INITIAL_EASE = 2.5
MIN_EASE = 1.3
RELEARN_DELAY = timedelta(minutes=10)


@dataclass(frozen=True)
class SrsState:
    due_at: datetime
    interval_days: int = 0
    ease: float = INITIAL_EASE
    reps: int = 0
    lapses: int = 0


def _round(value: float) -> int:
    """Round half up. Python's round() is banker's rounding: round(12.5) == 12."""
    return int(value + 0.5)


def new_state(now: datetime) -> SrsState:
    return SrsState(due_at=now)


def _later(now: datetime, interval_days: int) -> datetime:
    return now + timedelta(days=interval_days)


def schedule(state: SrsState, grade: Grade, now: datetime) -> SrsState:
    """The only place that decides when an item comes back."""
    if grade == "again":
        return SrsState(
            due_at=now + RELEARN_DELAY,
            interval_days=0,
            ease=max(MIN_EASE, state.ease - 0.2),
            reps=0,
            lapses=state.lapses + 1,
        )
    if grade == "hard":
        interval = max(1, _round(state.interval_days * 1.2))
        return SrsState(
            due_at=_later(now, interval),
            interval_days=interval,
            ease=max(MIN_EASE, state.ease - 0.15),
            reps=state.reps,
            lapses=state.lapses,
        )
    if grade == "good":
        if state.reps == 0:
            interval = 1
        elif state.reps == 1:
            interval = 3
        else:
            interval = max(1, _round(state.interval_days * state.ease))
        return SrsState(
            due_at=_later(now, interval),
            interval_days=interval,
            ease=state.ease,
            reps=state.reps + 1,
            lapses=state.lapses,
        )
    # easy: take the good interval, then add a day and a 30% bonus.
    if state.reps == 0:
        base = 1
    elif state.reps == 1:
        base = 3
    else:
        base = max(1, _round(state.interval_days * state.ease))
    interval = max(base + 1, _round(base * 1.3))
    return SrsState(
        due_at=_later(now, interval),
        interval_days=interval,
        ease=state.ease + 0.15,
        reps=state.reps + 1,
        lapses=state.lapses,
    )
```

- [ ] **Bước 4: Chạy test, phải pass**

```bash
cd backend && uv run pytest tests/test_srs.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: 8 passed.

- [ ] **Bước 5: Viết tài liệu tham số**

Tạo `docs/architecture/srs.md`:

```markdown
# SRS: cách tính lịch ôn

Hàm duy nhất quyết định lịch là `backend/app/srs.py:schedule(state, grade, now)`.
Đổi tham số ở đây, không rải logic sang router.

Trạng thái mới: `ease = 2.5`, `reps = 0`, `lapses = 0`, `interval_days = 0`, `due_at = now`.

| Lần chấm | `interval_days` | `ease` | `reps` | `lapses` | `due_at` |
|---|---|---|---|---|---|
| `again` | 0 | `max(1.3, ease - 0.2)` | 0 | +1 | `now + 10 phút` |
| `hard` | `max(1, round(interval_days * 1.2))` | `max(1.3, ease - 0.15)` | giữ | giữ | `now + interval_days` |
| `good` | `1` nếu `reps = 0`, `3` nếu `reps = 1`, còn lại `round(interval_days * ease)` | giữ | +1 | giữ | `now + interval_days` |
| `easy` | `max(g + 1, round(g * 1.3))` với `g` là interval của `good` | +0.15 | +1 | giữ | `now + interval_days` |

`round` là làm tròn nửa lên (`12.5 -> 13`), không phải banker's rounding của Python.

Câu quiz chỉ nhận `good` (đúng) hoặc `again` (sai); `hard`/`easy` chỉ dành cho thẻ.

Đổi sang FSRS sau này chỉ cần thay thân `schedule` và thêm migration cho cột mới.
```

- [ ] **Bước 6: Commit**

```bash
git add backend/app/srs.py backend/tests/test_srs.py docs/architecture/srs.md
git commit -m "feat(srs): pure scheduling function and parameters doc"
```

---

### Task 4: Trạng thái ôn, nhật ký và endpoint trả lời

**Files:**
- Create: `backend/app/clock.py`
- Create: `backend/app/models/review.py`
- Modify: `backend/app/models/__init__.py`
- Create: `backend/app/reviews.py`
- Create: `backend/app/user/study.py`
- Modify: `backend/app/main.py`
- Create: `backend/tests/test_reviews.py`
- Create: `backend/alembic/versions/0004_review_states_review_logs.py`

**Interfaces:**
- Consumes: `app.srs.schedule`, `new_state`, `SrsState`, `Grade`; `app.models.Item`; `get_current_user`.
- Produces:
  - `app.clock.utcnow() -> datetime`, `app.clock.day_start(now, tz) -> datetime`.
  - `app.models.ReviewState` (PK `user_id`, `item_id`; `due_at`, `interval_days`, `ease`, `reps`, `lapses`, `created_at`), `app.models.ReviewLog` (`id`, `user_id`, `item_id`, `grade`, `correct`, `context`, `at`).
  - `app.reviews.apply_review(db, *, user_id, item_id, grade, context, now) -> ReviewState` (không commit).
  - Router `app.user.study.router` với `POST /api/review/answer`.

- [ ] **Bước 1: Viết test cho trả lời và nhật ký**

Tạo `backend/tests/test_reviews.py`:

```python
from datetime import timedelta

from sqlalchemy import select

from app.auth.deps import utcnow
from app.models import ReviewLog, ReviewState


async def test_answering_creates_a_state_and_a_log(
    client, app, make_user, make_topic, make_item
):
    user = await make_user("alice", "correct-horse")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    await client.post("/api/auth/login", json={"username": "alice", "password": "correct-horse"})

    resp = await client.post(
        "/api/review/answer", json={"item_id": item.id, "grade": "good"}
    )

    assert resp.status_code == 200
    body = resp.json()
    assert body["item_id"] == item.id
    assert body["interval_days"] == 1 and body["reps"] == 1
    assert body["ease"] == 2.5 and body["lapses"] == 0

    async with app.state.sessionmaker() as s:
        assert isinstance(await s.get(ReviewState, (user.id, item.id)), ReviewState)
        logs = list((await s.execute(select(ReviewLog))).scalars())
    assert len(logs) == 1 and logs[0].grade == "good" and logs[0].correct is True
    assert logs[0].context == "study"


async def test_grades_accumulate_across_answers(client, make_user, make_topic, make_item):
    await make_user("alice", "correct-horse")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    await client.post("/api/auth/login", json={"username": "alice", "password": "correct-horse"})

    for grade in ("good", "good", "hard"):
        resp = await client.post(
            "/api/review/answer", json={"item_id": item.id, "grade": grade}
        )
        assert resp.status_code == 200

    body = resp.json()
    assert body["reps"] == 2
    assert body["interval_days"] == 4  # 3 * 1.2 = 3.6 -> 4
    assert body["ease"] < 2.5


async def test_a_question_only_takes_good_or_again(client, make_user, make_topic, make_item):
    await make_user("alice", "correct-horse")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, kind="question", status="published")
    await client.post("/api/auth/login", json={"username": "alice", "password": "correct-horse"})

    for grade in ("hard", "easy"):
        resp = await client.post(
            "/api/review/answer", json={"item_id": item.id, "grade": grade}
        )
        assert resp.status_code == 422

    assert (
        await client.post(
            "/api/review/answer", json={"item_id": item.id, "grade": "again"}
        )
    ).status_code == 200


async def test_draft_and_archived_items_are_not_reviewable(client, make_user, make_topic, make_item):
    await make_user("alice", "correct-horse")
    topic = await make_topic("Toán")
    draft = await make_item(topic.id)
    archived = await make_item(topic.id, kind="vocab", status="archived")
    await client.post("/api/auth/login", json={"username": "alice", "password": "correct-horse"})

    for item in (draft, archived):
        resp = await client.post(
            "/api/review/answer", json={"item_id": item.id, "grade": "good"}
        )
        assert resp.status_code == 404
    assert (
        await client.post("/api/review/answer", json={"item_id": 9999, "grade": "good"})
    ).status_code == 404


async def test_the_wrong_queue_source_is_recorded(
    client, app, make_user, make_topic, make_item
):
    await make_user("alice", "correct-horse")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    await client.post("/api/auth/login", json={"username": "alice", "password": "correct-horse"})

    await client.post(
        "/api/review/answer",
        json={"item_id": item.id, "grade": "again", "source": "wrong_queue"},
    )

    async with app.state.sessionmaker() as s:
        log = (await s.execute(select(ReviewLog))).scalar_one()
    assert log.context == "wrong_queue" and log.correct is False
    assert log.at >= utcnow() - timedelta(minutes=1)


async def test_answering_requires_login(client, make_topic, make_item):
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    resp = await client.post(
        "/api/review/answer", json={"item_id": item.id, "grade": "good"}
    )

    assert resp.status_code == 401
```


- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_reviews.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL vì `app.reviews` và model chưa tồn tại.

- [ ] **Bước 3: Viết `app/clock.py`**

```python
from datetime import UTC, datetime
from zoneinfo import ZoneInfo


def utcnow() -> datetime:
    return datetime.now(UTC)


def day_start(now: datetime, tz: ZoneInfo) -> datetime:
    """The first instant of the local day, expressed in UTC."""
    local = now.astimezone(tz)
    return local.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)
```

- [ ] **Bước 4: Viết model ôn tập**

Tạo `backend/app/models/review.py`:

```python
from datetime import datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ReviewState(Base):
    __tablename__ = "review_states"
    __table_args__ = (
        CheckConstraint("ease >= 1.3", name="ease"),
        Index("ix_review_states_user_due", "user_id", "due_at"),
    )

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), primary_key=True
    )
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    interval_days: Mapped[int] = mapped_column(default=0, server_default="0")
    ease: Mapped[float] = mapped_column(default=2.5, server_default="2.5")
    reps: Mapped[int] = mapped_column(default=0, server_default="0")
    lapses: Mapped[int] = mapped_column(default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ReviewLog(Base):
    __tablename__ = "review_logs"
    __table_args__ = (
        CheckConstraint(
            "grade in ('again', 'hard', 'good', 'easy')", name="grade"
        ),
        CheckConstraint(
            "context in ('study', 'exam', 'wrong_queue')", name="context"
        ),
        Index("ix_review_logs_user_at", "user_id", "at"),
        Index("ix_review_logs_item_at", "item_id", "at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id", ondelete="CASCADE"))
    grade: Mapped[str] = mapped_column(String(8))
    correct: Mapped[bool] = mapped_column(Boolean)
    context: Mapped[str] = mapped_column(String(16))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
```

Cập nhật `backend/app/models/__init__.py`:

```python
from app.models.base import Base
from app.models.item import Item
from app.models.review import ReviewLog, ReviewState
from app.models.topic import Topic
from app.models.user import LoginAttempt, User, UserSession

__all__ = [
    "Base",
    "Item",
    "LoginAttempt",
    "ReviewLog",
    "ReviewState",
    "Topic",
    "User",
    "UserSession",
]
```

- [ ] **Bước 5: Viết dịch vụ `apply_review`**

Tạo `backend/app/reviews.py`:

```python
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Item, ReviewLog, ReviewState
from app.srs import Grade, SrsState, new_state, schedule


async def apply_review(
    db: AsyncSession,
    *,
    user_id: int,
    item_id: int,
    grade: Grade,
    context: str,
    now: datetime,
) -> ReviewState:
    """Update one review state and append the log. The caller commits."""
    item = await db.get(Item, item_id)
    if item is None:
        raise LookupError(item_id)

    row = await db.get(ReviewState, (user_id, item_id))
    current = (
        SrsState(
            due_at=row.due_at,
            interval_days=row.interval_days,
            ease=row.ease,
            reps=row.reps,
            lapses=row.lapses,
        )
        if row is not None
        else new_state(now)
    )
    updated = schedule(current, grade, now)
    if row is None:
        row = ReviewState(
            user_id=user_id,
            item_id=item_id,
            due_at=updated.due_at,
            interval_days=updated.interval_days,
            ease=updated.ease,
            reps=updated.reps,
            lapses=updated.lapses,
        )
        db.add(row)
    else:
        row.due_at = updated.due_at
        row.interval_days = updated.interval_days
        row.ease = updated.ease
        row.reps = updated.reps
        row.lapses = updated.lapses

    db.add(
        ReviewLog(
            user_id=user_id,
            item_id=item_id,
            grade=grade,
            correct=grade != "again",
            context=context,
            at=now,
        )
    )
    return row
```

- [ ] **Bước 6: Viết router trả lời**

Tạo `backend/app/user/study.py`:

```python
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user
from app.clock import utcnow
from app.db import get_db
from app.models import Item, User
from app.reviews import apply_review
from app.srs import Grade

router = APIRouter(prefix="/api", tags=["study"])


class AnswerIn(BaseModel):
    item_id: int
    grade: Grade
    source: Literal["study", "wrong_queue"] = "study"


class ReviewStateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    item_id: int
    due_at: datetime
    interval_days: int
    ease: float
    reps: int
    lapses: int


@router.post("/review/answer", response_model=ReviewStateOut)
async def answer(
    body: AnswerIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ReviewStateOut:
    item = await db.get(Item, body.item_id)
    if item is None or item.status != "published":
        raise HTTPException(status_code=404, detail="Item not found")
    if item.kind == "question" and body.grade not in ("again", "good"):
        raise HTTPException(
            status_code=422, detail="Questions are graded good or again"
        )
    row = await apply_review(
        db,
        user_id=user.id,
        item_id=item.id,
        grade=body.grade,
        context=body.source,
        now=utcnow(),
    )
    await db.commit()
    return ReviewStateOut.model_validate(row)
```

- [ ] **Bước 7: Tạo migration và đăng ký router**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test \
  uv run alembic revision --autogenerate -m "review states and logs"
```

Đổi tên thành `alembic/versions/0004_review_states_review_logs.py`, sửa `revision = "0004"`, `down_revision = "0003"`. Kỳ vọng: hai bảng `review_states` (PK ghép `user_id`, `item_id`, index `ix_review_states_user_due`) và `review_logs` (index `ix_review_logs_user_at`, `ix_review_logs_item_at`, hai check constraint).

Sửa `backend/app/main.py`:

```python
from app.user.study import router as user_study_router
...
    app.include_router(user_study_router)
```

- [ ] **Bước 8: Chạy test, lint và kiểm tra kiểu, phải pass**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test uv run alembic upgrade head
uv run pytest tests/test_reviews.py -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: 6 test pass.

- [ ] **Bước 9: Commit**

```bash
cd backend && uv run python -m scripts.export_openapi
cd ..
git add backend/app/clock.py backend/app/models/review.py backend/app/models/__init__.py \
  backend/app/reviews.py backend/app/user/study.py backend/app/main.py \
  backend/tests/test_reviews.py backend/alembic/versions/0004_review_states_review_logs.py \
  docs/architecture/openapi.json
git commit -m "feat(reviews): review state, logs and answer endpoint"
```

---

### Task 5: Hàng đợi hôm nay, thẻ mới, câu sai và thống kê

**Files:**
- Modify: `backend/app/config.py` (thêm `app_timezone`)
- Modify: `backend/app/reviews.py` (thêm `QueueCard`, `build_queue`, `wrong_cards`, `stats`)
- Modify: `backend/app/user/study.py` (thêm 3 route GET)
- Create: `backend/tests/test_study.py`

**Interfaces:**
- Consumes: `ReviewState`, `ReviewLog`, `Item`, `Topic`, `User.daily_new_limit`, `day_start`.
- Produces:
  - `app.reviews.QueueCard` dataclass: `item: Item`, `topic_name: str`, `due_at: datetime | None`, `is_new: bool`.
  - `app.reviews.introduced_today(db, user_id, now, tz) -> int`.
  - `app.reviews.build_queue(db, *, user, now, tz, limit, topic_id=None, level=None) -> list[QueueCard]`.
  - `app.reviews.wrong_cards(db, *, user_id, now, limit) -> list[QueueCard]`.
  - `app.reviews.stats(db, *, user, now, tz) -> Stats` với `Stats` gồm `due_today`, `new_remaining`, `reviews_today`, `accuracy_7d`, `streak_days`.

- [ ] **Bước 1: Viết test cho giới hạn thẻ mới, bộ lọc và streak**

Tạo `backend/tests/test_study.py`:

```python
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import update

from app.models import ReviewLog, ReviewState, User
from app.reviews import stats
from tests.conftest import login

TZ = ZoneInfo("Asia/Ho_Chi_Minh")
NOW = datetime(2026, 11, 3, 3, 0, tzinfo=UTC)  # 10:00 in Ho Chi Minh City


async def _login(client, make_user, username="alice"):
    user = await make_user(username, "correct-horse")
    await login(client, username, "correct-horse")
    return user


async def test_queue_returns_new_cards_up_to_the_daily_limit(
    client, make_user, make_topic, make_item, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    for _ in range(3):
        await make_item(topic.id, status="published")

    async with app.state.sessionmaker() as s:
        await s.execute(
            update(User).where(User.id == user.id).values(daily_new_limit=2)
        )
        await s.commit()

    first = await client.get("/api/study/queue")
    assert first.status_code == 200
    cards = first.json()
    assert len(cards) == 2 and all(card["is_new"] for card in cards)

    for card in cards:
        await client.post(
            "/api/review/answer", json={"item_id": card["item_id"], "grade": "good"}
        )

    # Both introductions count against today's quota even though they are due
    # tomorrow; the third card must wait for a new day.
    assert (await client.get("/api/study/queue")).json() == []


async def test_queue_puts_due_cards_first_and_honours_filters(
    client, make_user, make_topic, make_item, app
):
    user = await _login(client, make_user)
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    due_math = await make_item(math.id, status="published", level="easy")
    due_english = await make_item(english.id, status="published", level="hard")
    draft = await make_item(math.id, status="draft")
    archived = await make_item(math.id, status="archived")
    async with app.state.sessionmaker() as s:
        for item in (due_math, due_english):
            s.add(
                ReviewState(
                    user_id=user.id,
                    item_id=item.id,
                    due_at=NOW - timedelta(hours=1),
                )
            )
        await s.commit()

    everything = (await client.get("/api/study/queue")).json()
    assert [card["item_id"] for card in everything] == [due_math.id, due_english.id]
    assert all(not card["is_new"] for card in everything)

    filtered = (
        await client.get("/api/study/queue", params={"topic_id": english.id})
    ).json()
    assert [card["item_id"] for card in filtered] == [due_english.id]

    by_level = (
        await client.get("/api/study/queue", params={"level": "easy"})
    ).json()
    assert [card["item_id"] for card in by_level] == [due_math.id]
    assert draft.id not in [card["item_id"] for card in everything]
    assert archived.id not in [card["item_id"] for card in everything]


async def test_wrong_queue_only_lists_due_cards_with_lapses(
    client, make_user, make_topic, make_item, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    wrong = await make_item(topic.id, status="published")
    clean = await make_item(topic.id, status="published", kind="vocab")
    async with app.state.sessionmaker() as s:
        s.add(
            ReviewState(
                user_id=user.id,
                item_id=wrong.id,
                due_at=NOW - timedelta(minutes=1),
                lapses=2,
            )
        )
        s.add(
            ReviewState(
                user_id=user.id,
                item_id=clean.id,
                due_at=NOW - timedelta(minutes=1),
                lapses=0,
            )
        )
        await s.commit()

    cards = (await client.get("/api/review/wrong")).json()

    assert [card["item_id"] for card in cards] == [wrong.id]


async def test_stats_and_streak_use_the_configured_timezone(
    client, make_user, make_topic, make_item, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    # 17:30 UTC on Nov 2 is 00:30 on Nov 3 in Ho Chi Minh City.
    boundary = datetime(2026, 11, 2, 17, 30, tzinfo=UTC)
    async with app.state.sessionmaker() as s:
        s.add(
            ReviewLog(
                user_id=user.id,
                item_id=item.id,
                grade="good",
                correct=True,
                context="study",
                at=boundary,
            )
        )
        s.add(
            ReviewLog(
                user_id=user.id,
                item_id=item.id,
                grade="again",
                correct=False,
                context="study",
                at=datetime(2026, 11, 2, 2, 0, tzinfo=UTC),
            )
        )
        s.add(
            ReviewState(
                user_id=user.id,
                item_id=item.id,
                due_at=NOW - timedelta(hours=2),
            )
        )
        await s.commit()

    async with app.state.sessionmaker() as s:
        result = await stats(
            s, user=user, now=datetime(2026, 11, 3, 4, 0, tzinfo=UTC), tz=TZ
        )

    assert result.due_today == 1
    assert result.reviews_today == 1
    assert result.accuracy_7d == 0.5
    # Nov 2 UTC 02:00 is Nov 2 local, so the streak is Nov 2 -> Nov 3 = 2 days.
    assert result.streak_days == 2


async def test_study_endpoints_require_login(client):
    for path in ("/api/study/queue", "/api/review/wrong", "/api/stats"):
        assert (await client.get(path)).status_code == 401
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_study.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL vì các route và `app.reviews.stats` chưa có.

- [ ] **Bước 3: Thêm timezone vào `Settings`**

Sửa `backend/app/config.py`:

```python
from zoneinfo import ZoneInfo
...
    app_timezone: str = "Asia/Ho_Chi_Minh"
...
    @field_validator("app_timezone")
    @classmethod
    def _known_timezone(cls, value: str) -> str:
        # ZoneInfo raises for unknown names, so a typo fails at startup
        # instead of silently shifting every due date.
        ZoneInfo(value)
        return value
```

- [ ] **Bước 4: Viết logic hàng đợi và thống kê**

Thêm vào `backend/app/reviews.py` (giữ `apply_review`; `datetime` đã import từ Task 4, chỉ thêm `timedelta`):

```python
from dataclasses import dataclass
from datetime import timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from app.clock import day_start
from app.models import Item, ReviewLog, ReviewState, Topic, User


@dataclass(frozen=True)
class QueueCard:
    item: Item
    topic_name: str
    due_at: datetime | None
    is_new: bool


@dataclass(frozen=True)
class Stats:
    due_today: int
    new_remaining: int
    reviews_today: int
    accuracy_7d: float
    streak_days: int


async def introduced_today(
    db: AsyncSession, user_id: int, now: datetime, tz: ZoneInfo
) -> int:
    """First-time states created today, whatever introduced them.

    A state created by an exam submit also counts: the item is no longer new,
    so it must not also be handed out as a new study card the same day.
    """
    start = day_start(now, tz)
    stmt = (
        select(func.count())
        .select_from(ReviewState)
        .where(ReviewState.user_id == user_id, ReviewState.created_at >= start)
    )
    return (await db.execute(stmt)).scalar_one()


async def _due_cards(
    db: AsyncSession,
    *,
    user_id: int,
    now: datetime,
    limit: int,
    topic_id: int | None,
    level: str | None,
    lapses_only: bool,
) -> list[QueueCard]:
    if limit <= 0:
        return []
    stmt = (
        select(Item, ReviewState, Topic.name)
        .join(ReviewState, ReviewState.item_id == Item.id)
        .join(Topic, Topic.id == Item.topic_id)
        .where(
            ReviewState.user_id == user_id,
            ReviewState.due_at <= now,
            Item.status == "published",
        )
        .order_by(ReviewState.due_at, Item.id)
        .limit(limit)
    )
    if topic_id is not None:
        stmt = stmt.where(Item.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(Item.level == level)
    if lapses_only:
        stmt = stmt.where(ReviewState.lapses > 0)
    rows = (await db.execute(stmt)).all()
    return [
        QueueCard(
            item=row[0],
            topic_name=row[2],
            due_at=row[1].due_at,
            is_new=False,
        )
        for row in rows
    ]


async def _new_cards(
    db: AsyncSession,
    *,
    user_id: int,
    limit: int,
    topic_id: int | None,
    level: str | None,
) -> list[QueueCard]:
    if limit <= 0:
        return []
    stmt = (
        select(Item, Topic.name)
        .join(Topic, Topic.id == Item.topic_id)
        .outerjoin(
            ReviewState,
            (ReviewState.item_id == Item.id) & (ReviewState.user_id == user_id),
        )
        .where(ReviewState.user_id.is_(None), Item.status == "published")
        .order_by(func.random())
        .limit(limit)
    )
    if topic_id is not None:
        stmt = stmt.where(Item.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(Item.level == level)
    rows = (await db.execute(stmt)).all()
    return [
        QueueCard(item=row[0], topic_name=row[1], due_at=None, is_new=True)
        for row in rows
    ]


async def build_queue(
    db: AsyncSession,
    *,
    user: User,
    now: datetime,
    tz: ZoneInfo,
    limit: int,
    topic_id: int | None = None,
    level: str | None = None,
) -> list[QueueCard]:
    due = await _due_cards(
        db,
        user_id=user.id,
        now=now,
        limit=limit,
        topic_id=topic_id,
        level=level,
        lapses_only=False,
    )
    introduced = await introduced_today(db, user.id, now, tz)
    quota = max(0, min(limit - len(due), user.daily_new_limit - introduced))
    new = await _new_cards(
        db, user_id=user.id, limit=quota, topic_id=topic_id, level=level
    )
    return due + new


async def wrong_cards(
    db: AsyncSession, *, user_id: int, now: datetime, limit: int
) -> list[QueueCard]:
    return await _due_cards(
        db,
        user_id=user_id,
        now=now,
        limit=limit,
        topic_id=None,
        level=None,
        lapses_only=True,
    )


async def stats(
    db: AsyncSession,
    *,
    user: User,
    now: datetime,
    tz: ZoneInfo,
) -> Stats:
    start = day_start(now, tz)
    due_today = (
        await db.execute(
            select(func.count())
            .select_from(ReviewState)
            .join(Item, Item.id == ReviewState.item_id)
            .where(
                ReviewState.user_id == user.id,
                ReviewState.due_at <= now,
                Item.status == "published",
            )
        )
    ).scalar_one()
    reviews_today = (
        await db.execute(
            select(func.count())
            .select_from(ReviewLog)
            .where(ReviewLog.user_id == user.id, ReviewLog.at >= start)
        )
    ).scalar_one()
    week_ago = now - timedelta(days=7)
    week_total, week_correct = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(ReviewLog.correct.is_(True)),
            ).where(ReviewLog.user_id == user.id, ReviewLog.at >= week_ago)
        )
    ).one()
    local_day = func.date(func.timezone(tz.key, ReviewLog.at))
    logged_days = set(
        (
            await db.execute(
                select(local_day)
                .where(ReviewLog.user_id == user.id)
                .distinct()
            )
        )
        .scalars()
        .all()
    )
    cursor = now.astimezone(tz).date()
    if cursor not in logged_days:
        cursor -= timedelta(days=1)
    streak = 0
    while cursor in logged_days:
        streak += 1
        cursor -= timedelta(days=1)
    introduced = await introduced_today(db, user.id, now, tz)
    return Stats(
        due_today=due_today,
        new_remaining=max(0, user.daily_new_limit - introduced),
        reviews_today=reviews_today,
        accuracy_7d=(week_correct / week_total) if week_total else 0.0,
        streak_days=streak,
    )
```

Ghi chú: `func.timezone(tz.key, ReviewLog.at)` là `timezone(text, timestamptz)` của Postgres; `func.date(...)` cho ra kiểu `date`. Không cần import `UTC` trong file này — `datetime` đã có từ Task 4, chỉ thêm `timedelta`.

- [ ] **Bước 5: Thêm ba route GET vào `app/user/study.py`**

Thêm import:

```python
from typing import Any

from fastapi import Query, Request
from zoneinfo import ZoneInfo

from app.content import Level
from app.reviews import QueueCard, build_queue, stats, wrong_cards
```

Thêm model và route:

```python
class QueueCardOut(BaseModel):
    item_id: int
    topic_id: int
    topic_name: str
    kind: str
    level: str
    content: dict[str, Any]
    is_new: bool
    due_at: datetime | None


class StatsOut(BaseModel):
    due_today: int
    new_remaining: int
    reviews_today: int
    accuracy_7d: float
    streak_days: int


def _card_out(card: QueueCard) -> QueueCardOut:
    return QueueCardOut(
        item_id=card.item.id,
        topic_id=card.item.topic_id,
        topic_name=card.topic_name,
        kind=card.item.kind,
        level=card.item.level,
        content=card.item.content,
        is_new=card.is_new,
        due_at=card.due_at,
    )


@router.get("/study/queue", response_model=list[QueueCardOut])
async def queue(
    request: Request,
    limit: int = Query(default=30, ge=1, le=100),
    topic_id: int | None = None,
    level: Level | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[QueueCardOut]:
    tz = ZoneInfo(request.app.state.settings.app_timezone)
    cards = await build_queue(
        db,
        user=user,
        now=utcnow(),
        tz=tz,
        limit=limit,
        topic_id=topic_id,
        level=level,
    )
    return [_card_out(card) for card in cards]


@router.get("/review/wrong", response_model=list[QueueCardOut])
async def wrong(
    limit: int = Query(default=30, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[QueueCardOut]:
    cards = await wrong_cards(db, user_id=user.id, now=utcnow(), limit=limit)
    return [_card_out(card) for card in cards]


@router.get("/stats", response_model=StatsOut)
async def get_stats(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> StatsOut:
    tz = ZoneInfo(request.app.state.settings.app_timezone)
    result = await stats(db, user=user, now=utcnow(), tz=tz)
    return StatsOut(**result.__dict__)
```

- [ ] **Bước 6: Chạy test, lint và kiểm tra kiểu, phải pass**

```bash
cd backend
uv run pytest tests/test_study.py -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: 5 test pass.

- [ ] **Bước 7: Commit**

```bash
cd backend && uv run python -m scripts.export_openapi
cd ..
git add backend/app/config.py backend/app/reviews.py backend/app/user/study.py \
  backend/tests/test_study.py docs/architecture/openapi.json
git commit -m "feat(study): due queue, new card limit, wrong queue and stats"
```

---
### Task 6: Dựng đề, xem trước và khóa sau publish

**Files:**
- Create: `backend/app/models/exam.py`
- Modify: `backend/app/models/__init__.py`
- Create: `backend/app/exams.py`
- Create: `backend/app/admin/exams.py`
- Modify: `backend/app/admin/items.py` (chặn sửa đáp án bị khóa)
- Modify: `backend/app/main.py`
- Create: `backend/tests/test_admin_exams.py`
- Create: `backend/alembic/versions/0005_exams_and_exam_items.py`

**Interfaces:**
- Consumes: `Item`, `Topic`, `ReviewLog`, `require_admin`, `ItemOut` từ `app.admin.items`.
- Produces:
  - `app.models.Exam` (`id`, `title`, `status`, `build_config: list[dict]`, `created_by`, `created_at`), `app.models.ExamItem` (PK `exam_id`, `item_id`; `position`).
  - `app.exams.BuildLine` (`topic_id`, `level`, `count`), `LineSelection` (`topic_id`, `level`, `requested`, `available`, `selected: list[int]`).
  - `app.exams.select_for_config(db, lines, *, prefer_weak) -> list[LineSelection]`.
  - Router `app.admin.exams.router`.

- [ ] **Bước 1: Viết test cho thiếu câu, thứ tự ưu tiên và khóa đáp án**

Tạo `backend/tests/test_admin_exams.py`:

```python
from datetime import UTC, datetime

from app.models import ReviewLog
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def _question(client, topic_id, *, level="easy", prompt="2 + 2?", answer="4"):
    created = await client.post(
        "/api/admin/items",
        json={
            "topic_id": topic_id,
            "level": level,
            "kind": "question",
            "content": {
                "type": "mcq",
                "prompt": prompt,
                "options": ["3", "4"],
                "answer": answer,
                "explanation": "vì 2 + 2 = 4",
            },
        },
    )
    item_id = created.json()["id"]
    assert (
        await client.post(f"/api/admin/items/{item_id}/publish")
    ).status_code == 200
    return item_id


def _config(topic_id, count, level="easy"):
    return {"build_config": [{"topic_id": topic_id, "level": level, "count": count}]}


async def test_preview_reports_each_line_shortage(client, make_user, make_topic):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    for prompt in ("a?", "b?"):
        await _question(client, topic.id, prompt=prompt)

    resp = await client.post(
        "/api/admin/exams/preview", json=_config(topic.id, 3)
    )

    assert resp.status_code == 200
    body = resp.json()
    line = body["lines"][0]
    assert line["requested"] == 3 and line["available"] == 2
    assert len(line["selected_ids"]) == 2
    assert len(body["items"]) == 2 and body["total"] == 2


async def test_create_refuses_to_fill_the_gap_from_elsewhere(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    await _question(client, topic.id)
    await _question(client, topic.id, level="hard", prompt="khó?")

    resp = await client.post(
        "/api/admin/exams",
        json={"title": "Thiếu câu", **_config(topic.id, 3)},
    )

    assert resp.status_code == 409
    shortage = resp.json()["detail"]["shortages"][0]
    assert shortage == {
        "topic_id": topic.id,
        "level": "easy",
        "requested": 3,
        "available": 1,
        "missing": 2,
    }


async def test_created_exam_is_a_draft_with_ordered_items(client, make_user, make_topic):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    first = await _question(client, topic.id, prompt="a?")
    second = await _question(client, topic.id, prompt="b?")

    resp = await client.post(
        "/api/admin/exams", json={"title": "Đề 1", **_config(topic.id, 2)}
    )

    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "draft"
    assert [item["id"] for item in body["items"]] == [first, second]
    listed = (await client.get("/api/admin/exams")).json()
    assert listed == [
        {"id": body["id"], "title": "Đề 1", "status": "draft", "item_count": 2}
    ]


async def test_prefer_weak_puts_most_failed_first_and_untried_last(
    client, make_user, make_topic, make_item, app
):
    user = await make_user("alice", "correct-horse")
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    worst = await _question(client, topic.id, prompt="worst?")
    middle = await _question(client, topic.id, prompt="middle?")
    untried = await _question(client, topic.id, prompt="untried?")
    async with app.state.sessionmaker() as s:
        for item_id, correct in (
            (worst, False),
            (worst, False),
            (middle, False),
            (middle, True),
            (middle, True),
        ):
            s.add(
                ReviewLog(
                    user_id=user.id,
                    item_id=item_id,
                    grade="good" if correct else "again",
                    correct=correct,
                    context="study",
                    at=datetime.now(UTC),
                )
            )
        await s.commit()

    weak = await client.post(
        "/api/admin/exams/preview",
        json={**_config(topic.id, 3), "prefer_weak": True},
    )
    assert weak.status_code == 200
    assert weak.json()["lines"][0]["selected_ids"] == [worst, middle, untried]

    random = await client.post(
        "/api/admin/exams/preview", json=_config(topic.id, 3)
    )
    assert set(random.json()["lines"][0]["selected_ids"]) == {
        worst,
        middle,
        untried,
    }


async def test_a_locked_answer_cannot_change_but_other_fields_can(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    item_id = await _question(client, topic.id)
    created = await client.post(
        "/api/admin/exams", json={"title": "Đề", **_config(topic.id, 1)}
    )
    exam_id = created.json()["id"]
    assert (
        await client.post(f"/api/admin/exams/{exam_id}/publish")
    ).status_code == 200

    locked = await client.patch(
        f"/api/admin/items/{item_id}",
        json={
            "content": {
                "type": "mcq",
                "prompt": "2 + 2?",
                "options": ["3", "4"],
                "answer": "3",
                "explanation": "vì 2 + 2 = 4",
            }
        },
    )
    assert locked.status_code == 409

    allowed = await client.patch(
        f"/api/admin/items/{item_id}",
        json={
            "content": {
                "type": "mcq",
                "prompt": "2 + 2?",
                "options": ["3", "4"],
                "answer": "4",
                "explanation": "giải thích mới",
            }
        },
    )
    assert allowed.status_code == 200
    assert allowed.json()["content"]["explanation"] == "giải thích mới"

    # Archiving the exam releases the lock.
    assert (
        await client.post(f"/api/admin/exams/{exam_id}/archive")
    ).status_code == 200
    released = await client.patch(
        f"/api/admin/items/{item_id}",
        json={
            "content": {
                "type": "mcq",
                "prompt": "2 + 2?",
                "options": ["3", "4"],
                "answer": "3",
                "explanation": "giải thích mới",
            }
        },
    )
    assert released.status_code == 200


async def test_draft_items_can_be_swapped_but_a_published_list_is_frozen(
    client, make_user, make_topic, make_item
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    first = await _question(client, topic.id, prompt="a?")
    second = await _question(client, topic.id, prompt="b?")
    flashcard = await make_item(topic.id, status="published")
    exam_id = (
        await client.post(
            "/api/admin/exams", json={"title": "Đề", **_config(topic.id, 1)}
        )
    ).json()["id"]

    assert (
        await client.patch(
            f"/api/admin/exams/{exam_id}", json={"item_ids": [flashcard.id]}
        )
    ).status_code == 422
    assert (
        await client.patch(
            f"/api/admin/exams/{exam_id}", json={"item_ids": [9999]}
        )
    ).status_code == 404
    assert (
        await client.patch(
            f"/api/admin/exams/{exam_id}", json={"item_ids": [first, first]}
        )
    ).status_code == 422
    swapped = await client.patch(
        f"/api/admin/exams/{exam_id}", json={"item_ids": [second, first]}
    )
    assert swapped.status_code == 200
    assert [item["id"] for item in swapped.json()["items"]] == [second, first]

    assert (
        await client.post(f"/api/admin/exams/{exam_id}/publish")
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/admin/exams/{exam_id}", json={"item_ids": [first]}
        )
    ).status_code == 409
    assert (
        await client.post(f"/api/admin/exams/{exam_id}/publish")
    ).status_code == 409
    assert (await client.delete(f"/api/admin/exams/{exam_id}")).status_code == 409


async def test_publish_refuses_an_item_archived_after_it_was_picked(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    item_id = await _question(client, topic.id)
    exam_id = (
        await client.post(
            "/api/admin/exams", json={"title": "Đề", **_config(topic.id, 1)}
        )
    ).json()["id"]

    archived = await client.post(f"/api/admin/items/{item_id}/archive")
    assert archived.status_code == 200

    assert (
        await client.post(f"/api/admin/exams/{exam_id}/publish")
    ).status_code == 409


async def test_regular_users_cannot_manage_exams(client, make_user):
    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")

    assert (await client.get("/api/admin/exams")).status_code == 403
    assert (
        await client.post(
            "/api/admin/exams", json={"title": "x", **_config(1, 1)}
        )
    ).status_code == 403
```


- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_admin_exams.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL vì model/router chưa tồn tại.

- [ ] **Bước 3: Viết model `Exam` và `ExamItem`**

Tạo `backend/app/models/exam.py`:

```python
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Exam(Base):
    __tablename__ = "exams"
    __table_args__ = (
        CheckConstraint("status in ('draft', 'published', 'archived')", name="status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(
        String(16), default="draft", server_default="draft"
    )
    build_config: Mapped[list[dict[str, Any]]] = mapped_column(JSONB)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ExamItem(Base):
    __tablename__ = "exam_items"
    __table_args__ = (UniqueConstraint("exam_id", "position", name="position"),)

    exam_id: Mapped[int] = mapped_column(
        ForeignKey("exams.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer)
```

Cập nhật `backend/app/models/__init__.py`:

```python
from app.models.base import Base
from app.models.exam import Exam, ExamItem
from app.models.item import Item
from app.models.review import ReviewLog, ReviewState
from app.models.topic import Topic
from app.models.user import LoginAttempt, User, UserSession

__all__ = [
    "Base",
    "Exam",
    "ExamItem",
    "Item",
    "LoginAttempt",
    "ReviewLog",
    "ReviewState",
    "Topic",
    "User",
    "UserSession",
]
```

- [ ] **Bước 4: Viết bộ chọn câu `app/exams.py`**

```python
from dataclasses import dataclass

from pydantic import BaseModel, Field
from sqlalchemy import Float, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import Level
from app.models import Item, ReviewLog


class BuildLine(BaseModel):
    topic_id: int
    level: Level
    count: int = Field(ge=1, le=200)


@dataclass(frozen=True)
class LineSelection:
    topic_id: int
    level: str
    requested: int
    available: int
    selected: list[int]


async def select_for_config(
    db: AsyncSession, lines: list[BuildLine], *, prefer_weak: bool
) -> list[LineSelection]:
    """Pick questions for every requested (topic, level) row, never borrowing."""
    selections: list[LineSelection] = []
    for line in lines:
        total = func.count(ReviewLog.id)
        wrong = func.count(ReviewLog.id).filter(ReviewLog.correct.is_(False))
        stmt = (
            select(Item.id)
            .outerjoin(ReviewLog, ReviewLog.item_id == Item.id)
            .where(
                Item.topic_id == line.topic_id,
                Item.level == line.level,
                Item.kind == "question",
                Item.status == "published",
            )
            .group_by(Item.id)
        )
        if prefer_weak:
            ratio = wrong.cast(Float) / func.nullif(total, 0)
            stmt = stmt.order_by(ratio.desc().nulls_last(), func.random())
        else:
            stmt = stmt.order_by(func.random())
        ids = list((await db.execute(stmt)).scalars())
        selections.append(
            LineSelection(
                topic_id=line.topic_id,
                level=line.level,
                requested=line.count,
                available=len(ids),
                selected=ids[: line.count],
            )
        )
    return selections
```

- [ ] **Bước 5: Viết router admin dựng đề**

Tạo `backend/app/admin/exams.py`:

```python
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.items import ItemOut
from app.auth.deps import require_admin
from app.db import get_db
from app.exams import BuildLine, LineSelection, select_for_config
from app.models import Exam, ExamItem, Item, Topic, User

router = APIRouter(
    prefix="/api/admin/exams", tags=["admin"], dependencies=[Depends(require_admin)]
)


class BuildRequest(BaseModel):
    build_config: list[BuildLine] = Field(min_length=1, max_length=50)
    prefer_weak: bool = False

    @model_validator(mode="after")
    def _unique_pairs(self) -> "BuildRequest":
        pairs = [(line.topic_id, line.level) for line in self.build_config]
        if len(set(pairs)) != len(pairs):
            raise ValueError("Each topic and level pair may appear only once")
        return self


class ExamIn(BuildRequest):
    title: str = Field(min_length=1, max_length=200)


class ExamPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    item_ids: list[int] | None = None


class ExamSummary(BaseModel):
    id: int
    title: str
    status: str
    item_count: int


class LineOut(BaseModel):
    topic_id: int
    level: str
    requested: int
    available: int
    selected_ids: list[int]


class PreviewOut(BaseModel):
    items: list[ItemOut]
    lines: list[LineOut]
    total: int


class ExamDetail(BaseModel):
    id: int
    title: str
    status: str
    build_config: list[dict[str, Any]]
    created_at: datetime
    items: list[ItemOut]


def _shortages(selections: list[LineSelection]) -> list[dict[str, Any]]:
    return [
        {
            "topic_id": selection.topic_id,
            "level": selection.level,
            "requested": selection.requested,
            "available": selection.available,
            "missing": max(0, selection.requested - selection.available),
        }
        for selection in selections
        if selection.available < selection.requested
    ]


async def _check_topics(db: AsyncSession, lines: list[BuildLine]) -> None:
    ids = {line.topic_id for line in lines}
    found = set(
        (await db.execute(select(Topic.id).where(Topic.id.in_(ids)))).scalars()
    )
    missing = sorted(ids - found)
    if missing:
        raise HTTPException(status_code=404, detail=f"Unknown topic ids: {missing}")


async def _exam_or_404(db: AsyncSession, exam_id: int) -> Exam:
    exam = await db.get(Exam, exam_id)
    if exam is None:
        raise HTTPException(status_code=404, detail="Exam not found")
    return exam


async def _exam_detail(db: AsyncSession, exam: Exam) -> ExamDetail:
    items = list(
        (
            await db.execute(
                select(Item)
                .join(ExamItem, ExamItem.item_id == Item.id)
                .where(ExamItem.exam_id == exam.id)
                .order_by(ExamItem.position)
            )
        ).scalars()
    )
    return ExamDetail(
        id=exam.id,
        title=exam.title,
        status=exam.status,
        build_config=exam.build_config,
        created_at=exam.created_at,
        items=[ItemOut.model_validate(item) for item in items],
    )


@router.get("", response_model=list[ExamSummary])
async def list_exams(
    status: str | None = None, db: AsyncSession = Depends(get_db)
) -> list[ExamSummary]:
    stmt = (
        select(Exam, func.count(ExamItem.item_id))
        .outerjoin(ExamItem, ExamItem.exam_id == Exam.id)
        .group_by(Exam.id)
        .order_by(Exam.id.desc())
    )
    if status is not None:
        stmt = stmt.where(Exam.status == status)
    return [
        ExamSummary(
            id=exam.id, title=exam.title, status=exam.status, item_count=count
        )
        for exam, count in (await db.execute(stmt)).all()
    ]


@router.post("/preview", response_model=PreviewOut)
async def preview_exam(
    body: BuildRequest, db: AsyncSession = Depends(get_db)
) -> PreviewOut:
    await _check_topics(db, body.build_config)
    selections = await select_for_config(
        db, body.build_config, prefer_weak=body.prefer_weak
    )
    ids = [item_id for selection in selections for item_id in selection.selected]
    items: list[Item] = []
    if ids:
        by_id = {
            item.id: item
            for item in (
                await db.execute(select(Item).where(Item.id.in_(ids)))
            ).scalars()
        }
        items = [by_id[item_id] for item_id in ids]
    return PreviewOut(
        items=[ItemOut.model_validate(item) for item in items],
        lines=[
            LineOut(
                topic_id=selection.topic_id,
                level=selection.level,
                requested=selection.requested,
                available=selection.available,
                selected_ids=selection.selected,
            )
            for selection in selections
        ],
        total=len(items),
    )


@router.post("", response_model=ExamDetail, status_code=201)
async def create_exam(
    body: ExamIn,
    db: AsyncSession = Depends(get_db),
    admin: User = Depends(require_admin),
) -> ExamDetail:
    await _check_topics(db, body.build_config)
    selections = await select_for_config(
        db, body.build_config, prefer_weak=body.prefer_weak
    )
    shortages = _shortages(selections)
    if shortages:
        raise HTTPException(
            status_code=409,
            detail={"message": "Not enough questions", "shortages": shortages},
        )
    exam = Exam(
        title=body.title,
        build_config=[line.model_dump() for line in body.build_config],
        created_by=admin.id,
    )
    db.add(exam)
    await db.flush()
    position = 1
    for selection in selections:
        # Chọn ngẫu nhiên nhưng vị trí cố định: preview hiển thị theo
        # selected_ids, còn đề đã tạo thì xếp theo id để test và UI ổn định.
        for item_id in sorted(selection.selected):
            db.add(
                ExamItem(exam_id=exam.id, item_id=item_id, position=position)
            )
            position += 1
    await db.commit()
    return await _exam_detail(db, exam)


@router.get("/{exam_id}", response_model=ExamDetail)
async def get_exam(exam_id: int, db: AsyncSession = Depends(get_db)) -> ExamDetail:
    return await _exam_detail(db, await _exam_or_404(db, exam_id))


@router.patch("/{exam_id}", response_model=ExamDetail)
async def patch_exam(
    exam_id: int, body: ExamPatch, db: AsyncSession = Depends(get_db)
) -> ExamDetail:
    exam = await _exam_or_404(db, exam_id)
    if body.title is not None:
        exam.title = body.title
    if body.item_ids is not None:
        if exam.status != "draft":
            raise HTTPException(
                status_code=409, detail="Only a draft exam can change its items"
            )
        ids = body.item_ids
        if not ids:
            raise HTTPException(status_code=422, detail="An exam needs an item")
        if len(set(ids)) != len(ids):
            raise HTTPException(status_code=422, detail="Duplicate item ids")
        items = list(
            (await db.execute(select(Item).where(Item.id.in_(ids)))).scalars()
        )
        if len(items) != len(ids):
            raise HTTPException(status_code=404, detail="Item not found")
        if any(item.kind != "question" for item in items):
            raise HTTPException(
                status_code=422, detail="Exams accept question items only"
            )
        if any(item.status != "published" for item in items):
            raise HTTPException(
                status_code=422, detail="Exams accept published items only"
            )
        await db.execute(delete(ExamItem).where(ExamItem.exam_id == exam.id))
        for position, item_id in enumerate(ids, start=1):
            db.add(ExamItem(exam_id=exam.id, item_id=item_id, position=position))
    await db.commit()
    return await _exam_detail(db, exam)


@router.post("/{exam_id}/publish", response_model=ExamDetail)
async def publish_exam(
    exam_id: int, db: AsyncSession = Depends(get_db)
) -> ExamDetail:
    exam = await _exam_or_404(db, exam_id)
    if exam.status != "draft":
        raise HTTPException(status_code=409, detail="Exam is not a draft")
    items = list(
        (
            await db.execute(
                select(Item)
                .join(ExamItem, ExamItem.item_id == Item.id)
                .where(ExamItem.exam_id == exam.id)
            )
        ).scalars()
    )
    if not items:
        raise HTTPException(status_code=409, detail="Exam has no items")
    # An item can be archived (or otherwise change) between picking and
    # publishing. The published list must still be made of questions.
    if any(item.kind != "question" or item.status != "published" for item in items):
        raise HTTPException(
            status_code=409,
            detail="Every exam item must still be a published question",
        )
    exam.status = "published"
    await db.commit()
    return await _exam_detail(db, exam)


@router.post("/{exam_id}/archive", response_model=ExamDetail)
async def archive_exam(
    exam_id: int, db: AsyncSession = Depends(get_db)
) -> ExamDetail:
    exam = await _exam_or_404(db, exam_id)
    if exam.status == "archived":
        raise HTTPException(status_code=409, detail="Exam is already archived")
    exam.status = "archived"
    await db.commit()
    return await _exam_detail(db, exam)


@router.delete("/{exam_id}", status_code=204)
async def delete_exam(exam_id: int, db: AsyncSession = Depends(get_db)) -> Response:
    exam = await _exam_or_404(db, exam_id)
    if exam.status != "draft":
        raise HTTPException(status_code=409, detail="Only a draft exam can be deleted")
    await db.delete(exam)
    await db.commit()
    return Response(status_code=204)
```

- [ ] **Bước 6: Chặn sửa đáp án đang bị khóa**

Sửa `backend/app/admin/items.py`. Thêm import:

```python
from sqlalchemy import func

from app.models import Exam, ExamItem
```

Thêm hàm trước `patch_item`:

```python
async def _answer_is_locked(db: AsyncSession, item: Item) -> bool:
    if item.kind != "question":
        return False
    stmt = (
        select(func.count())
        .select_from(ExamItem)
        .join(Exam, Exam.id == ExamItem.exam_id)
        .where(ExamItem.item_id == item.id, Exam.status == "published")
    )
    return (await db.execute(stmt)).scalar_one() > 0
```

Sửa thân `patch_item` — chèn kiểm tra ngay sau khi parse nội dung mới:

```python
    if body.content is not None:
        parsed = _validated(item.kind, body.content)
        new_content = parsed.model_dump()
        if (
            item.kind == "question"
            and new_content.get("answer") != item.content.get("answer")
            and await _answer_is_locked(db, item)
        ):
            raise HTTPException(
                status_code=409, detail="The answer is locked by a published exam"
            )
        item.content = new_content
        item.content_hash = content_hash(item.kind, parsed)
```

- [ ] **Bước 7: Tạo migration và đăng ký router**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test \
  uv run alembic revision --autogenerate -m "exams and exam items"
```

Đổi tên thành `alembic/versions/0005_exams_and_exam_items.py`, sửa `revision = "0005"`, `down_revision = "0004"`. Kỳ vọng: bảng `exams` và `exam_items` (PK ghép, unique `position` trong đề).

Sửa `backend/app/main.py`:

```python
from app.admin.exams import router as admin_exams_router
...
    app.include_router(admin_exams_router)
```

- [ ] **Bước 8: Chạy test, lint và kiểm tra kiểu, phải pass**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test uv run alembic upgrade head
uv run pytest tests/test_admin_exams.py -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: 8 test pass.

- [ ] **Bước 9: Commit**

```bash
cd backend && uv run python -m scripts.export_openapi
cd ..
git add backend/app/models/exam.py backend/app/models/__init__.py backend/app/exams.py \
  backend/app/admin/exams.py backend/app/admin/items.py backend/app/main.py \
  backend/tests/test_admin_exams.py \
  backend/alembic/versions/0005_exams_and_exam_items.py \
  docs/architecture/openapi.json
git commit -m "feat(exams): admin exam builder and publish lock"
```

---

### Task 7: Làm đề, lưu đáp án, nộp bài và chấm điểm

**Files:**
- Modify: `backend/app/models/exam.py` (thêm `ExamAttempt`, `AttemptAnswer`)
- Modify: `backend/app/models/__init__.py`
- Create: `backend/app/user/exams.py`
- Modify: `backend/app/main.py`
- Create: `backend/tests/test_exam_attempts.py`
- Create: `backend/alembic/versions/0006_exam_attempts_and_answers.py`

**Interfaces:**
- Consumes: `Exam`, `ExamItem`, `Item`, `apply_review`, `utcnow`, `get_current_user`.
- Produces:
  - `app.models.ExamAttempt` (`id`, `user_id`, `exam_id`, `started_at`, `submitted_at`, `score`), `app.models.AttemptAnswer` (PK `attempt_id`, `item_id`; `answer`, `correct`, `answered_at`).
  - Router `app.user.exams.router` với các route trong bảng hợp đồng API.

- [ ] **Bước 1: Viết test cho ẩn đáp án, tiếp tục attempt và chấm điểm**

Tạo `backend/tests/test_exam_attempts.py`:

```python
import asyncio
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from app.models import ReviewLog, ReviewState
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def _question(client, topic_id, *, prompt, answer):
    created = await client.post(
        "/api/admin/items",
        json={
            "topic_id": topic_id,
            "level": "easy",
            "kind": "question",
            "content": {
                "type": "mcq",
                "prompt": prompt,
                "options": ["3", "4"],
                "answer": answer,
                "explanation": "vì 2 + 2 = 4",
            },
        },
    )
    item_id = created.json()["id"]
    await client.post(f"/api/admin/items/{item_id}/publish")
    return item_id


async def _published_exam(client, make_user, make_topic):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    ids = [
        await _question(client, topic.id, prompt="một?", answer="4"),
        await _question(client, topic.id, prompt="hai?", answer="4"),
        await _question(client, topic.id, prompt="ba?", answer="3"),
    ]
    created = await client.post(
        "/api/admin/exams",
        json={
            "title": "Đề 1",
            "build_config": [{"topic_id": topic.id, "level": "easy", "count": 3}],
        },
    )
    exam_id = created.json()["id"]
    assert (
        await client.post(f"/api/admin/exams/{exam_id}/publish")
    ).status_code == 200
    return exam_id, ids


async def test_exam_detail_never_leaks_answers(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)

    resp = await client.get(f"/api/exams/{exam_id}")

    assert resp.status_code == 200
    for item in resp.json()["items"]:
        assert set(item) == {
            "item_id",
            "position",
            "topic_id",
            "level",
            "question_type",
            "prompt",
            "options",
        }
    assert "vì 2 + 2 = 4" not in resp.text


async def test_starting_an_attempt_resumes_the_unfinished_one(
    client, make_user, make_topic
):
    exam_id, _ = await _published_exam(client, make_user, make_topic)

    first = await client.post(f"/api/exams/{exam_id}/attempts")
    second = await client.post(f"/api/exams/{exam_id}/attempts")

    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json()["id"] == first.json()["id"]
    assert first.json()["submitted_at"] is None
    assert first.json()["score"] is None


async def test_answers_are_saved_without_grading(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    item = attempt["items"][0]

    saved = await client.put(
        f"/api/attempts/{attempt['id']}/answers/{item['item_id']}",
        json={"answer": "4"},
    )
    loaded = (await client.get(f"/api/attempts/{attempt['id']}")).json()

    assert saved.status_code == 204
    assert loaded["items"][0]["saved_answer"] == "4"
    assert loaded["items"][0]["correct"] is None
    assert loaded["items"][0]["answer"] is None
    assert loaded["items"][0]["explanation"] is None


async def test_submit_grades_once_and_updates_review_states(
    client, make_user, make_topic, app
):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    first, second, third = attempt["items"]
    await client.put(
        f"/api/attempts/{attempt['id']}/answers/{first['item_id']}",
        json={"answer": "4"},
    )
    await client.put(
        f"/api/attempts/{attempt['id']}/answers/{second['item_id']}",
        json={"answer": "4"},
    )

    submitted = await client.post(f"/api/attempts/{attempt['id']}/submit")

    assert submitted.status_code == 200
    body = submitted.json()
    assert body["score"] == 67
    assert body["submitted_at"] is not None
    assert [item["correct"] for item in body["items"]] == [True, True, False]
    assert body["items"][0]["answer"] == "4"
    assert body["items"][0]["explanation"] == "vì 2 + 2 = 4"
    assert body["items"][2]["saved_answer"] is None

    assert (
        await client.post(f"/api/attempts/{attempt['id']}/submit")
    ).status_code == 409
    assert (
        await client.put(
            f"/api/attempts/{attempt['id']}/answers/{first['item_id']}",
            json={"answer": "3"},
        )
    ).status_code == 409

    async with app.state.sessionmaker() as s:
        states = {
            state.item_id: state
            for state in (await s.execute(select(ReviewState))).scalars()
        }
    wrong = states[third["item_id"]]
    assert wrong.lapses == 1 and wrong.reps == 0
    assert wrong.due_at <= datetime.now(UTC) + timedelta(minutes=11)
    assert states[first["item_id"]].reps == 1
    assert states[first["item_id"]].lapses == 0


async def test_an_answer_must_be_one_of_the_options(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    item = attempt["items"][0]

    resp = await client.put(
        f"/api/attempts/{attempt['id']}/answers/{item['item_id']}",
        json={"answer": "42"},
    )

    assert resp.status_code == 422


async def test_attempts_belong_to_one_user(client, other_client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()

    await make_user("bob", "correct-horse")
    await login(other_client, "bob", "correct-horse")

    assert (await other_client.get(f"/api/attempts/{attempt['id']}")).status_code == 404
    assert (
        await other_client.post(f"/api/attempts/{attempt['id']}/submit")
    ).status_code == 404


async def test_published_exams_keep_archived_items(
    client, make_user, make_topic
):
    exam_id, ids = await _published_exam(client, make_user, make_topic)
    assert (await client.post(f"/api/admin/items/{ids[0]}/archive")).status_code == 200

    detail = await client.get(f"/api/exams/{exam_id}")

    assert [item["item_id"] for item in detail.json()["items"]] == ids


async def test_past_results_do_not_change_when_an_item_is_edited(
    client, make_user, make_topic
):
    exam_id, ids = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    item = attempt["items"][0]
    await client.put(
        f"/api/attempts/{attempt['id']}/answers/{item['item_id']}",
        json={"answer": "4"},
    )
    await client.post(f"/api/attempts/{attempt['id']}/submit")
    await client.post(f"/api/admin/exams/{exam_id}/archive")

    await client.patch(
        f"/api/admin/items/{ids[0]}",
        json={
            "content": {
                "type": "mcq",
                "prompt": "đã đổi?",
                "options": ["3", "4"],
                "answer": "3",
                "explanation": "đã đổi",
            }
        },
    )

    loaded = (await client.get(f"/api/attempts/{attempt['id']}")).json()
    assert loaded["score"] == 67
    assert loaded["items"][0]["correct"] is True
    # The result must show the answer that was graded, not the edited one.
    assert loaded["items"][0]["answer"] == "4"
    assert loaded["items"][0]["explanation"] == "vì 2 + 2 = 4"


async def test_concurrent_submit_grades_only_once(client, make_user, make_topic, app):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()

    responses = await asyncio.gather(
        client.post(f"/api/attempts/{attempt['id']}/submit"),
        client.post(f"/api/attempts/{attempt['id']}/submit"),
    )

    assert sorted(response.status_code for response in responses) == [200, 409]
    async with app.state.sessionmaker() as session:
        logs = (
            await session.execute(select(func.count()).select_from(ReviewLog))
        ).scalar_one()
    assert logs == len(attempt["items"])


async def test_only_published_exams_are_visible(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)

    assert [exam["id"] for exam in (await client.get("/api/exams")).json()] == [
        exam_id
    ]
    await client.post(f"/api/admin/exams/{exam_id}/archive")

    assert (await client.get("/api/exams")).json() == []
    assert (await client.get(f"/api/exams/{exam_id}")).status_code == 404
```

- [ ] **Bước 2: Chạy, phải fail**

```bash
cd backend && uv run pytest tests/test_exam_attempts.py -q --no-header -p no:cacheprovider
```

Kỳ vọng: FAIL vì route và model attempt chưa có.

- [ ] **Bước 3: Thêm model attempt**

Thêm vào cuối `backend/app/models/exam.py`:

```python
class ExamAttempt(Base):
    __tablename__ = "exam_attempts"
    __table_args__ = (
        Index("ix_exam_attempts_user_exam", "user_id", "exam_id"),
        # At most one unfinished attempt per user and exam, enforced by the DB
        # so two concurrent POST /attempts cannot both insert.
        Index(
            "uq_exam_attempts_open",
            "user_id",
            "exam_id",
            unique=True,
            postgresql_where=text("submitted_at IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    exam_id: Mapped[int] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"))
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    submitted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    score: Mapped[int | None] = mapped_column(Integer, nullable=True)


class AttemptAnswer(Base):
    __tablename__ = "attempt_answers"

    attempt_id: Mapped[int] = mapped_column(
        ForeignKey("exam_attempts.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), primary_key=True
    )
    answer: Mapped[str | None] = mapped_column(JSONB, nullable=True)
    correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Copied from the item at submit time. Serving the live item would let a
    # later edit rewrite an old attempt's displayed answer.
    answer_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    explanation_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    answered_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
```

Cần thêm `Boolean`, `Index`, `Text`, `text` vào import của file (`from sqlalchemy import ...`).

Cập nhật `__all__` trong `backend/app/models/__init__.py`:

```python
from app.models.exam import AttemptAnswer, Exam, ExamAttempt, ExamItem
...
__all__ = [
    "AttemptAnswer",
    "Base",
    "Exam",
    "ExamAttempt",
    "ExamItem",
    "Item",
    "LoginAttempt",
    "ReviewLog",
    "ReviewState",
    "Topic",
    "User",
    "UserSession",
]
```

- [ ] **Bước 4: Viết router người dùng cho đề**

Tạo `backend/app/user/exams.py`:

```python
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user
from app.clock import utcnow
from app.db import get_db
from app.models import (
    AttemptAnswer,
    Exam,
    ExamAttempt,
    ExamItem,
    Item,
    User,
)
from app.reviews import apply_review

router = APIRouter(prefix="/api", tags=["exams"])


class ExamSummary(BaseModel):
    id: int
    title: str
    item_count: int


class PublicItem(BaseModel):
    item_id: int
    position: int
    topic_id: int
    level: str
    question_type: str
    prompt: str
    options: list[str]


class ExamDetail(BaseModel):
    id: int
    title: str
    items: list[PublicItem]


class AttemptItem(PublicItem):
    saved_answer: str | None
    correct: bool | None
    answer: str | None
    explanation: str | None


class AttemptOut(BaseModel):
    id: int
    exam_id: int
    submitted_at: datetime | None
    score: int | None
    items: list[AttemptItem]


class AnswerIn(BaseModel):
    answer: str = Field(max_length=2000)


def _public_item(item: Item, position: int) -> PublicItem:
    content: dict[str, Any] = item.content
    return PublicItem(
        item_id=item.id,
        position=position,
        topic_id=item.topic_id,
        level=item.level,
        question_type=content["type"],
        prompt=content["prompt"],
        options=content["options"],
    )


async def _published_exam(db: AsyncSession, exam_id: int) -> Exam:
    exam = await db.get(Exam, exam_id)
    if exam is None or exam.status != "published":
        raise HTTPException(status_code=404, detail="Exam not found")
    return exam


async def _own_attempt(
    db: AsyncSession, attempt_id: int, user_id: int, *, lock: bool = False
) -> ExamAttempt:
    stmt = select(ExamAttempt).where(ExamAttempt.id == attempt_id)
    if lock:
        # Serialises concurrent submit/save requests for the same attempt.
        stmt = stmt.with_for_update()
    attempt = (await db.execute(stmt)).scalar_one_or_none()
    if attempt is None or attempt.user_id != user_id:
        raise HTTPException(status_code=404, detail="Attempt not found")
    return attempt


async def _attempt_out(db: AsyncSession, attempt: ExamAttempt) -> AttemptOut:
    rows = (
        await db.execute(
            select(ExamItem.position, Item)
            .join(Item, Item.id == ExamItem.item_id)
            .where(ExamItem.exam_id == attempt.exam_id)
            .order_by(ExamItem.position)
        )
    ).all()
    answers = {
        answer.item_id: answer
        for answer in (
            await db.execute(
                select(AttemptAnswer).where(AttemptAnswer.attempt_id == attempt.id)
            )
        ).scalars()
    }
    submitted = attempt.submitted_at is not None
    items: list[AttemptItem] = []
    for position, item in rows:
        public = _public_item(item, position)
        saved = answers.get(item.id)
        items.append(
            AttemptItem(
                **public.model_dump(),
                saved_answer=saved.answer if saved is not None else None,
                correct=saved.correct if submitted and saved is not None else None,
                # Snapshot written at submit time, not the live item: editing
                # an item later must not rewrite an old attempt's result.
                answer=saved.answer_text if submitted and saved is not None else None,
                explanation=(
                    saved.explanation_text if submitted and saved is not None else None
                ),
            )
        )
    return AttemptOut(
        id=attempt.id,
        exam_id=attempt.exam_id,
        submitted_at=attempt.submitted_at,
        score=attempt.score,
        items=items,
    )


@router.get("/exams", response_model=list[ExamSummary])
async def list_exams(
    user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[ExamSummary]:
    stmt = (
        select(Exam, func.count(ExamItem.item_id))
        .outerjoin(ExamItem, ExamItem.exam_id == Exam.id)
        .where(Exam.status == "published")
        .group_by(Exam.id)
        .order_by(Exam.id)
    )
    return [
        ExamSummary(id=exam.id, title=exam.title, item_count=count)
        for exam, count in (await db.execute(stmt)).all()
    ]


@router.get("/exams/{exam_id}", response_model=ExamDetail)
async def get_exam(
    exam_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ExamDetail:
    exam = await _published_exam(db, exam_id)
    rows = (
        await db.execute(
            select(ExamItem.position, Item)
            .join(Item, Item.id == ExamItem.item_id)
            .where(ExamItem.exam_id == exam.id)
            .order_by(ExamItem.position)
        )
    ).all()
    return ExamDetail(
        id=exam.id,
        title=exam.title,
        items=[_public_item(item, position) for position, item in rows],
    )


@router.post("/exams/{exam_id}/attempts", response_model=AttemptOut, status_code=201)
async def start_attempt(
    exam_id: int,
    response: Response,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    user_id = user.id
    exam = await _published_exam(db, exam_id)
    existing = (
        await db.execute(
            select(ExamAttempt)
            .where(
                ExamAttempt.user_id == user_id,
                ExamAttempt.exam_id == exam.id,
                ExamAttempt.submitted_at.is_(None),
            )
            .order_by(ExamAttempt.id.desc())
        )
    ).scalars().first()
    if existing is not None:
        response.status_code = 200
        return await _attempt_out(db, existing)
    attempt = ExamAttempt(user_id=user_id, exam_id=exam.id)
    db.add(attempt)
    try:
        await db.commit()
    except IntegrityError:
        # Two requests opened an attempt at the same time. The partial unique
        # index `uq_exam_attempts_open` lets exactly one win; return its row.
        await db.rollback()
        winner = (
            await db.execute(
                select(ExamAttempt).where(
                    ExamAttempt.user_id == user_id,
                    ExamAttempt.exam_id == exam_id,
                    ExamAttempt.submitted_at.is_(None),
                )
            )
        ).scalars().first()
        if winner is None:
            raise HTTPException(status_code=409, detail="Attempt already submitted")
        response.status_code = 200
        return await _attempt_out(db, winner)
    return await _attempt_out(db, attempt)


@router.get("/attempts/{attempt_id}", response_model=AttemptOut)
async def get_attempt(
    attempt_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    return await _attempt_out(db, await _own_attempt(db, attempt_id, user.id))


@router.put("/attempts/{attempt_id}/answers/{item_id}", status_code=204)
async def save_answer(
    attempt_id: int,
    item_id: int,
    body: AnswerIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    attempt = await _own_attempt(db, attempt_id, user.id, lock=True)
    if attempt.submitted_at is not None:
        raise HTTPException(status_code=409, detail="Attempt already submitted")
    belongs = (
        await db.execute(
            select(ExamItem).where(
                ExamItem.exam_id == attempt.exam_id,
                ExamItem.item_id == item_id,
            )
        )
    ).scalar_one_or_none()
    if belongs is None:
        raise HTTPException(status_code=404, detail="Item not in this exam")
    item = await db.get(Item, item_id)
    if body.answer not in item.content.get("options", []):
        raise HTTPException(status_code=422, detail="Answer must be an option")
    row = await db.get(AttemptAnswer, (attempt.id, item_id))
    now = utcnow()
    if row is None:
        db.add(
            AttemptAnswer(
                attempt_id=attempt.id,
                item_id=item_id,
                answer=body.answer,
                answered_at=now,
            )
        )
    else:
        row.answer = body.answer
        row.answered_at = now
    await db.commit()
    return Response(status_code=204)


@router.post("/attempts/{attempt_id}/submit", response_model=AttemptOut)
async def submit_attempt(
    attempt_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    attempt = await _own_attempt(db, attempt_id, user.id, lock=True)
    if attempt.submitted_at is not None:
        raise HTTPException(status_code=409, detail="Attempt already submitted")
    items = list(
        (
            await db.execute(
                select(Item)
                .join(ExamItem, ExamItem.item_id == Item.id)
                .where(ExamItem.exam_id == attempt.exam_id)
            )
        ).scalars()
    )
    answers = {
        answer.item_id: answer
        for answer in (
            await db.execute(
                select(AttemptAnswer).where(AttemptAnswer.attempt_id == attempt.id)
            )
        ).scalars()
    }
    now = utcnow()
    correct_count = 0
    for item in items:
        row = answers.get(item.id)
        correct = row is not None and row.answer == item.content.get("answer")
        if correct:
            correct_count += 1
        if row is None:
            db.add(
                AttemptAnswer(
                    attempt_id=attempt.id,
                    item_id=item.id,
                    answer=None,
                    correct=correct,
                    answer_text=item.content.get("answer"),
                    explanation_text=item.content.get("explanation", ""),
                    answered_at=now,
                )
            )
        else:
            row.correct = correct
            row.answer_text = item.content.get("answer")
            row.explanation_text = item.content.get("explanation", "")
        await apply_review(
            db,
            user_id=user.id,
            item_id=item.id,
            grade="good" if correct else "again",
            context="exam",
            now=now,
        )
    attempt.submitted_at = now
    attempt.score = int(100 * correct_count / len(items) + 0.5) if items else 0
    await db.commit()
    return await _attempt_out(db, attempt)
```

- [ ] **Bước 5: Tạo migration và đăng ký router**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test \
  uv run alembic revision --autogenerate -m "exam attempts and answers"
```

Đổi tên thành `alembic/versions/0006_exam_attempts_and_answers.py`, sửa `revision = "0006"`, `down_revision = "0005"`. Kỳ vọng: bảng `exam_attempts` (index `ix_exam_attempts_user_exam`, unique index bộ phận `uq_exam_attempts_open` với `postgresql_where=sa.text('submitted_at IS NULL')`) và `attempt_answers` (PK ghép, thêm cột `answer_text`, `explanation_text` kiểu `sa.Text()` nullable).

Sửa `backend/app/main.py`:

```python
from app.user.exams import router as user_exams_router
...
    app.include_router(user_exams_router)
```

- [ ] **Bước 6: Chạy test, lint và kiểm tra kiểu, phải pass**

```bash
cd backend
QUIZZ_DATABASE_URL=postgresql+psycopg://quizz:test@127.0.0.1:55432/quizz_test uv run alembic upgrade head
uv run pytest tests/test_exam_attempts.py -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
```

Kỳ vọng: 10 test pass.

- [ ] **Bước 7: Commit**

```bash
cd backend && uv run python -m scripts.export_openapi
cd ..
git add backend/app/models/exam.py backend/app/models/__init__.py \
  backend/app/user/exams.py backend/app/main.py backend/tests/test_exam_attempts.py \
  backend/alembic/versions/0006_exam_attempts_and_answers.py \
  docs/architecture/openapi.json
git commit -m "feat(exams): user attempts, grading and review updates"
```

---

### Task 8: Hợp đồng API, tài liệu và kiểm tra cuối

**Files:**
- Modify: `docs/README.md` (mục lục)
- Modify: `docs/architecture/openapi.json` (sinh bằng script, không sửa tay)

**Interfaces:**
- Consumes: toàn bộ route của plan này.
- Produces: hợp đồng OpenAPI mới cho plan 4; mục lục `docs/` trỏ tới spec, plans và `srs.md`.

- [ ] **Bước 1: Xuất hợp đồng API**

```bash
cd backend && uv run python -m scripts.export_openapi
```

Kỳ vọng: `wrote .../docs/architecture/openapi.json`. File có thêm các path: `/api/admin/topics`, `/api/admin/topics/{topic_id}`, `/api/admin/items`, `/api/admin/items/{item_id}`, `/api/admin/items/{item_id}/publish`, `/api/admin/items/{item_id}/archive`, `/api/admin/exams`, `/api/admin/exams/preview`, `/api/admin/exams/{exam_id}`, `/api/admin/exams/{exam_id}/publish`, `/api/admin/exams/{exam_id}/archive`, `/api/topics`, `/api/study/queue`, `/api/review/answer`, `/api/review/wrong`, `/api/stats`, `/api/exams`, `/api/exams/{exam_id}`, `/api/exams/{exam_id}/attempts`, `/api/attempts/{attempt_id}`, `/api/attempts/{attempt_id}/answers/{item_id}`, `/api/attempts/{attempt_id}/submit`.

- [ ] **Bước 2: Cập nhật mục lục tài liệu**

Sửa `docs/README.md`, thay phần "Mục lục" bằng:

```markdown
## Mục lục

- [Triển khai](architecture/deploy.md)
- [SRS](architecture/srs.md)
- [Design spec](specs/2026-11-02-quizzes-and-flashcards-design.md)
- [Plan 1: nền tảng backend](plans/2026-11-02-foundation-backend.md)
- [Plan 2: chủ đề, item, SRS, ôn tập, đề](plans/2026-11-03-topics-items-srs-exams.md)
- [Plan 3: pipeline nội dung AI](plans/2026-11-03-ai-content-pipeline.md)
- [Plan 4: SPA React và PWA](plans/2026-11-03-spa-pwa-frontend.md)
```

- [ ] **Bước 3: Chạy toàn bộ kiểm tra và pre-commit**

```bash
cd backend
uv run pytest -q --no-header -p no:cacheprovider
uv run ruff check . && uv run ruff format --check . && uv run mypy
cd ..
uv run --project backend pre-commit run --all-files
```

Kỳ vọng: toàn bộ test pass (36 test của plan 1 + test mới), bốn hook `Passed`.

- [ ] **Bước 4: Commit**

```bash
git add docs/README.md docs/architecture/openapi.json
git commit -m "docs(api): plan 2 contract and documentation links"
```

---

## Kiểm tra cuối của plan

Sau Task 8, các điều sau phải đúng:

- `cd backend && uv run pytest -q` pass trên Postgres thật, gồm các test mới của plan này.
- `alembic upgrade head` từ database trống chạy hết `0001`..`0006`; `alembic check` không báo thiếu migration.
- `POST /api/admin/items` với nội dung sai `kind` trả 422; trùng nội dung đã chuẩn hóa trong cùng chủ đề trả 409.
- `GET /api/study/queue` không trả quá `daily_new_limit` thẻ **mới** trong một ngày địa phương, và không trả item `draft`/`archived`.
- Đề đã publish không lộ `answer`/`explanation` trước khi nộp; nộp hai lần trả 409; điểm và `review_states` chỉ được ghi một lần.
- Sửa `answer` của câu trong đề publish trả 409; sửa `explanation` trả 200.
- `docs/architecture/openapi.json` khớp code; hook `openapi-contract` chặn commit khi lệch.

Bàn giao cho plan 3: bảng `items` chưa có `source_id`; plan 3 thêm cột này cùng `sources`/`generation_jobs` trong migration `0007`. `Item.status` mặc định `draft` là đúng chốt duyệt của pipeline AI.

Bàn giao cho plan 4: dùng đúng hợp đồng API ở trên. `QueueCard.due_at` là `null` cho thẻ mới; `AttemptItem.correct`/`answer`/`explanation` là `null` trước khi nộp; `ExamDetail` của admin trả `content` đầy đủ để màn duyệt sửa được.
