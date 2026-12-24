# Bước 2: Confidence + Blind Spots — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Người học chọn độ tự tin (4 mức) trước khi xem đáp án ở mọi lượt ôn; server lưu `review_logs.confidence` và trả `GET /api/insights/knowledge` (độ chính xác/độ tự tin/nhận định theo chủ đề + Blind Spots theo câu hỏi, cửa sổ 30 ngày); trang `/stats` được thay bằng `/insights` (tab "Kiến thức").

**Architecture:** Thêm cột `confidence` (smallint NULL, check 1..4) vào `review_logs` bằng migration `0010`; `apply_review` nhận keyword `confidence` (study/wrong_queue bắt buộc ở API, exam truyền `None`). `backend/app/insights.py` giữ hằng số, hàm thuần `assess` và truy vấn `knowledge`; router mỏng `backend/app/user/insights.py`. Frontend thêm `lib/confidence.ts` + `ConfidencePicker`; `StudyCard` khoá lật/chọn đáp án tới khi có confidence và `StudySession` gửi kèm khi trả lời. Biểu đồ hoạt động của `Stats.tsx` chuyển nguyên vào `Insights.tsx`.

**Tech Stack:** FastAPI, SQLAlchemy 2 async, Alembic, PostgreSQL, pytest (Postgres thật), React 19, TanStack Query, Tailwind 4, Vitest, Playwright, openapi-typescript.

**Spec:** `docs/specs/2026-12-23-personal-knowledge-trainer-design.md` (mục 2 dòng "Độ tự tin", 4.5 `confidence`, 8, 11 Insights, 14 bước 2). Hợp đồng tên: `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` mục "Sau bước 2". Plan này giả định bước 1 ([`2026-12-23-fsrs-scheduler.md`](2026-12-23-fsrs-scheduler.md)) đã xong đúng hợp đồng.

## Global Constraints

- Độ tự tin: `1` Không biết, `2` Đoán, `3` Khá chắc chắn, `4` Hoàn toàn chắc chắn. DB: `smallint NULL`, check `confidence between 1 and 4` (tên constraint `confidence`, tên đầy đủ `ck_review_logs_confidence`). NULL cho log cũ và log của đề kiểm tra.
- `POST /api/review/answer` body `{item_id, grade, source, confidence}`; `confidence` bắt buộc cho `source` `study` và `wrong_queue` (thiếu hoặc ngoài 1..4 → 422). Đề kiểm tra chưa hỏi độ tự tin: `apply_review(..., confidence=None)`.
- Confidence không ảnh hưởng lịch FSRS (`schedule()` giữ nguyên).
- `INSIGHTS_WINDOW_DAYS = 30`, `BLIND_SPOT_MIN_CONFIDENCE = 3`, `CONFIDENCE_INDEX = {1: 0, 2: 35, 3: 70, 4: 95}`, `ACCURACY_SOLID = 0.75`, `CONFIDENCE_SOLID = 70`.
- Luật `assess` (đúng như spec mục 8): accuracy ≥ 75% và confidence_index ≥ 70 → "Tương đối vững"; accuracy ≥ 75% và index < 70 → "Thiếu tự tin"; accuracy < 75% và index ≥ 70 → "Có dấu hiệu hiểu sai"; còn lại "Cần củng cố"; không có attempt (accuracy/index là `None`) → "Đang học".
- Accuracy/confidence_index chỉ tính attempt trong cửa sổ có `confidence IS NOT NULL`. Blind spot = attempt trong cửa sổ có `confidence >= 3` và `correct = false`, nhóm theo câu hỏi (bước 3 mới nhóm theo concept).
- Phím tắt: nhóm chấm Lại/Khó/Được/Dễ đã dùng `1`–`4` (`web/src/lib/grades.ts`). Độ tự tin dùng `A`/`S`/`D`/`F` (không phân biệt hoa thường) tương ứng mức 1/2/3/4; hai nhóm không bao giờ hiện cùng lúc vì nhóm chấm chỉ xuất hiện sau khi đã chọn độ tự tin và lật thẻ.
- Route `/stats` bị xoá (không redirect, không alias); `GET /api/stats` và `GET /api/stats/series` giữ nguyên (Today, header và `Insights` còn dùng).
- Migration không import `app.*`. Backup (`deploy/backup`) trước khi upgrade DB thật.
- API đổi → `make openapi && pnpm --dir web run gen:api` và commit `docs/architecture/openapi.json` + `web/src/api/schema.d.ts` cùng commit thay đổi hành vi; `web/scripts/check-contract.mjs` (`REQUIRED`) cập nhật khi thêm route.

## Review Focus

1. Tab/PWA cũ còn chạy JS trước deploy gửi `POST /api/review/answer` không có `confidence`: server phải trả 422, không lưu NULL âm thầm làm lệch thống kê. Test ở Task 1 (`test_answering_without_a_valid_confidence_is_rejected`).
2. Nộp đề kiểm tra không hỏi độ tự tin: không được 422, và log `exam` phải có `confidence = NULL`. Test ở Task 1 (`test_exam_submit_logs_have_no_confidence`).
3. Log cũ (trước migration, `confidence` NULL) không được kéo thấp độ chính xác của chủ đề (mẫu số chỉ gồm attempt có confidence). Test ở Task 1 (`test_confidence_migration_keeps_old_logs_with_null`) và Task 2 (`test_attempts_without_confidence_are_left_out_of_accuracy`).
4. Biên cửa sổ 30 ngày: attempt cách đây 30 ngày + 1 phút bị loại, 30 ngày − 1 phút được tính, cả ở accuracy lẫn blind spot. Test ở Task 2 (`test_the_window_is_thirty_days`).
5. Độ tự tin của thẻ trước không được mang sang thẻ sau (state còn sót làm người học bỏ qua bước chọn): thẻ kế tiếp phải hiện lại bộ chọn và khoá nút lật. Test e2e ở Task 3 (`flashcards ask for confidence before every reveal`).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `backend/alembic/versions/0010_review_log_confidence.py` | Thêm cột `confidence` + check |
| `backend/app/models/review.py` | `ReviewLog.confidence` |
| `backend/app/srs.py` | Thêm `Confidence = Literal[1, 2, 3, 4]` |
| `backend/app/reviews.py` | `apply_review(..., confidence)` ghi vào log |
| `backend/app/user/study.py` | `AnswerIn.confidence` bắt buộc |
| `backend/app/user/exams.py` | Nộp đề truyền `confidence=None` |
| `backend/app/content.py`, `backend/app/dedupe.py` | `item_title` dùng chung (chuyển từ `dedupe._title`) |
| `backend/app/insights.py` | Hằng số, `assess`, `knowledge()` |
| `backend/app/user/insights.py`, `backend/app/main.py` | `GET /api/insights/knowledge`, mount router |
| `backend/tests/test_reviews.py`, `test_study.py`, `test_exam_attempts.py`, `test_migrations.py`, `test_insights.py` | Cập nhật + test mới |
| `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`, `web/scripts/check-contract.mjs` | Hợp đồng API |
| `web/src/lib/confidence.ts` (+ test), `web/src/lib/insights.ts` (+ test) | Logic thuần của picker và trang Kiến thức |
| `web/src/components/ConfidencePicker.tsx` | 4 nút + phím A/S/D/F |
| `web/src/components/StudyCard.tsx`, `StudySession.tsx`, `app/SessionSummary.tsx` | Chặn lật tới khi có confidence, gửi kèm answer |
| `web/src/api/types.ts`, `web/src/api/endpoints.ts` | Kiểu + `userApi.insights`, `qk.insights` |
| `web/src/pages/user/Insights.tsx` (từ `Stats.tsx`), `web/src/routes.tsx`, `web/src/components/app/TabBar.tsx` | Trang Kiến thức, route, tab |
| `web/e2e/study.spec.ts`, `web/e2e/insights.spec.ts` | E2E |
| `docs/architecture/srs.md`, `docs/architecture/frontend.md`, `docs/huong-dan-su-dung.md`, `docs/README.md`, `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` | Docs, trạng thái bước |

---

### Task 1: Cột `confidence`, `apply_review`, `POST /api/review/answer`

**Files:**
- Create: `backend/alembic/versions/0010_review_log_confidence.py`
- Modify: `backend/app/models/review.py` (class `ReviewLog`, import `SmallInteger`)
- Modify: `backend/app/srs.py` (thêm `Confidence`)
- Modify: `backend/app/reviews.py` (`apply_review`, khối `db.add(ReviewLog(...))`)
- Modify: `backend/app/user/study.py:20-24` (`AnswerIn`), `:50-57` (gọi `apply_review`)
- Modify: `backend/app/user/exams.py` (`submit_attempt`, lời gọi `apply_review` quanh dòng 373)
- Modify (sinh lại): `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`
- Test: `backend/tests/test_reviews.py` (viết lại), `backend/tests/test_study.py:41`, `backend/tests/test_exam_attempts.py` (thêm test), `backend/tests/test_migrations.py` (thêm test)

**Interfaces:**
- Consumes (từ bước 1): `apply_review(db, *, user_id, item_id, grade, context, now) -> ReviewState`, `Grade` trong `app/srs.py`.
- Produces (Task 2 và 3 dùng):
  - `ReviewLog.confidence: Mapped[int | None]`
  - `Confidence = Literal[1, 2, 3, 4]` trong `backend/app/srs.py`
  - `apply_review(db, *, user_id: int, item_id: int, grade: Grade, context: str, now: datetime, confidence: int | None) -> ReviewState`
  - `POST /api/review/answer` body `{item_id: int, grade: Grade, source: "study" | "wrong_queue" = "study", confidence: 1 | 2 | 3 | 4}`.

- [ ] **Step 1: Viết lại `backend/tests/test_reviews.py`** (thay toàn bộ; giữ các assert của bước 1 và thêm `confidence` vào mọi body)

```python
import asyncio
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.auth.deps import utcnow
from app.models import ReviewLog, ReviewState


def _body(item_id: int, grade: str, **extra):
    return {"item_id": item_id, "grade": grade, "confidence": 3, **extra}


async def _login(client, make_user):
    user = await make_user("alice", "correct-horse")
    await client.post(
        "/api/auth/login", json={"username": "alice", "password": "correct-horse"}
    )
    return user


async def test_answering_creates_a_state_and_a_log(
    client, app, make_user, make_topic, make_item
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    resp = await client.post("/api/review/answer", json=_body(item.id, "good"))

    assert resp.status_code == 200
    body = resp.json()
    assert body["item_id"] == item.id
    assert body["state"] == 2 and body["reps"] == 1 and body["lapses"] == 0
    assert body["last_review"] is not None and body["stability"] > 0

    async with app.state.sessionmaker() as s:
        assert isinstance(await s.get(ReviewState, (user.id, item.id)), ReviewState)
        logs = list((await s.execute(select(ReviewLog))).scalars())
    assert len(logs) == 1 and logs[0].grade == "good" and logs[0].correct is True
    assert logs[0].context == "study"


async def test_confidence_is_stored_with_the_log(
    client, app, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    resp = await client.post(
        "/api/review/answer", json=_body(item.id, "again", confidence=4)
    )

    assert resp.status_code == 200
    async with app.state.sessionmaker() as s:
        log = (await s.execute(select(ReviewLog))).scalar_one()
    assert log.confidence == 4 and log.correct is False


@pytest.mark.parametrize("confidence", [None, 0, 5, "3", "high"])
async def test_answering_without_a_valid_confidence_is_rejected(
    client, app, make_user, make_topic, make_item, confidence
):
    # A tab still running the pre-deploy JS posts without confidence; storing
    # NULL silently would skew every topic's accuracy. Reject it instead.
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    body = {"item_id": item.id, "grade": "good"}
    if confidence is not None:
        body["confidence"] = confidence

    resp = await client.post("/api/review/answer", json=body)

    assert resp.status_code == 422
    async with app.state.sessionmaker() as s:
        assert (await s.execute(select(ReviewLog))).first() is None
        assert (await s.execute(select(ReviewState))).first() is None


async def test_grades_accumulate_across_answers(
    client, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    for grade in ("good", "good", "hard"):
        resp = await client.post("/api/review/answer", json=_body(item.id, grade))
        assert resp.status_code == 200

    body = resp.json()
    # Every review counts, including the hard one; none was a lapse.
    assert body["reps"] == 3 and body["lapses"] == 0
    assert body["state"] == 2


async def test_a_question_only_takes_good_or_again(
    client, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, kind="question", status="published")

    for grade in ("hard", "easy"):
        resp = await client.post("/api/review/answer", json=_body(item.id, grade))
        assert resp.status_code == 422

    assert (
        await client.post("/api/review/answer", json=_body(item.id, "again"))
    ).status_code == 200


async def test_draft_and_archived_items_are_not_reviewable(
    client, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    draft = await make_item(topic.id)
    archived = await make_item(topic.id, kind="vocab", status="archived")

    for item in (draft, archived):
        resp = await client.post("/api/review/answer", json=_body(item.id, "good"))
        assert resp.status_code == 404
    assert (
        await client.post("/api/review/answer", json=_body(9999, "good"))
    ).status_code == 404


async def test_the_wrong_queue_source_is_recorded(
    client, app, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    await client.post(
        "/api/review/answer",
        json=_body(item.id, "again", source="wrong_queue", confidence=2),
    )

    async with app.state.sessionmaker() as s:
        log = (await s.execute(select(ReviewLog))).scalar_one()
    assert log.context == "wrong_queue" and log.correct is False
    assert log.confidence == 2
    assert log.at >= utcnow() - timedelta(minutes=1)


async def test_answering_requires_login(client, make_topic, make_item):
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    resp = await client.post("/api/review/answer", json=_body(item.id, "good"))

    assert resp.status_code == 401


async def test_simultaneous_answers_for_a_new_item_all_succeed(
    client, app, make_user, make_topic, make_item
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")

    responses = await asyncio.gather(
        *(
            client.post("/api/review/answer", json=_body(item.id, "good"))
            for _ in range(4)
        )
    )

    assert [r.status_code for r in responses] == [200, 200, 200, 200]
    async with app.state.sessionmaker() as s:
        states = list((await s.execute(select(ReviewState))).scalars())
        logs = list((await s.execute(select(ReviewLog))).scalars())
    assert len(states) == 1 and len(logs) == 4
    assert states[0].reps == 4
```

- [ ] **Step 2: Sửa `backend/tests/test_study.py:40-42`** (vòng trả lời trong `test_queue_returns_new_cards_up_to_the_daily_limit`)

```python
    for card in cards:
        await client.post(
            "/api/review/answer",
            json={"item_id": card["item_id"], "grade": "good", "confidence": 3},
        )
```

- [ ] **Step 3: Thêm test nộp đề** — cuối `backend/tests/test_exam_attempts.py`:

```python
async def test_exam_submit_logs_have_no_confidence(
    client, app, make_user, make_topic
):
    # Exams do not ask for confidence yet: submit must not 422, and the logs
    # must stay NULL so they never count towards a topic's confidence.
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    first = attempt["items"][0]
    await client.put(
        f"/api/attempts/{attempt['id']}/answers/{first['item_id']}",
        json={"answer": "4"},
    )

    submitted = await client.post(f"/api/attempts/{attempt['id']}/submit")

    assert submitted.status_code == 200
    async with app.state.sessionmaker() as s:
        logs = list((await s.execute(select(ReviewLog))).scalars())
    assert len(logs) == 3
    assert all(log.context == "exam" and log.confidence is None for log in logs)
```

- [ ] **Step 4: Thêm test migration** — cuối `backend/tests/test_migrations.py`:

```python
def test_confidence_migration_keeps_old_logs_with_null():
    from datetime import UTC, datetime

    import psycopg
    import pytest

    from tests.conftest import _libpq_url

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    command.downgrade(config, "0009")
    try:
        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            user_id = conn.execute(
                "insert into users (username, password_hash) "
                "values ('alice', 'x') returning id"
            ).fetchone()[0]
            topic_id = conn.execute(
                "insert into topics (name, slug) values ('T', 't') returning id"
            ).fetchone()[0]
            item_id = conn.execute(
                "insert into items (topic_id, level, kind, content, status, "
                "content_hash) values (%s, 'easy', 'flashcard', "
                '\'{"front": "a", "back": "b"}\', \'published\', \'h1\') '
                "returning id",
                (topic_id,),
            ).fetchone()[0]
            conn.execute(
                "insert into review_logs (user_id, item_id, grade, correct, "
                "context, at) values (%s, %s, 'good', true, 'study', %s)",
                (user_id, item_id, datetime(2026, 12, 1, tzinfo=UTC)),
            )

        command.upgrade(config, "head")

        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            old = conn.execute("select confidence from review_logs").fetchall()
            insert = (
                "insert into review_logs (user_id, item_id, grade, correct, "
                "context, at, confidence) values (%s, %s, 'good', true, 'study', "
                "now(), %s)"
            )
            conn.execute(insert, (user_id, item_id, 4))
            for bad in (0, 5):
                with pytest.raises(psycopg.errors.CheckViolation):
                    conn.execute(insert, (user_id, item_id, bad))
    finally:
        command.upgrade(config, "head")

    assert old == [(None,)]
```

- [ ] **Step 5: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_reviews.py tests/test_study.py tests/test_exam_attempts.py tests/test_migrations.py -q`
Expected: FAIL. `test_confidence_migration_keeps_old_logs_with_null` fail vì `column "confidence" does not exist`; `test_confidence_is_stored_with_the_log` và các test 422 fail vì `AnswerIn` chưa có `confidence`; `test_exam_submit_logs_have_no_confidence` fail với `AttributeError: confidence`.

- [ ] **Step 6: Migration** — tạo `backend/alembic/versions/0010_review_log_confidence.py`:

```python
"""review log confidence

Revision ID: 0010
Revises: 0009
Create Date: 2026-12-23

Adds the self-reported confidence (1 Không biết .. 4 Hoàn toàn chắc chắn) to
every review log. Existing rows and exam submissions stay NULL: they are left
out of confidence statistics rather than guessed.
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: Union[str, Sequence[str], None] = "0009"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "review_logs",
        sa.Column("confidence", sa.SmallInteger(), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_review_logs_confidence"),
        "review_logs",
        "confidence between 1 and 4",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_review_logs_confidence"), "review_logs", type_="check"
    )
    op.drop_column("review_logs", "confidence")
```

- [ ] **Step 7: Model** — `backend/app/models/review.py`: thêm `SmallInteger` vào import từ `sqlalchemy`, thêm constraint vào `__table_args__` của `ReviewLog` và cột:

```python
class ReviewLog(Base):
    __tablename__ = "review_logs"
    __table_args__ = (
        CheckConstraint("grade in ('again', 'hard', 'good', 'easy')", name="grade"),
        CheckConstraint("context in ('study', 'exam', 'wrong_queue')", name="context"),
        CheckConstraint("confidence between 1 and 4", name="confidence"),
        Index("ix_review_logs_user_at", "user_id", "at"),
        Index("ix_review_logs_item_at", "item_id", "at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    item_id: Mapped[int] = mapped_column(ForeignKey("items.id", ondelete="CASCADE"))
    grade: Mapped[str] = mapped_column(String(8))
    correct: Mapped[bool] = mapped_column(Boolean)
    context: Mapped[str] = mapped_column(String(16))
    # 1 Không biết, 2 Đoán, 3 Khá chắc chắn, 4 Hoàn toàn chắc chắn. NULL for
    # logs written before confidence existed and for exam submissions.
    confidence: Mapped[int | None] = mapped_column(SmallInteger)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
```

- [ ] **Step 8: `Confidence` trong `srs.py`** — `backend/app/srs.py`, ngay dưới dòng `Grade = Literal[...]`:

```python
Confidence = Literal[1, 2, 3, 4]
```

- [ ] **Step 9: `apply_review`** — `backend/app/reviews.py`: đổi chữ ký và khối `db.add(ReviewLog(...))` (các phần còn lại của hàm từ bước 1 giữ nguyên):

```python
async def apply_review(
    db: AsyncSession,
    *,
    user_id: int,
    item_id: int,
    grade: Grade,
    context: str,
    now: datetime,
    confidence: int | None,
) -> ReviewState:
```

```python
    db.add(
        ReviewLog(
            user_id=user_id,
            item_id=item_id,
            grade=grade,
            correct=grade != "again",
            context=context,
            confidence=confidence,
            at=now,
        )
    )
    return row
```

- [ ] **Step 10: API trả lời** — `backend/app/user/study.py`: import `Confidence` và sửa `AnswerIn` + lời gọi:

```python
from app.srs import Confidence, Grade
```

```python
class AnswerIn(BaseModel):
    item_id: int
    grade: Grade
    source: Literal["study", "wrong_queue"] = "study"
    confidence: Confidence
```

```python
    row = await apply_review(
        db,
        user_id=user.id,
        item_id=item.id,
        grade=body.grade,
        context=body.source,
        now=utcnow(),
        confidence=body.confidence,
    )
```

- [ ] **Step 11: Nộp đề truyền `None`** — `backend/app/user/exams.py`, lời gọi `apply_review` trong `submit_attempt`:

```python
        await apply_review(
            db,
            user_id=user.id,
            item_id=item.id,
            grade="good" if correct else "again",
            context="exam",
            now=now,
            confidence=None,
        )
```

- [ ] **Step 12: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_reviews.py tests/test_study.py tests/test_exam_attempts.py tests/test_migrations.py -q`
Expected: PASS, gồm `test_migrations_match_the_models` (model khớp migration `0010`).

- [ ] **Step 13: Sinh lại hợp đồng API**

Run: `make openapi && pnpm --dir web run gen:api`
Expected: `AnswerIn` trong `openapi.json`/`schema.d.ts` có `confidence: 1 | 2 | 3 | 4` bắt buộc. `pnpm --dir web run typecheck` đỏ ở `StudySession.tsx` (thiếu `confidence`) cho tới Task 3: không deploy giữa Task 1 và Task 3.

- [ ] **Step 14: Kiểm tra backend**

Run: `make check-backend`
Expected: ruff + mypy xanh.

- [ ] **Step 15: Commit**

```bash
git add backend/alembic/versions/0010_review_log_confidence.py backend/app/models/review.py \
  backend/app/srs.py backend/app/reviews.py backend/app/user/study.py backend/app/user/exams.py \
  backend/tests/test_reviews.py backend/tests/test_study.py backend/tests/test_exam_attempts.py \
  backend/tests/test_migrations.py docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(review): require confidence on study answers and store it in review logs"
```

---

### Task 2: `insights.py` và `GET /api/insights/knowledge`

**Files:**
- Create: `backend/app/insights.py`, `backend/app/user/insights.py`
- Modify: `backend/app/content.py` (thêm `item_title`), `backend/app/dedupe.py:33-38,49,72` (dùng `item_title`, bỏ `_title`)
- Modify: `backend/app/main.py:24-26` (import) và `:84` (mount)
- Modify: `web/scripts/check-contract.mjs` (`REQUIRED`)
- Modify (sinh lại): `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`
- Test: `backend/tests/test_insights.py` (mới)

**Interfaces:**
- Consumes: `ReviewLog.confidence` (Task 1), `Item`, `Topic`.
- Produces (Task 4 dùng):
  - `app/insights.py`: `INSIGHTS_WINDOW_DAYS`, `BLIND_SPOT_MIN_CONFIDENCE`, `CONFIDENCE_INDEX`, `ACCURACY_SOLID`, `CONFIDENCE_SOLID`; `Assessment`; `assess(accuracy: float | None, confidence_index: float | None) -> Assessment`; dataclass `TopicInsight(topic_id: int, topic_name: str, attempts: int, accuracy: float | None, confidence_index: float | None, assessment: Assessment)`, `BlindSpot(item_id: int, topic_id: int, topic_name: str, title: str, count: int, last_at: datetime, avg_confidence: float)`, `KnowledgeReport(window_days: int, topics: list[TopicInsight], blind_spots: list[BlindSpot])`; `async def knowledge(db: AsyncSession, *, user_id: int, now: datetime) -> KnowledgeReport`.
  - `app/content.py`: `def item_title(kind: str, content: dict[str, Any]) -> str`.
  - HTTP: `GET /api/insights/knowledge` → `KnowledgeOut {window_days: int, topics: [TopicInsightOut {topic_id, topic_name, attempts, accuracy: float | null, confidence_index: float | null, assessment}], blind_spots: [BlindSpotOut {item_id, topic_id, topic_name, title, count, last_at, avg_confidence}]}`. `accuracy` là tỷ lệ 0..1, `confidence_index` 0..95.

- [ ] **Step 1: Viết test thất bại** — tạo `backend/tests/test_insights.py`:

```python
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.insights import (
    ACCURACY_SOLID,
    BLIND_SPOT_MIN_CONFIDENCE,
    CONFIDENCE_INDEX,
    CONFIDENCE_SOLID,
    INSIGHTS_WINDOW_DAYS,
    assess,
    knowledge,
)
from app.models import ReviewLog, User

NOW = datetime(2026, 12, 23, 12, 0, tzinfo=UTC)
WINDOW = timedelta(days=INSIGHTS_WINDOW_DAYS)


async def _log(
    app,
    user_id: int,
    item_id: int,
    *,
    confidence: int | None,
    correct: bool,
    at: datetime = NOW - timedelta(days=1),
    context: str = "study",
) -> None:
    async with app.state.sessionmaker() as s:
        s.add(
            ReviewLog(
                user_id=user_id,
                item_id=item_id,
                grade="good" if correct else "again",
                correct=correct,
                context=context,
                confidence=confidence,
                at=at,
            )
        )
        await s.commit()


async def _report(app, user_id: int):
    async with app.state.sessionmaker() as s:
        return await knowledge(s, user_id=user_id, now=NOW)


def test_the_constants_match_the_spec():
    assert INSIGHTS_WINDOW_DAYS == 30
    assert BLIND_SPOT_MIN_CONFIDENCE == 3
    assert CONFIDENCE_INDEX == {1: 0, 2: 35, 3: 70, 4: 95}
    assert (ACCURACY_SOLID, CONFIDENCE_SOLID) == (0.75, 70)


@pytest.mark.parametrize(
    ("accuracy", "index", "expected"),
    [
        (0.75, 70, "Tương đối vững"),
        (1.0, 95, "Tương đối vững"),
        (0.75, 69.9, "Thiếu tự tin"),
        (0.9, 0, "Thiếu tự tin"),
        (0.7499, 70, "Có dấu hiệu hiểu sai"),
        (0.0, 95, "Có dấu hiệu hiểu sai"),
        (0.7499, 69.9, "Cần củng cố"),
        (0.0, 0, "Cần củng cố"),
        (None, None, "Đang học"),
    ],
)
def test_assessment_thresholds_are_inclusive_at_75_percent_and_70(
    accuracy, index, expected
):
    assert assess(accuracy, index) == expected


async def test_exactly_75_percent_with_index_70_is_solid(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    # 3 right + 1 wrong, all at confidence 3: accuracy 0.75, index 70.0.
    for correct in (True, True, True, False):
        await _log(app, user.id, item.id, confidence=3, correct=correct)

    report = await _report(app, user.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy, row.confidence_index) == (4, 0.75, 70.0)
    assert row.assessment == "Tương đối vững"


async def test_a_topic_without_attempts_is_still_learning(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    started = await make_topic("Đã có câu")
    await make_item(started.id, status="published")
    draft_only = await make_topic("Chỉ có nháp")
    await make_item(draft_only.id, status="draft")

    report = await _report(app, user.id)

    [row] = report.topics
    assert row.topic_name == "Đã có câu"
    assert (row.attempts, row.accuracy, row.confidence_index) == (0, None, None)
    assert row.assessment == "Đang học"


async def test_attempts_without_confidence_are_left_out_of_accuracy(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    # Old logs and exam submissions have no confidence: 5 wrong ones must not
    # drag the topic down, because they never carried a confidence reading.
    for _ in range(5):
        await _log(
            app, user.id, item.id, confidence=None, correct=False, context="exam"
        )
    await _log(app, user.id, item.id, confidence=4, correct=True)

    report = await _report(app, user.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy, row.confidence_index) == (1, 1.0, 95.0)
    assert report.blind_spots == []


async def test_the_window_is_thirty_days(app, make_user, make_topic, make_item):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    old = await make_item(topic.id, status="published")
    recent = await make_item(topic.id, status="published")
    just_outside = NOW - WINDOW - timedelta(minutes=1)
    just_inside = NOW - WINDOW + timedelta(minutes=1)
    # A confident miss 30 days and 1 minute ago is outside; 1 minute short of
    # 30 days is inside. Both are wrong answers at confidence 4.
    await _log(app, user.id, old.id, confidence=4, correct=False, at=just_outside)
    await _log(app, user.id, recent.id, confidence=4, correct=False, at=just_inside)

    report = await _report(app, user.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy) == (1, 0.0)
    assert [spot.item_id for spot in report.blind_spots] == [recent.id]
    assert report.window_days == 30


async def test_a_blind_spot_needs_high_confidence_and_a_wrong_answer(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    guessed = await make_item(topic.id, status="published")
    right = await make_item(topic.id, status="published")
    sure_wrong = await make_item(topic.id, status="published")
    for item, confidence, correct in (
        (guessed, 2, False),  # wrong but not confident: just a gap
        (right, 4, True),  # confident and right: knowledge
        (sure_wrong, 3, False),
        (sure_wrong, 4, False),
    ):
        await _log(app, user.id, item.id, confidence=confidence, correct=correct)
    await _log(
        app,
        user.id,
        sure_wrong.id,
        confidence=4,
        correct=False,
        at=NOW - timedelta(hours=1),
    )

    report = await _report(app, user.id)

    [spot] = report.blind_spots
    assert spot.item_id == sure_wrong.id
    assert (spot.count, spot.topic_name) == (3, "Toán")
    assert spot.avg_confidence == pytest.approx((3 + 4 + 4) / 3)
    assert spot.last_at == NOW - timedelta(hours=1)
    assert spot.title.startswith("Front ")


async def test_blind_spots_are_sorted_by_count_then_recency(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    once_new = await make_item(topic.id, status="published")
    once_old = await make_item(topic.id, status="published")
    twice = await make_item(topic.id, status="published")
    await _log(app, user.id, once_old.id, confidence=3, correct=False,
               at=NOW - timedelta(days=5))
    await _log(app, user.id, once_new.id, confidence=3, correct=False,
               at=NOW - timedelta(days=1))
    for days in (10, 11):
        await _log(app, user.id, twice.id, confidence=4, correct=False,
                   at=NOW - timedelta(days=days))

    report = await _report(app, user.id)

    assert [spot.item_id for spot in report.blind_spots] == [
        twice.id,
        once_new.id,
        once_old.id,
    ]


async def test_an_archived_item_is_not_listed_as_a_blind_spot(
    app, make_user, make_topic, make_item
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    published = await make_item(topic.id, status="published")
    archived = await make_item(topic.id, status="archived")
    for item in (published, archived):
        await _log(app, user.id, item.id, confidence=4, correct=False)

    report = await _report(app, user.id)

    assert [spot.item_id for spot in report.blind_spots] == [published.id]


async def test_other_users_attempts_do_not_count(
    app, make_user, make_topic, make_item
):
    alice = await make_user("alice")
    bob = await make_user("bob")
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    await _log(app, bob.id, item.id, confidence=4, correct=False)

    report = await _report(app, alice.id)

    [row] = report.topics
    assert row.attempts == 0 and report.blind_spots == []


async def test_the_endpoint_returns_the_report_for_the_signed_in_user(
    user_client, app, make_topic, make_item
):
    async with app.state.sessionmaker() as s:
        user_id = (
            await s.execute(select(User.id).where(User.username == "reader"))
        ).scalar_one()
    topic = await make_topic("Toán")
    item = await make_item(topic.id, status="published")
    now = datetime.now(UTC)
    await _log(app, user_id, item.id, confidence=4, correct=False, at=now)

    body = (await user_client.get("/api/insights/knowledge")).json()

    assert body["window_days"] == 30
    [row] = body["topics"]
    assert row["topic_name"] == "Toán" and row["attempts"] == 1
    assert row["accuracy"] == 0.0 and row["confidence_index"] == 95.0
    assert row["assessment"] == "Có dấu hiệu hiểu sai"
    [spot] = body["blind_spots"]
    assert spot["item_id"] == item.id and spot["count"] == 1
    assert spot["avg_confidence"] == 4.0


async def test_a_new_user_gets_an_empty_report_not_an_error(user_client):
    resp = await user_client.get("/api/insights/knowledge")

    assert resp.status_code == 200
    assert resp.json() == {"window_days": 30, "topics": [], "blind_spots": []}


async def test_the_endpoint_requires_login(client):
    assert (await client.get("/api/insights/knowledge")).status_code == 401
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_insights.py -q`
Expected: FAIL ngay lúc import với `ModuleNotFoundError: No module named 'app.insights'`.

- [ ] **Step 3: Chuyển `_title` thành `item_title` dùng chung** — `backend/app/content.py`, thêm cuối file:

```python
def item_title(kind: str, content: dict[str, Any]) -> str:
    """One line that names an item in lists (duplicates, blind spots)."""
    if kind == "question":
        return str(content.get("prompt", ""))
    if kind == "vocab":
        return f"{content.get('word', '')} ({content.get('part_of_speech', '')})"
    return str(content.get("front", ""))
```

`backend/app/dedupe.py`: xoá hàm `_title` (dòng 33-38), thêm `from app.content import item_title` vào nhóm import đầu file, và đổi hai chỗ gọi (dòng 49 và 72):

```python
        title=item_title(row.kind, row.content),
```

- [ ] **Step 4: Viết `backend/app/insights.py`**

```python
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import item_title
from app.models import Item, ReviewLog, Topic

# Every figure below only looks at the last 30 days, so a topic that has
# improved is not labelled by old mistakes forever.
INSIGHTS_WINDOW_DAYS = 30
BLIND_SPOT_MIN_CONFIDENCE = 3
CONFIDENCE_INDEX = {1: 0, 2: 35, 3: 70, 4: 95}
ACCURACY_SOLID = 0.75
CONFIDENCE_SOLID = 70
TITLE_LIMIT = 200

Assessment = Literal[
    "Tương đối vững",
    "Thiếu tự tin",
    "Có dấu hiệu hiểu sai",
    "Cần củng cố",
    "Đang học",
]


@dataclass(frozen=True)
class TopicInsight:
    topic_id: int
    topic_name: str
    attempts: int
    accuracy: float | None
    confidence_index: float | None
    assessment: Assessment


@dataclass(frozen=True)
class BlindSpot:
    item_id: int
    topic_id: int
    topic_name: str
    title: str
    count: int
    last_at: datetime
    avg_confidence: float


@dataclass(frozen=True)
class KnowledgeReport:
    window_days: int
    topics: list[TopicInsight]
    blind_spots: list[BlindSpot]


def assess(accuracy: float | None, confidence_index: float | None) -> Assessment:
    if accuracy is None or confidence_index is None:
        return "Đang học"
    accurate = accuracy >= ACCURACY_SOLID
    confident = confidence_index >= CONFIDENCE_SOLID
    if accurate and confident:
        return "Tương đối vững"
    if accurate:
        return "Thiếu tự tin"
    if confident:
        return "Có dấu hiệu hiểu sai"
    return "Cần củng cố"


async def _topic_insights(
    db: AsyncSession, user_id: int, since: datetime
) -> list[TopicInsight]:
    topics = (
        await db.execute(
            select(Topic.id, Topic.name)
            .where(
                Topic.id.in_(
                    select(Item.topic_id).where(Item.status == "published")
                )
            )
            .order_by(Topic.name, Topic.id)
        )
    ).all()
    # One grouped query; attempts without a confidence reading are not part of
    # either figure (old logs, exam submissions).
    grouped = await db.execute(
        select(
            Item.topic_id,
            ReviewLog.confidence,
            ReviewLog.correct,
            func.count(),
        )
        .select_from(ReviewLog)
        .join(Item, Item.id == ReviewLog.item_id)
        .where(
            ReviewLog.user_id == user_id,
            ReviewLog.at >= since,
            ReviewLog.confidence.is_not(None),
        )
        .group_by(Item.topic_id, ReviewLog.confidence, ReviewLog.correct)
    )
    counts: dict[int, dict[tuple[int, bool], int]] = defaultdict(dict)
    for topic_id, confidence, correct, total in grouped:
        counts[topic_id][(confidence, correct)] = total

    insights = []
    for topic_id, topic_name in topics:
        cells = counts.get(topic_id, {})
        attempts = sum(cells.values())
        accuracy: float | None = None
        index: float | None = None
        if attempts:
            accuracy = sum(n for (_, ok), n in cells.items() if ok) / attempts
            index = (
                sum(CONFIDENCE_INDEX[c] * n for (c, _), n in cells.items()) / attempts
            )
        insights.append(
            TopicInsight(
                topic_id=topic_id,
                topic_name=topic_name,
                attempts=attempts,
                accuracy=accuracy,
                confidence_index=index,
                assessment=assess(accuracy, index),
            )
        )
    return insights


async def _blind_spots(
    db: AsyncSession, user_id: int, since: datetime
) -> list[BlindSpot]:
    count = func.count()
    last_at = func.max(ReviewLog.at)
    rows = await db.execute(
        select(
            Item.id,
            Item.topic_id,
            Topic.name,
            Item.kind,
            Item.content,
            count,
            last_at,
            func.avg(ReviewLog.confidence),
        )
        .select_from(ReviewLog)
        .join(Item, Item.id == ReviewLog.item_id)
        .join(Topic, Topic.id == Item.topic_id)
        .where(
            ReviewLog.user_id == user_id,
            ReviewLog.at >= since,
            ReviewLog.confidence >= BLIND_SPOT_MIN_CONFIDENCE,
            ReviewLog.correct.is_(False),
            # An archived item can no longer be reviewed, so it is not actionable.
            Item.status == "published",
        )
        .group_by(Item.id, Topic.id)
        .order_by(count.desc(), last_at.desc(), Item.id)
    )
    return [
        BlindSpot(
            item_id=item_id,
            topic_id=topic_id,
            topic_name=topic_name,
            title=item_title(kind, content)[:TITLE_LIMIT],
            count=total,
            last_at=last,
            avg_confidence=float(average),
        )
        for item_id, topic_id, topic_name, kind, content, total, last, average in rows
    ]


async def knowledge(
    db: AsyncSession, *, user_id: int, now: datetime
) -> KnowledgeReport:
    since = now - timedelta(days=INSIGHTS_WINDOW_DAYS)
    return KnowledgeReport(
        window_days=INSIGHTS_WINDOW_DAYS,
        topics=await _topic_insights(db, user_id, since),
        blind_spots=await _blind_spots(db, user_id, since),
    )
```

- [ ] **Step 5: Viết router** — tạo `backend/app/user/insights.py`:

```python
from datetime import datetime

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import get_current_user
from app.clock import utcnow
from app.db import get_db
from app.insights import Assessment, knowledge
from app.models import User

router = APIRouter(prefix="/api", tags=["insights"])


class TopicInsightOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    topic_id: int
    topic_name: str
    attempts: int
    accuracy: float | None
    confidence_index: float | None
    assessment: Assessment


class BlindSpotOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    item_id: int
    topic_id: int
    topic_name: str
    title: str
    count: int
    last_at: datetime
    avg_confidence: float


class KnowledgeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    window_days: int
    topics: list[TopicInsightOut]
    blind_spots: list[BlindSpotOut]


@router.get("/insights/knowledge", response_model=KnowledgeOut)
async def get_knowledge(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> KnowledgeOut:
    report = await knowledge(db, user_id=user.id, now=utcnow())
    return KnowledgeOut.model_validate(report)
```

- [ ] **Step 6: Mount router** — `backend/app/main.py`: thêm import sau dòng `from app.user.exams import ...`:

```python
from app.user.insights import router as user_insights_router
```

và sau `app.include_router(user_study_router)`:

```python
    app.include_router(user_insights_router)
```

- [ ] **Step 7: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_insights.py tests/test_dedupe.py tests/test_items.py -q`
Expected: PASS (`test_dedupe.py`/`test_items.py` xác nhận `item_title` giữ nguyên tiêu đề của `check-duplicate`).

- [ ] **Step 8: Hợp đồng API**

`web/scripts/check-contract.mjs`, thêm vào `REQUIRED` sau dòng `"/api/stats/series": ["get"],`:

```js
  "/api/insights/knowledge": ["get"],
```

Run: `make openapi && pnpm --dir web run gen:api && pnpm --dir web run check:contract`
Expected: `schema.d.ts` có `KnowledgeOut`; `check-contract: ok`.

- [ ] **Step 9: Kiểm tra backend**

Run: `make check-backend`
Expected: ruff + mypy xanh.

- [ ] **Step 10: Commit**

```bash
git add backend/app/insights.py backend/app/user/insights.py backend/app/main.py \
  backend/app/content.py backend/app/dedupe.py backend/tests/test_insights.py \
  web/scripts/check-contract.mjs docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(insights): knowledge report with accuracy, confidence and blind spots"
```

---

### Task 3: Chọn độ tự tin trước khi xem đáp án (UI học)

**Files:**
- Create: `web/src/lib/confidence.ts`, `web/src/lib/confidence.test.ts`, `web/src/components/ConfidencePicker.tsx`
- Modify: `web/src/api/types.ts` (thêm `Confidence`)
- Modify: `web/src/components/StudyCard.tsx` (viết lại toàn bộ), `web/src/components/StudySession.tsx:4,20-26,98-103,119-121`
- Test: `web/e2e/study.spec.ts` (viết lại toàn bộ)

**Interfaces:**
- Consumes: `AnswerIn.confidence` trong `schema.d.ts` (Task 1); `GRADE_OPTIONS`/`GradeButtons` giữ nguyên (`web/src/lib/grades.ts`, `web/src/components/GradeButtons.tsx`).
- Produces (Task 4 dùng): `Confidence = 1 | 2 | 3 | 4` trong `web/src/api/types.ts`; `CONFIDENCE_OPTIONS: readonly { value: Confidence; label: string; key: "a" | "s" | "d" | "f" }[]`; `confidenceForKey(key: string): Confidence | null`; `<ConfidencePicker value: Confidence | null; onChange: (value: Confidence) => void; disabled?: boolean />`; `StudyCard` props `{ card: QueueCard; busy: boolean; onGrade: (grade: Grade, confidence: Confidence) => void }`.

Quyết định phím tắt: `1`–`4` đã là Lại/Khó/Được/Dễ (`lib/grades.ts`), nên độ tự tin dùng hàng phím giữa `A`/`S`/`D`/`F` = mức 1/2/3/4, không phân biệt hoa thường. Nhóm chấm chỉ hiện sau khi đã chọn độ tự tin và lật thẻ, nên hai nhóm phím không bao giờ cùng hoạt động.

- [ ] **Step 1: Viết test Vitest thất bại** — tạo `web/src/lib/confidence.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { CONFIDENCE_OPTIONS, confidenceForKey } from "./confidence";
import { GRADE_OPTIONS } from "./grades";

describe("confidence", () => {
  it("maps a/s/d/f to 1-4 whatever the letter case", () => {
    expect(["a", "s", "d", "f"].map(confidenceForKey)).toEqual([1, 2, 3, 4]);
    expect(["A", "S", "D", "F"].map(confidenceForKey)).toEqual([1, 2, 3, 4]);
  });

  it("ignores the grade keys and every other key", () => {
    const others = ["1", "2", "3", "4", "0", "Enter", " ", "ArrowRight", "ab", ""];
    expect(others.map(confidenceForKey)).toEqual(others.map(() => null));
  });

  it("never reuses a grade key, so one key press means one thing", () => {
    const gradeKeys = new Set(GRADE_OPTIONS.map((option) => option.key as string));
    for (const option of CONFIDENCE_OPTIONS) expect(gradeKeys.has(option.key)).toBe(false);
  });

  it("lists the four levels from least to most sure with the spec labels", () => {
    expect(CONFIDENCE_OPTIONS.map((option) => [option.value, option.label])).toEqual([
      [1, "Không biết"],
      [2, "Đoán"],
      [3, "Khá chắc chắn"],
      [4, "Hoàn toàn chắc chắn"],
    ]);
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `pnpm --dir web exec vitest run src/lib/confidence.test.ts`
Expected: FAIL, `Failed to resolve import "./confidence"`.

- [ ] **Step 3: Viết `web/src/lib/confidence.ts`**

```ts
import type { Confidence } from "../api/types";

export interface ConfidenceOption {
  value: Confidence;
  label: string;
  /** Lower-case key. 1-4 already grade a revealed card (lib/grades.ts). */
  key: "a" | "s" | "d" | "f";
}

export const CONFIDENCE_OPTIONS: readonly ConfidenceOption[] = [
  { value: 1, label: "Không biết", key: "a" },
  { value: 2, label: "Đoán", key: "s" },
  { value: 3, label: "Khá chắc chắn", key: "d" },
  { value: 4, label: "Hoàn toàn chắc chắn", key: "f" },
];

export function confidenceForKey(key: string): Confidence | null {
  const lower = key.toLowerCase();
  return CONFIDENCE_OPTIONS.find((option) => option.key === lower)?.value ?? null;
}
```

- [ ] **Step 4: Thêm kiểu** — `web/src/api/types.ts`, ngay sau dòng `export type Grade = ...`:

```ts
export type Confidence = Body<"/api/review/answer", "post">["confidence"];
```

- [ ] **Step 5: Chạy test, xác nhận pass**

Run: `pnpm --dir web exec vitest run src/lib/confidence.test.ts`
Expected: PASS (4 test).

- [ ] **Step 6: Viết lại e2e** — thay toàn bộ `web/e2e/study.spec.ts`:

```ts
import type { Page } from "@playwright/test";
import { expect, RIGHT, signIn, test, WRONG } from "./fixtures";

/** Confidence is mandatory before any answer is shown or chosen. */
async function sure(page: Page, level: RegExp = /Khá chắc chắn/): Promise<void> {
  await page.getByRole("button", { name: level }).click();
}

test("login -> today -> grade flashcards by tap and by keyboard", async ({ page, seed }) => {
  await signIn(page, seed);

  await expect(page.getByTestId("due-today")).toBeVisible();
  await expect(page.getByTestId("streak")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Điều hướng chính" })).toBeVisible();

  // New cards are drawn at random from every published item, so the Today screen
  // cannot be used to reach the seed topic deterministically. Filter by URL instead.
  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  // Card 1: confidence by tap, reveal by tap, grade by tap.
  await sure(page);
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await page.getByRole("button", { name: /^Được/ }).click();

  // Card 2: keyboard only. "d" = Khá chắc chắn moves focus to the card; Enter flips it; 3 = "good".
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await page.keyboard.press("d");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await page.keyboard.press("3");

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("flashcards ask for confidence before every reveal", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  const reveal = page.getByRole("button", { name: "Hiện đáp án" });
  await expect(reveal).toBeDisabled();
  await sure(page, /Hoàn toàn chắc chắn/);
  await expect(page.getByRole("button", { name: /Hoàn toàn chắc chắn/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await reveal.click();
  await page.getByRole("button", { name: /^Được/ }).click();

  // The next card starts with nothing chosen: confidence never carries over.
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hiện đáp án" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Hoàn toàn chắc chắn/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("question cards: pick confidence, choose, see the answer, grade by result", async ({
  page,
  seed,
}) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=hard`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  await expect(page.getByRole("button", { name: RIGHT, exact: true })).toBeDisabled();
  await sure(page);
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await sure(page, /Đoán/);
  await page.getByRole("button", { name: WRONG, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Chưa đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("study session shows a summary", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  await sure(page);
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await page.getByRole("button", { name: /^Được/ }).click();
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Kết thúc" }).click();
  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  await expect(page.getByText(/1 thẻ ·/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Về hôm nay" }).last()).toBeVisible();
});

test("study honours a stored dark theme on a direct load", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
```

- [ ] **Step 7: Chạy e2e, xác nhận fail**

Run: `make e2e E2E_ARGS="e2e/study.spec.ts"`
Expected: FAIL, không tìm thấy nút `Khá chắc chắn` (UI chưa có bộ chọn). Cần `E2E_ADMIN_USER`/`E2E_ADMIN_PASSWORD` như các plan trước.

- [ ] **Step 8: Viết `web/src/components/ConfidencePicker.tsx`**

```tsx
import { useEffect } from "react";
import type { Confidence } from "../api/types";
import { CONFIDENCE_OPTIONS, confidenceForKey } from "../lib/confidence";

interface Props {
  value: Confidence | null;
  onChange: (value: Confidence) => void;
  disabled?: boolean;
}

/** Four-level "how sure are you" chooser; A/S/D/F pick 1-4 (1-4 stay for grading). */
export function ConfidencePicker({ value, onChange, disabled = false }: Props) {
  useEffect(() => {
    if (disabled) return;
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const picked = confidenceForKey(event.key);
      if (picked) onChange(picked);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onChange, disabled]);

  return (
    <div role="group" aria-labelledby="confidence-label" className="grid gap-2">
      <p id="confidence-label" className="text-sm text-muted">
        Bạn chắc chắn đến đâu? Chọn trước khi xem đáp án.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {CONFIDENCE_OPTIONS.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              aria-keyshortcuts={option.key.toUpperCase()}
              onClick={() => onChange(option.value)}
              className={`min-h-11 rounded-2xl border-2 px-3 py-2 text-left text-sm disabled:opacity-60 ${
                selected
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-surface text-fg"
              }`}
            >
              {option.label}
              <span aria-hidden="true" className="ml-2 text-xs text-muted">
                {option.key.toUpperCase()}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 9: Viết lại `web/src/components/StudyCard.tsx`** (thay toàn bộ). Mỗi thẻ có state `confidence` riêng; `StudyCard` đặt `key={card.item_id}` nên state không mang sang thẻ sau. Thẻ lật và các lựa chọn đáp án bị `disabled` tới khi có confidence.

```tsx
import { useEffect, useRef, useState } from "react";
import type { Confidence, Grade, QueueCard } from "../api/types";
import { gradeForQuestion } from "../lib/grades";
import { ConfidencePicker } from "./ConfidencePicker";
import { GradeButtons } from "./GradeButtons";
import { SpeakButton } from "./SpeakButton";
import { Button } from "./ui";

interface Props {
  card: QueueCard;
  /** Parent sets `busy` while the answer is posted; the card ignores input then. */
  busy: boolean;
  onGrade: (grade: Grade, confidence: Confidence) => void;
}

function text(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function list(content: Record<string, unknown>, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Flip card (flashcard, vocab). Pick confidence, then tap or Enter/Space reveals; then four grades. */
function FlipCard({ card, busy, onGrade }: Props) {
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [revealed, setRevealed] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const dragStart = useRef<number | null>(null);
  const [dragX, setDragX] = useState(0);
  const content = card.content;
  const isVocab = card.kind === "vocab";

  const front = isVocab ? text(content, "word") : text(content, "front");
  const examples = list(content, "examples");

  // The card button is disabled until a confidence is chosen; hand it the
  // focus right after, so a keyboard user goes A/S/D/F then Enter.
  useEffect(() => {
    if (confidence !== null) toggle.current?.focus();
  }, [confidence]);

  const grade = (value: Grade) => {
    if (confidence !== null) onGrade(value, confidence);
  };

  const endDrag = () => {
    if (dragStart.current === null) return;
    const moved = dragX;
    dragStart.current = null;
    setDragX(0);
    if (Math.abs(moved) >= 80 && !busy) grade(moved > 0 ? "good" : "again");
  };

  return (
    <div
      className="relative grid gap-4"
      style={{
        transform: dragX === 0 ? undefined : `translateX(${dragX * 0.4}px)`,
        touchAction: "pan-y",
      }}
      onPointerDown={(event) => {
        if (!revealed || busy) return;
        // Grade buttons live inside this wrapper; their clicks must not start a drag.
        if ((event.target as HTMLElement).closest("button") !== toggle.current) return;
        dragStart.current = event.clientX;
      }}
      onPointerMove={(event) => {
        if (dragStart.current === null) return;
        setDragX(event.clientX - dragStart.current);
      }}
      onPointerUp={endDrag}
      onPointerCancel={() => {
        dragStart.current = null;
        setDragX(0);
      }}
    >
      {revealed ? (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-danger-soft px-3 py-1 text-sm font-medium text-danger"
            style={{ opacity: dragX < -20 ? 1 : 0 }}
          >
            Lại
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-accent-soft px-3 py-1 text-sm font-medium text-accent"
            style={{ opacity: dragX > 20 ? 1 : 0 }}
          >
            Được
          </span>
        </>
      ) : null}
      <button
        ref={toggle}
        type="button"
        disabled={confidence === null}
        onClick={() => setRevealed((value) => !value)}
        aria-expanded={revealed}
        aria-controls="card-back"
        className="min-h-64 rounded-card border border-line bg-surface p-6 text-left disabled:opacity-100"
      >
        <span className="text-sm text-muted">
          {card.topic_name} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <span className="mt-4 block font-display text-3xl font-semibold">{front}</span>
        {isVocab ? (
          <span className="mt-2 block text-muted">
            {text(content, "part_of_speech")} {text(content, "ipa")}
          </span>
        ) : null}
        <span className="mt-6 block text-sm text-muted">
          {confidence === null
            ? "Chọn độ tự tin trước khi lật thẻ"
            : revealed
              ? "Chạm để ẩn đáp án"
              : "Chạm để lật thẻ"}
        </span>
      </button>

      {isVocab ? <SpeakButton text={front} /> : null}

      <ConfidencePicker value={confidence} onChange={setConfidence} disabled={revealed || busy} />

      <div id="card-back" role="region" aria-label="Mặt sau của thẻ" hidden={!revealed}>
        {revealed ? (
          <div className="flip-in rounded-card border border-line bg-accent-soft p-5">
            <p className="text-xl">{isVocab ? text(content, "meaning") : text(content, "back")}</p>
            {examples.length > 0 ? (
              <ul className="mt-3 list-disc pl-5 text-muted">
                {examples.map((example) => (
                  <li key={example}>{example}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>

      {revealed ? (
        <GradeButtons onGrade={grade} disabled={busy} />
      ) : (
        <Button disabled={confidence === null} onClick={() => setRevealed(true)}>
          Hiện đáp án
        </Button>
      )}
    </div>
  );
}

/** Question card: pick confidence, choose an option, see the answer, then grade good or again. */
function QuestionCard({ card, busy, onGrade }: Props) {
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const content = card.content;
  const options = list(content, "options");
  const answer = text(content, "answer");
  const explanation = text(content, "explanation");
  const revealed = picked !== null;
  const correct = picked === answer;
  const firstOption = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confidence !== null) firstOption.current?.focus();
  }, [confidence]);

  return (
    <div className="grid gap-4">
      <div className="rounded-card border border-line bg-surface p-5">
        <span className="text-sm text-muted">
          {card.topic_name} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <p id="question-prompt" className="mt-3 font-display text-2xl font-semibold">
          {text(content, "prompt")}
        </p>
      </div>

      <ConfidencePicker value={confidence} onChange={setConfidence} disabled={revealed || busy} />

      <div role="group" aria-labelledby="question-prompt" className="grid gap-2">
        {options.map((option, index) => {
          const isAnswer = revealed && option === answer;
          const isWrongPick = revealed && option === picked && !correct;
          return (
            <button
              key={option}
              ref={index === 0 ? firstOption : undefined}
              type="button"
              aria-pressed={picked === option}
              disabled={revealed || confidence === null}
              onClick={() => setPicked(option)}
              className={`min-h-14 rounded-2xl border-2 px-4 py-3 text-left disabled:opacity-100 ${
                isAnswer
                  ? "border-ok bg-surface"
                  : isWrongPick
                    ? "border-danger bg-surface"
                    : "border-line bg-surface"
              }`}
            >
              {option}
              {isAnswer ? <span className="ml-2 text-ok">(đáp án đúng)</span> : null}
              {isWrongPick ? <span className="ml-2 text-danger">(bạn chọn)</span> : null}
            </button>
          );
        })}
      </div>

      {revealed ? (
        <div className="grid gap-3">
          <p role="status" className={correct ? "font-semibold text-ok" : "font-semibold text-danger"}>
            {correct ? "Đúng" : "Chưa đúng"}
          </p>
          {explanation ? <p className="text-muted">{explanation}</p> : null}
          <Button
            disabled={busy || confidence === null}
            onClick={() => {
              if (confidence !== null) onGrade(gradeForQuestion(correct), confidence);
            }}
          >
            Tiếp tục
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function StudyCard(props: Props) {
  // key resets local state (confidence / revealed / picked) for every new card,
  // so a confidence chosen for one card never carries over to the next.
  return props.card.kind === "question" ? (
    <QuestionCard key={props.card.item_id} {...props} />
  ) : (
    <FlipCard key={props.card.item_id} {...props} />
  );
}
```

- [ ] **Step 10: Sửa `web/src/components/StudySession.tsx`** (bốn chỗ):

Dòng 4, import kiểu:

```tsx
import type { Confidence, Grade, QueueCard, ReviewSource } from "../api/types";
```

Dòng 15 (comment) và khối `useMutation` (dòng 20-26):

```tsx
/** Walks a fixed list of cards. One POST /api/review/answer (with confidence) per card. */
```

```tsx
  const answer = useMutation({
    mutationFn: (vars: { itemId: number; grade: Grade; confidence: Confidence }) =>
      userApi.answer({
        item_id: vars.itemId,
        grade: vars.grade,
        source,
        confidence: vars.confidence,
      }),
    onSuccess: (_data, vars) => {
      setGrades((list) => [...list, vars.grade]);
      setIndex((current) => current + 1);
    },
  });
```

Lời gọi `<StudyCard>` (dòng 88-94):

```tsx
      <StudyCard
        card={card}
        busy={busy}
        onGrade={(grade, confidence) => {
          if (!busy) answer.mutate({ itemId: card.item_id, grade, confidence });
        }}
      />
```

Dòng gợi ý phím cuối file (dòng 119-121):

```tsx
      <p className="text-center text-xs text-muted">
        A/S/D/F độ tự tin · 1–4 chấm · Space lật · → bỏ qua
      </p>
```

- [ ] **Step 11: Kiểm tra web**

Run: `pnpm --dir web run typecheck && pnpm --dir web test`
Expected: PASS (typecheck hết đỏ ở `StudySession.tsx` từ Task 1; 4 test mới của `confidence.test.ts`).

- [ ] **Step 12: Chạy e2e, xác nhận pass**

Run: `make e2e E2E_ARGS="e2e/study.spec.ts"`
Expected: PASS (5 test). Test `flashcards ask for confidence before every reveal` xác nhận nút "Hiện đáp án" khoá trước khi chọn và thẻ kế tiếp không giữ lựa chọn cũ.

- [ ] **Step 13: Commit**

```bash
git add web/src/lib/confidence.ts web/src/lib/confidence.test.ts web/src/api/types.ts \
  web/src/components/ConfidencePicker.tsx web/src/components/StudyCard.tsx \
  web/src/components/StudySession.tsx web/e2e/study.spec.ts
git commit -m "feat(study): ask for confidence before revealing an answer"
```

---

### Task 4: Trang Kiến thức `/insights` thay `/stats`

**Files:**
- Create: `web/src/lib/insights.ts`, `web/src/lib/insights.test.ts`, `web/e2e/insights.spec.ts`
- Rename + Modify: `web/src/pages/user/Stats.tsx` → `web/src/pages/user/Insights.tsx` (`git mv`, viết lại)
- Modify: `web/src/api/types.ts` (thêm kiểu insights), `web/src/api/endpoints.ts:36-41,78` (`qk.insights`, `userApi.insights`)
- Modify: `web/src/routes.tsx:12,33`, `web/src/components/app/TabBar.tsx:16`, `web/src/components/app/SessionSummary.tsx:31-35`

**Interfaces:**
- Consumes: `GET /api/insights/knowledge` → `KnowledgeOut` (Task 2, đã có trong `schema.d.ts`); `GET /api/stats`, `GET /api/stats/series` (giữ nguyên); `Badge`, `BadgeTone` từ `web/src/components/ui/badge.tsx`; `Card`, `PageTitle`, `Spinner`, `ErrorNote` từ `web/src/components/ui.tsx`.
- Produces: `Knowledge`, `TopicInsight`, `BlindSpot`, `Assessment` trong `web/src/api/types.ts`; `qk.insights = ["insights"]`; `userApi.insights(): Promise<Knowledge>`; `lib/insights.ts`: `formatAccuracy(accuracy: number | null): string`, `formatIndex(index: number | null): string`, `assessmentTone(assessment: Assessment): BadgeTone`, `blindSpotMeta(spot: BlindSpot): string`; route `/insights`; `data-testid` `topic-<topic_id>` (hàng chủ đề) và `blind-spot` (mỗi điểm mù).

- [ ] **Step 1: Viết test Vitest thất bại** — tạo `web/src/lib/insights.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { Assessment, BlindSpot } from "../api/types";
import { assessmentTone, blindSpotMeta, formatAccuracy, formatIndex } from "./insights";

describe("insights formatting", () => {
  it("shows a dash while a topic has no confidence readings", () => {
    expect(formatAccuracy(null)).toBe("—");
    expect(formatIndex(null)).toBe("—");
  });

  it("rounds down so a figure never reads as passing when the rule says it fails", () => {
    // 74.99% is "below 75%" in the assessment, so it must not display as 75%.
    expect(formatAccuracy(0.7499)).toBe("74%");
    expect(formatAccuracy(0.75)).toBe("75%");
    expect(formatAccuracy(1)).toBe("100%");
    expect(formatIndex(69.9)).toBe("69");
    expect(formatIndex(70)).toBe("70");
  });

  it("gives every assessment a tone, solid knowledge green and misconceptions red", () => {
    const tones: Record<Assessment, string> = {
      "Tương đối vững": "ok",
      "Thiếu tự tin": "warn",
      "Có dấu hiệu hiểu sai": "danger",
      "Cần củng cố": "warn",
      "Đang học": "muted",
    };
    for (const [assessment, tone] of Object.entries(tones)) {
      expect(assessmentTone(assessment as Assessment)).toBe(tone);
    }
  });

  it("describes a blind spot by count and average confidence", () => {
    const spot = {
      item_id: 1,
      topic_id: 1,
      topic_name: "Toán",
      title: "2 + 2?",
      count: 3,
      last_at: "2026-12-20T05:00:00Z",
      avg_confidence: 3.6667,
    } satisfies BlindSpot;

    expect(blindSpotMeta(spot)).toBe("Sai 3 lần · tự tin TB 3.7/4");
    expect(blindSpotMeta({ ...spot, count: 1, avg_confidence: 4 })).toBe(
      "Sai 1 lần · tự tin TB 4.0/4",
    );
  });
});
```

- [ ] **Step 2: Viết e2e thất bại** — tạo `web/e2e/insights.spec.ts`:

```ts
import { expect, RIGHT, signIn, test, WRONG } from "./fixtures";

test("a confident wrong answer shows up as a blind spot on the Kiến thức page", async ({
  page,
  seed,
}) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=hard`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  // Question 1: completely sure, and wrong. Question 2: completely sure, right.
  await page.getByRole("button", { name: /Hoàn toàn chắc chắn/ }).click();
  await page.getByRole("button", { name: WRONG, exact: true }).click();
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Hoàn toàn chắc chắn/ }).click();
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await expect(page.getByText("Xong lượt ôn")).toBeVisible();

  await page.getByRole("link", { name: "Kiến thức" }).click();
  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.getByRole("heading", { name: "Điểm mù" })).toBeVisible();

  const spots = page.getByTestId("blind-spot");
  await expect(spots).toHaveCount(1);
  await expect(spots.first()).toContainText("Sai 1 lần · tự tin TB 4.0/4");

  const topic = page.getByTestId(`topic-${seed.topicId}`);
  await expect(topic).toContainText("50%");
  await expect(topic).toContainText("95");
  await expect(topic).toContainText("Có dấu hiệu hiểu sai");

  // The activity chart that used to live on /stats moved here.
  await expect(page.getByRole("heading", { name: "Lượt ôn theo ngày" })).toBeVisible();
});

test("the old /stats route is gone", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "Không tìm thấy trang" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Thống kê" })).toHaveCount(0);
});
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `pnpm --dir web exec vitest run src/lib/insights.test.ts`
Expected: FAIL, `Failed to resolve import "./insights"`.

- [ ] **Step 4: Thêm kiểu** — `web/src/api/types.ts`, ngay sau dòng `export type TopicStat = ...`:

```ts
export type Knowledge = Res<"/api/insights/knowledge", "get">;
export type TopicInsight = Knowledge["topics"][number];
export type BlindSpot = Knowledge["blind_spots"][number];
export type Assessment = TopicInsight["assessment"];
```

- [ ] **Step 5: Viết `web/src/lib/insights.ts`**

```ts
import type { Assessment, BlindSpot } from "../api/types";
import type { BadgeTone } from "../components/ui/badge";

const DASH = "—";

/** Rounded down on purpose: 74.99% must not read "75%" next to a "below 75%" verdict. */
export function formatAccuracy(accuracy: number | null): string {
  return accuracy === null ? DASH : `${Math.floor(accuracy * 100)}%`;
}

export function formatIndex(index: number | null): string {
  return index === null ? DASH : String(Math.floor(index));
}

const TONES: Record<Assessment, BadgeTone> = {
  "Tương đối vững": "ok",
  "Thiếu tự tin": "warn",
  "Có dấu hiệu hiểu sai": "danger",
  "Cần củng cố": "warn",
  "Đang học": "muted",
};

export function assessmentTone(assessment: Assessment): BadgeTone {
  return TONES[assessment];
}

export function blindSpotMeta(spot: BlindSpot): string {
  return `Sai ${spot.count} lần · tự tin TB ${spot.avg_confidence.toFixed(1)}/4`;
}
```

- [ ] **Step 6: Chạy test Vitest, xác nhận pass**

Run: `pnpm --dir web exec vitest run src/lib/insights.test.ts`
Expected: PASS (4 test).

- [ ] **Step 7: Endpoint và query key** — `web/src/api/endpoints.ts`: thêm `Knowledge` vào import kiểu (cạnh `Job`):

```ts
  Knowledge,
```

thêm vào `qk` (sau `series`):

```ts
  insights: ["insights"] as const,
```

thêm vào `userApi` (sau `statsSeries`):

```ts
  insights: () => api.get<Knowledge>("/api/insights/knowledge"),
```

- [ ] **Step 8: Chuyển và viết lại trang** — chạy `git mv web/src/pages/user/Stats.tsx web/src/pages/user/Insights.tsx`, rồi thay toàn bộ nội dung `Insights.tsx`. Phần hoạt động (KPI, biểu đồ cột, heatmap, tiến độ chủ đề) giữ nguyên từ `Stats.tsx`, đặt dưới hai khối mới:

```tsx
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { qk, userApi } from "../../api/endpoints";
import { Heatmap } from "../../components/app/Heatmap";
import { TopicMastery } from "../../components/app/TopicMastery";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";
import { Badge } from "../../components/ui/badge";
import { BarChart } from "../../components/ui/charts";
import {
  assessmentTone,
  blindSpotMeta,
  formatAccuracy,
  formatIndex,
} from "../../lib/insights";
import { accuracyLine, heatmapWeeks } from "../../lib/stats";

export default function Insights() {
  const [days, setDays] = useState<7 | 30>(30);
  const knowledge = useQuery({ queryKey: qk.insights, queryFn: userApi.insights });
  const stats = useQuery({ queryKey: qk.stats, queryFn: userApi.stats });
  const series = useQuery({
    queryKey: qk.series(days),
    queryFn: () => userApi.statsSeries(days),
  });

  if (knowledge.isPending || stats.isPending || series.isPending) return <Spinner />;
  if (knowledge.isError) return <ErrorNote error={knowledge.error} />;
  if (stats.isError) return <ErrorNote error={stats.error} />;
  if (series.isError) return <ErrorNote error={series.error} />;

  const report = knowledge.data;
  const data = stats.data;
  const points = series.data.days;
  const reviews = points.reduce((sum, point) => sum + point.reviews, 0);
  const correct = points.reduce((sum, point) => sum + point.correct, 0);
  const accuracy = reviews === 0 ? 0 : Math.round((correct / reviews) * 100);
  const weeks = heatmapWeeks(series.data.heatmap);

  const kpis: [string, string][] = [
    ["Lượt ôn", String(reviews)],
    ["Độ chính xác", `${accuracy}%`],
    ["Chuỗi ngày", `${data.streak_days}`],
    ["Đến hạn", `${data.due_today}`],
  ];

  return (
    <div className="grid gap-3">
      <PageTitle>Kiến thức</PageTitle>

      <Card className="grid gap-3">
        <div>
          <h2 className="font-semibold">Theo chủ đề</h2>
          <p className="text-xs text-muted">
            {report.window_days} ngày gần nhất, chỉ tính lượt ôn có độ tự tin.
          </p>
        </div>
        {report.topics.length === 0 ? (
          <p className="text-sm text-muted">Chưa có chủ đề nào có câu hỏi đã xuất bản.</p>
        ) : (
          <ul className="grid gap-3">
            {report.topics.map((topic) => (
              <li
                key={topic.topic_id}
                data-testid={`topic-${topic.topic_id}`}
                className="grid gap-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{topic.topic_name}</span>
                  <Badge tone={assessmentTone(topic.assessment)}>{topic.assessment}</Badge>
                </div>
                <p className="text-sm text-muted">
                  Chính xác {formatAccuracy(topic.accuracy)} · Tự tin{" "}
                  {formatIndex(topic.confidence_index)} · {topic.attempts} lượt
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="grid gap-3">
        <div>
          <h2 className="font-semibold">Điểm mù</h2>
          <p className="text-xs text-muted">
            Câu bạn rất tự tin nhưng trả lời sai trong {report.window_days} ngày gần nhất.
          </p>
        </div>
        {report.blind_spots.length === 0 ? (
          <p className="text-sm text-muted">Chưa có điểm mù nào. Cứ tiếp tục ôn đều.</p>
        ) : (
          <ul className="grid gap-2">
            {report.blind_spots.map((spot) => (
              <li
                key={spot.item_id}
                data-testid="blind-spot"
                className="grid gap-0.5 rounded-2xl bg-surface-2 p-3"
              >
                <span className="font-medium">{spot.title}</span>
                <span className="text-sm text-muted">
                  {spot.topic_name} · {blindSpotMeta(spot)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="inline-flex w-fit rounded-full border border-line bg-surface p-0.5 text-sm">
        {([7, 30] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setDays(value)}
            aria-pressed={days === value}
            className={`min-h-9 rounded-full px-4 ${
              days === value
                ? "bg-accent-soft font-semibold text-accent"
                : "text-muted"
            }`}
          >
            {value} ngày
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2">
        {kpis.map(([label, value]) => (
          <Card key={label} className="grid gap-1 p-3">
            <span className="text-xs text-muted">{label}</span>
            <span className="font-display text-2xl font-semibold">{value}</span>
          </Card>
        ))}
      </div>

      <Card className="grid gap-2">
        <h2 className="font-semibold">Lượt ôn theo ngày</h2>
        <BarChart
          data={points.map((point) => ({
            date: point.date,
            reviews: point.reviews,
          }))}
          line={accuracyLine(points)}
        />
        <p className="text-xs text-muted">
          Cột: lượt ôn · Đường: độ chính xác (%)
        </p>
      </Card>

      <Card className="grid gap-2">
        <h2 className="font-semibold">12 tuần qua</h2>
        <Heatmap weeks={weeks} />
      </Card>

      <Card className="grid gap-2">
        <h2 className="font-semibold">Tiến độ theo chủ đề</h2>
        <TopicMastery topics={series.data.topics} />
      </Card>
    </div>
  );
}
```

- [ ] **Step 9: Route và tab** — `web/src/routes.tsx` dòng 12 và 33:

```tsx
const Insights = lazy(() => import("./pages/user/Insights"));
```

```tsx
  { path: "/insights", element: page(<Insights />) },
```

(xoá dòng `const Stats = lazy(...)` và route `/stats`). `web/src/components/app/TabBar.tsx` dòng 16:

```tsx
  { to: "/insights", label: "Kiến thức", icon: "chart" },
```

- [ ] **Step 10: Làm mới báo cáo sau mỗi phiên** — `web/src/components/app/SessionSummary.tsx`, hàm `leave`, thêm một dòng sau `invalidateQueries({ queryKey: qk.stats })`:

```tsx
    void client.invalidateQueries({ queryKey: qk.insights });
```

- [ ] **Step 11: Kiểm tra web**

Run: `make check-web`
Expected: typecheck, Vitest, build (kèm `check-pwa`), `check:contract`, `check:api` đều xanh.

- [ ] **Step 12: Chạy e2e, xác nhận pass**

Run: `make e2e E2E_ARGS="e2e/insights.spec.ts e2e/study.spec.ts e2e/offline.spec.ts"`
Expected: PASS. Điểm cần thấy: một điểm mù đúng 1 lần với `tự tin TB 4.0/4`; hàng chủ đề `50%`, `95`, `Có dấu hiệu hiểu sai`; `/stats` ra "Không tìm thấy trang".

- [ ] **Step 13: Commit**

```bash
git add web/src/lib/insights.ts web/src/lib/insights.test.ts web/e2e/insights.spec.ts \
  web/src/pages/user/Insights.tsx web/src/pages/user/Stats.tsx web/src/api/types.ts \
  web/src/api/endpoints.ts web/src/routes.tsx web/src/components/app/TabBar.tsx \
  web/src/components/app/SessionSummary.tsx
git commit -m "feat(insights): replace /stats with a knowledge page showing blind spots"
```

---

### Task 5: Docs, kiểm tra toàn bộ, đóng bước

**Files:**
- Modify: `docs/architecture/srs.md` (thêm mục cuối), `docs/architecture/frontend.md:100,110,113`, `docs/huong-dan-su-dung.md:52,54` và bullet "Một lượt ôn", `docs/README.md` (mục lục)
- Modify: `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` (dòng trạng thái bước 2)

**Interfaces:**
- Consumes: mọi thứ của Task 1-4.
- Produces: tài liệu khớp code; dòng trạng thái bước 2 là "xong (`<sha>`)".

- [ ] **Step 1: Thêm mục độ tự tin vào `docs/architecture/srs.md`** (nối cuối file, giữ nguyên phần bước 1):

```bash
cat >> docs/architecture/srs.md <<'EOF'

## Độ tự tin và điểm mù

Mỗi lượt ôn (`study`, `wrong_queue`) ghi thêm `review_logs.confidence`: 1 Không biết, 2 Đoán,
3 Khá chắc chắn, 4 Hoàn toàn chắc chắn. API từ chối (422) lượt ôn thiếu giá trị này. Đề kiểm
tra chưa hỏi độ tự tin nên log `exam` và log cũ trước migration `0010` có `confidence = NULL`.
**Độ tự tin không ảnh hưởng lịch**: `schedule()` không nhận tham số này.

`backend/app/insights.py` tính từ `review_logs` trong 30 ngày gần nhất
(`INSIGHTS_WINDOW_DAYS`):

- **Chính xác** của chủ đề = tỷ lệ `correct = true` trong số log có `confidence`.
- **Độ tự tin** = trung bình confidence quy đổi `1 → 0`, `2 → 35`, `3 → 70`, `4 → 95`.
- **Nhận định**: chính xác ≥ 75% và tự tin ≥ 70 → Tương đối vững; chính xác ≥ 75%, tự tin < 70
  → Thiếu tự tin; chính xác < 75%, tự tin ≥ 70 → Có dấu hiệu hiểu sai; còn lại Cần củng cố;
  chưa có lượt nào có độ tự tin → Đang học.
- **Điểm mù**: câu có log `confidence >= 3` và `correct = false`; nhóm theo câu hỏi (bước 3 sẽ
  nhóm theo concept), sắp theo số lần giảm dần rồi gần nhất; câu đã lưu trữ không hiện.

Cửa sổ tính từ `now - 30 ngày` (log đúng 30 ngày + 1 phút trước bị loại). Endpoint:
`GET /api/insights/knowledge`.
EOF
```

- [ ] **Step 2: Sửa `docs/architecture/frontend.md`**

Dòng 100 (bảng route) thay bằng:

```markdown
| `/`, `/study`, `/review-wrong`, `/exams`, `/exams/:id`, `/vocab`, `/insights` | Khu người dùng, thanh điều hướng dưới 5 mục có icon (Hôm nay, Ôn, Đề, Từ vựng, Kiến thức). `/review-wrong` vào từ segmented "Câu sai" ở màn Ôn hoặc card ở Hôm nay. `/stats` đã bị thay bằng `/insights` |
```

Dòng 110 (bullet Ôn) thay bằng:

```markdown
- Ôn: `StudySession` giữ một `POST /api/review/answer` mỗi thẻ (kèm `confidence`), khoá nút khi đang gửi. Mỗi thẻ hiện `ConfidencePicker` (4 mức; phím `A`/`S`/`D`/`F` = 1–4, vì `1–4` dùng để chấm) và thẻ lật / lựa chọn đáp án bị khoá tới khi chọn xong; chọn rồi mới có `Space`, `1–4` chấm, `→` bỏ qua, swipe trái/phải trên thẻ đã lật. `lib/confidence.ts` giữ bảng mức và phím; `summarizeSession` trong `lib/studySummary.ts` cho tóm tắt cuối phiên.
```

Dòng 113 (bullet Thống kê) thay bằng:

```markdown
- Kiến thức (`/insights`): `GET /api/insights/knowledge` cho bảng chủ đề (chính xác, độ tự tin, nhận định, 30 ngày) và danh sách Điểm mù; bên dưới giữ phần hoạt động cũ (`/api/stats/series` 7/30 ngày, `fillDays`/`heatmapWeeks`/`accuracyLine` trong `lib/stats.ts`, `BarChart`, `Heatmap`). `lib/insights.ts` làm tròn xuống khi hiển thị để 74,99% không hiện thành 75%.
```

- [ ] **Step 3: Sửa `docs/huong-dan-su-dung.md`**

Dòng 52 (bảng "Khu học") thay bằng:

```markdown
| **Kiến thức** (`/insights`) | 30 ngày gần nhất: độ chính xác, độ tự tin và nhận định theo từng chủ đề; danh sách **Điểm mù** (câu bạn rất tự tin nhưng trả lời sai); bên dưới là biểu đồ lượt ôn, heatmap 12 tuần, tiến độ chủ đề (7/30 ngày) |
```

Dòng 54 thay bằng:

```markdown
Thanh dưới có 5 tab: **Hôm nay, Ôn, Đề, Từ vựng, Kiến thức**. Tab Ôn hiện badge đỏ khi có câu sai đang chờ.
```

Trong "Một lượt ôn", thêm bullet **trước** bullet `- **Thẻ / từ vựng**: chạm vào thẻ (hoặc \`Space\`/\`Enter\`) để lật, rồi chọn một trong bốn mức —`:

```markdown
- **Độ tự tin (bắt buộc)**: với mọi thẻ, chọn trước khi xem đáp án hoặc chọn đáp án: **Không biết**
  (phím `A`), **Đoán** (`S`), **Khá chắc chắn** (`D`), **Hoàn toàn chắc chắn** (`F`). Chưa chọn thì
  thẻ không lật và các đáp án bị khoá. Độ tự tin không đổi lịch ôn; nó chỉ dùng để tìm **điểm mù**
  ở trang Kiến thức. Làm đề kiểm tra không hỏi độ tự tin.
```

- [ ] **Step 4: Mục lục** — `docs/README.md`, thêm sau dòng Plan 8 (bước 1):

```markdown
- [Plan 9: bước 2, Confidence + Blind Spots](plans/2026-12-23-confidence-blind-spots.md)
```

- [ ] **Step 5: Kiểm tra toàn bộ**

Run: `make check && make test`
Expected: xanh (ruff, ruff format, mypy; typecheck, Vitest, build + check-pwa, `check:contract`, `check:api`; toàn bộ pytest).

Run: `make e2e E2E_ARGS="e2e/study.spec.ts e2e/insights.spec.ts e2e/exam.spec.ts e2e/offline.spec.ts e2e/auth.spec.ts"`
Expected: PASS (`exam.spec.ts` xác nhận nộp đề không cần confidence; `offline.spec.ts` xác nhận `/api/stats` vẫn tồn tại).

- [ ] **Step 6: Commit docs**

```bash
git add docs/architecture/srs.md docs/architecture/frontend.md docs/huong-dan-su-dung.md \
  docs/README.md docs/plans/2026-12-23-confidence-blind-spots.md
git commit -m "docs(insights): document confidence, blind spots and the knowledge page"
```

- [ ] **Step 7: Đóng trạng thái bước 2** — lấy SHA của commit docs rồi sửa dòng bước 2 trong `docs/plans/2026-12-23-knowledge-trainer-roadmap.md`:

Run: `git rev-parse --short HEAD`

Dòng `| 2. Confidence + Blind Spots | ... | \`0010\` | chưa làm |` đổi cột cuối thành `xong (\`<sha>\`)`, thay `<sha>` bằng kết quả lệnh trên:

```bash
sha=$(git rev-parse --short HEAD)
sed -i "s#^\(| 2. Confidence + Blind Spots .*| \`0010\` | \)chưa làm |#\1xong (\`${sha}\`) |#" \
  docs/plans/2026-12-23-knowledge-trainer-roadmap.md
git diff --stat docs/plans/2026-12-23-knowledge-trainer-roadmap.md
```

Expected: `git diff --stat` báo đúng 1 dòng đổi.

```bash
git add docs/plans/2026-12-23-knowledge-trainer-roadmap.md
git commit -m "docs(plan): mark step 2 (confidence + blind spots) done"
```

---

## Deploy

1. Backup DB theo `docs/huong-dan-chay-server.md` / `deploy/backup` (migration `0010` chỉ thêm cột nullable nên nhẹ, nhưng giữ quy ước backup trước mỗi upgrade).
2. Deploy api và web **cùng lúc**: API mới trả 422 cho `POST /api/review/answer` không có `confidence`. Tab/PWA đang mở bản cũ sẽ lỗi khi chấm thẻ cho tới khi bấm "Tải lại" ở banner "Có bản mới"; báo người dùng tải lại. `alembic upgrade head` chạy `0010`.
3. Smoke check:
   - Ôn một thẻ: nút "Hiện đáp án" khoá tới khi chọn độ tự tin; thẻ kế tiếp không giữ lựa chọn cũ.
   - Làm một câu trắc nghiệm sai với "Hoàn toàn chắc chắn", rồi mở tab **Kiến thức**: câu đó nằm trong **Điểm mù**, chủ đề có chính xác/tự tin/nhận định.
   - `/stats` trả "Không tìm thấy trang"; Hôm nay và chip chuỗi ngày vẫn hiện số.
   - Nộp một đề kiểm tra: không lỗi, và đề không hiện độ tự tin.
4. Rollback: `alembic downgrade 0009` bỏ cột `confidence` (mất độ tự tin đã ghi, lịch ôn không đổi); đồng thời deploy lại bản web cũ.
