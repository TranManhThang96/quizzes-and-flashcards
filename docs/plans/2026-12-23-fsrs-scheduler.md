# Bước 1: SM-2 → FSRS — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Thay lịch ôn SM-2 bằng FSRS (`fsrs==6.3.4`), giữ nguyên bảng `items`, API ôn và luồng học; tiến độ cũ được dựng lại bằng cách replay `review_logs`.

**Architecture:** `backend/app/srs.py` vẫn là chỗ duy nhất quyết định lịch, nay bọc `fsrs.Scheduler` (không learning/relearning step). `review_states` bỏ `interval_days`/`ease`, thêm cột FSRS. Migration `0009` replay log cũ qua FSRS với fuzzing tắt, không import `app.*`. `ReviewStateOut` đổi trường; frontend chỉ đổi câu chữ "10 phút".

**Tech Stack:** FastAPI, SQLAlchemy 2 async, Alembic, PostgreSQL, `fsrs` 6.3.4, pytest (Postgres thật), React/Vite (chỉ đổi text), openapi-typescript.

**Spec:** `docs/specs/2026-12-23-personal-knowledge-trainer-design.md` (mục 2, 4.1 dòng `review_states`, 4.4, 12, 13, 14 bước 1).

## Global Constraints

- Dependency: `fsrs==6.3.4` (pin chính xác), không thêm dependency nào khác.
- Scheduler của app: `Scheduler(learning_steps=(), relearning_steps=())`; `desired_retention=0.9`, trọng số mặc định, fuzzing bật.
- Migration replay dùng `Scheduler(learning_steps=(), relearning_steps=(), enable_fuzzing=False)` và **không import `app.*`**.
- `fsrs` chỉ nhận datetime UTC: mọi datetime đưa vào thư viện phải qua `.astimezone(UTC)`.
- `reps += 1` với mọi lượt; `lapses += 1` khi `again`.
- Grade → Rating: `again=1`, `hard=2`, `good=3`, `easy=4`.
- `state`: 1 Learning, 2 Review, 3 Relearning; dòng chưa có lượt ôn nào là Learning, `step=0`, `stability`/`difficulty` NULL.
- Câu quiz vẫn chỉ nhận `good`/`again` (giữ nguyên `backend/app/user/study.py:46-49`).
- Docs và `docs/architecture/openapi.json` + `web/src/api/schema.d.ts` cập nhật trong cùng commit thay đổi hành vi.
- Trước khi chạy migration trên DB thật: backup theo `docs/huong-dan-chay-server.md` / `deploy/backup`.

## Review Focus

1. Datetime từ Postgres về theo timezone của session (không phải `UTC` singleton): `schedule()` phải nhận được, không ném `ValueError`. Test ở Task 1 (`test_a_local_time_from_the_database_is_accepted`).
2. Dòng `review_states` được tạo chỉ với `due_at` (fixture trong `backend/tests/test_study.py:60-68`, `:94-108`): lượt ôn tiếp theo phải chạy như câu mới. Test ở Task 1 (`test_a_row_without_history_reviews_like_a_new_card`).
3. Ôn lại cùng một câu hai lần trong ngày (hai tab, double tap qua lock tuần tự): lịch phải ≥ 1 ngày, không về vài phút. Test ở Task 1 (`test_a_second_review_the_same_day_still_schedules_at_least_a_day_out`).
4. Scheduler production lỡ dùng mặc định thư viện (learning step 1m/10m): câu sai sẽ quay lại sau 1 phút. Test ở Task 1 (`test_the_app_scheduler_has_no_learning_steps`).
5. Dòng `review_states` cũ không có log nào (log bị mất): migration phải giữ `due_at`, không làm câu biến mất khỏi hàng đợi. Test ở Task 2 (`test_fsrs_migration_replays_review_logs`, item thứ hai).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `backend/pyproject.toml`, `backend/uv.lock` | Thêm `fsrs==6.3.4` |
| `backend/app/srs.py` | Wrapper FSRS: `Grade`, `SrsState`, `new_state`, `schedule` |
| `backend/tests/test_srs.py` | Viết lại cho FSRS |
| `backend/app/models/review.py` | Cột FSRS trên `ReviewState` |
| `backend/alembic/versions/0009_fsrs_review_states.py` | Thêm cột, replay log, bỏ cột SM-2 |
| `backend/app/reviews.py` | `apply_review` đọc/ghi cột FSRS |
| `backend/app/user/study.py` | `ReviewStateOut` đổi trường |
| `backend/tests/test_reviews.py`, `test_exam_attempts.py`, `test_migrations.py` | Cập nhật assert + test migration |
| `docs/architecture/openapi.json`, `web/src/api/schema.d.ts` | Sinh lại |
| `web/src/components/ExamRunner.tsx`, `web/src/pages/user/ReviewWrong.tsx` | Đổi câu "sau 10 phút" |
| `docs/architecture/srs.md`, `docs/huong-dan-su-dung.md`, `docs/README.md` | Docs |

---

### Task 1: Wrapper FSRS trong `srs.py`

**Files:**
- Modify: `backend/pyproject.toml` (khối `dependencies`), `backend/uv.lock`
- Modify: `backend/app/srs.py` (viết lại toàn bộ)
- Test: `backend/tests/test_srs.py` (viết lại toàn bộ)

**Interfaces:**
- Consumes: không.
- Produces (Task 2 dùng):
  - `Grade = Literal["again", "hard", "good", "easy"]`
  - `@dataclass(frozen=True) class SrsState: due_at: datetime; state: int = 1; step: int | None = 0; stability: float | None = None; difficulty: float | None = None; last_review: datetime | None = None; reps: int = 0; lapses: int = 0`
  - `def new_state(now: datetime) -> SrsState`
  - `def schedule(state: SrsState, grade: Grade, now: datetime, *, scheduler: Scheduler = SCHEDULER) -> SrsState`

- [ ] **Step 1: Thêm dependency**

Run: `cd backend && uv add fsrs==6.3.4`
Expected: `pyproject.toml` có dòng `"fsrs==6.3.4",` trong `dependencies`, `uv.lock` cập nhật.

- [ ] **Step 2: Viết test thất bại** — thay toàn bộ `backend/tests/test_srs.py`:

```python
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fsrs import Scheduler

from app.srs import SrsState, new_state, schedule

NOW = datetime(2026, 11, 3, 12, 0, tzinfo=UTC)
# Same configuration as the app, minus fuzzing, so intervals are exact.
EXACT = Scheduler(learning_steps=(), relearning_steps=(), enable_fuzzing=False)


def test_a_new_state_is_learning_and_due_now():
    state = new_state(NOW)

    assert (state.state, state.step, state.stability, state.difficulty) == (
        1,
        0,
        None,
        None,
    )
    assert (state.last_review, state.reps, state.lapses) == (None, 0, 0)
    assert state.due_at == NOW


@pytest.mark.parametrize(
    ("grade", "days"), [("again", 1), ("hard", 1), ("good", 2), ("easy", 8)]
)
def test_a_first_review_goes_straight_to_review_in_whole_days(grade, days):
    updated = schedule(new_state(NOW), grade, NOW, scheduler=EXACT)

    assert updated.state == 2 and updated.step is None
    assert updated.due_at == NOW + timedelta(days=days)
    assert updated.last_review == NOW
    assert updated.reps == 1


def test_good_on_time_grows_the_interval():
    first = schedule(new_state(NOW), "good", NOW, scheduler=EXACT)
    second = schedule(first, "good", first.due_at, scheduler=EXACT)

    assert second.due_at - first.due_at == timedelta(days=11)
    assert second.stability is not None and first.stability is not None
    assert second.stability > first.stability


def test_again_on_a_review_card_comes_back_tomorrow_and_counts_a_lapse():
    first = schedule(new_state(NOW), "good", NOW, scheduler=EXACT)
    lapsed = schedule(first, "again", first.due_at, scheduler=EXACT)

    assert lapsed.state == 2
    assert lapsed.due_at == first.due_at + timedelta(days=1)
    assert (lapsed.reps, lapsed.lapses) == (2, 1)
    assert lapsed.stability is not None and first.stability is not None
    assert lapsed.stability < first.stability


def test_a_local_time_from_the_database_is_accepted():
    hcm = ZoneInfo("Asia/Ho_Chi_Minh")
    local_now = NOW.astimezone(hcm)

    first = schedule(new_state(local_now), "good", local_now, scheduler=EXACT)
    second = schedule(first, "good", first.due_at.astimezone(hcm), scheduler=EXACT)

    assert second.due_at == first.due_at + timedelta(days=11)


def test_a_row_without_history_reviews_like_a_new_card():
    # What a row created with only due_at (column defaults) turns into.
    bare = SrsState(due_at=NOW - timedelta(hours=1))

    updated = schedule(bare, "good", NOW, scheduler=EXACT)

    assert updated.due_at == NOW + timedelta(days=2)


def test_a_second_review_the_same_day_still_schedules_at_least_a_day_out():
    first = schedule(new_state(NOW), "good", NOW, scheduler=EXACT)
    later = NOW + timedelta(minutes=5)

    repeat = schedule(first, "good", later, scheduler=EXACT)

    assert repeat.due_at - later >= timedelta(days=1)


def test_the_app_scheduler_has_no_learning_steps():
    # The library default would bring a failed new card back after 1 minute.
    updated = schedule(new_state(NOW), "again", NOW)

    assert updated.due_at == NOW + timedelta(days=1)
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `make test-backend` chỉ cho file này: `cd backend && uv run pytest tests/test_srs.py -q` (biến `QUIZZ_TEST_DATABASE_URL` lấy từ `.env`; nếu chạy ngoài Makefile thì `export` như dòng 30 của `Makefile`).
Expected: FAIL, `TypeError` về tham số `scheduler`/thuộc tính `state` của `SrsState`.

- [ ] **Step 4: Viết wrapper** — thay toàn bộ `backend/app/srs.py`:

```python
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from fsrs import Card, Rating, Scheduler, State

Grade = Literal["again", "hard", "good", "easy"]

_RATING: dict[Grade, Rating] = {
    "again": Rating.Again,
    "hard": Rating.Hard,
    "good": Rating.Good,
    "easy": Rating.Easy,
}

# No learning or relearning steps: every review schedules whole days, so a card
# comes back at most once a day and the daily queue never re-inserts cards.
SCHEDULER = Scheduler(learning_steps=(), relearning_steps=())


@dataclass(frozen=True)
class SrsState:
    due_at: datetime
    state: int = State.Learning.value
    step: int | None = 0
    stability: float | None = None
    difficulty: float | None = None
    last_review: datetime | None = None
    reps: int = 0
    lapses: int = 0


def new_state(now: datetime) -> SrsState:
    return SrsState(due_at=now)


def _utc(value: datetime | None) -> datetime | None:
    # fsrs rejects any datetime whose offset is not zero.
    return value.astimezone(UTC) if value is not None else None


def schedule(
    state: SrsState,
    grade: Grade,
    now: datetime,
    *,
    scheduler: Scheduler = SCHEDULER,
) -> SrsState:
    """The only place that decides when an item comes back."""
    card = Card(
        # Passing an id stops the library from sleeping 1 ms to mint one.
        card_id=0,
        state=State(state.state),
        step=state.step,
        stability=state.stability,
        difficulty=state.difficulty,
        due=state.due_at.astimezone(UTC),
        last_review=_utc(state.last_review),
    )
    updated, _ = scheduler.review_card(card, _RATING[grade], now.astimezone(UTC))
    return SrsState(
        due_at=updated.due,
        state=updated.state.value,
        step=updated.step,
        stability=updated.stability,
        difficulty=updated.difficulty,
        last_review=updated.last_review,
        reps=state.reps + 1,
        lapses=state.lapses + (1 if grade == "again" else 0),
    )
```

- [ ] **Step 5: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_srs.py -q`
Expected: PASS (11 test, tính cả 4 case parametrize).

- [ ] **Step 6: Commit**

```bash
git add backend/pyproject.toml backend/uv.lock backend/app/srs.py backend/tests/test_srs.py
git commit -m "feat(srs): wrap fsrs 6.3.4 without learning steps"
```

Ghi chú: sau commit này `backend/app/reviews.py` chưa khớp `SrsState` mới (mypy đỏ). Task 2 sửa ngay; không deploy giữa Task 1 và Task 2.

---

### Task 2: Cột FSRS, migration replay, `apply_review`, API

**Files:**
- Modify: `backend/app/models/review.py:1-38` (class `ReviewState` và import)
- Create: `backend/alembic/versions/0009_fsrs_review_states.py`
- Modify: `backend/app/reviews.py:1-73` (`apply_review`)
- Modify: `backend/app/user/study.py:26-34` (`ReviewStateOut`)
- Test: `backend/tests/test_reviews.py:27-28,53-56`, `backend/tests/test_exam_attempts.py:150-151`, `backend/tests/test_migrations.py` (thêm test)

**Interfaces:**
- Consumes: `SrsState`, `new_state`, `schedule`, `Grade` từ Task 1.
- Produces: `ReviewState` có `state: int`, `step: int | None`, `stability: float | None`, `difficulty: float | None`, `last_review: datetime | None` (không còn `interval_days`, `ease`); `ReviewStateOut` JSON `{item_id, due_at, state, step, stability, difficulty, last_review, reps, lapses}`. Task 3 sinh lại OpenAPI từ đây.

- [ ] **Step 1: Sửa test hiện có theo hành vi mới**

`backend/tests/test_reviews.py` dòng 27-28 thay bằng:

```python
    assert body["state"] == 2 and body["reps"] == 1 and body["lapses"] == 0
    assert body["last_review"] is not None and body["stability"] > 0
```

`backend/tests/test_reviews.py` dòng 53-56 (sau vòng `good, good, hard`) thay bằng:

```python
    body = resp.json()
    # Every review counts, including the hard one; none was a lapse.
    assert body["reps"] == 3 and body["lapses"] == 0
    assert body["state"] == 2
```

`backend/tests/test_exam_attempts.py` dòng 150-151 thay bằng:

```python
    assert wrong.lapses == 1 and wrong.reps == 1
    # No relearning steps: a wrong answer comes back tomorrow, not in 10 minutes.
    assert wrong.due_at > datetime.now(UTC) + timedelta(hours=23)
```

- [ ] **Step 2: Thêm test migration** — cuối `backend/tests/test_migrations.py`:

```python
def test_fsrs_migration_replays_review_logs():
    from datetime import UTC, datetime

    import psycopg
    import pytest

    from tests.conftest import _libpq_url

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    day0 = datetime(2026, 11, 3, 12, 0, tzinfo=UTC)
    command.downgrade(config, "0008")
    try:
        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            user_id = conn.execute(
                "insert into users (username, password_hash) "
                "values ('alice', 'x') returning id"
            ).fetchone()[0]
            topic_id = conn.execute(
                "insert into topics (name, slug) values ('T', 't') returning id"
            ).fetchone()[0]
            item_ids = [
                conn.execute(
                    "insert into items (topic_id, level, kind, content, status, "
                    "content_hash) values (%s, 'easy', 'flashcard', "
                    '\'{"front": "a", "back": "b"}\', \'published\', %s) '
                    "returning id",
                    (topic_id, content_hash),
                ).fetchone()[0]
                for content_hash in ("h1", "h2")
            ]
            for item_id, reps, lapses in ((item_ids[0], 1, 1), (item_ids[1], 4, 0)):
                conn.execute(
                    "insert into review_states (user_id, item_id, due_at, "
                    "interval_days, ease, reps, lapses) "
                    "values (%s, %s, %s, 3, 2.3, %s, %s)",
                    (user_id, item_id, datetime(2026, 12, 1, tzinfo=UTC), reps, lapses),
                )
            # Item 1 has a history; item 2 lost its logs and must keep due_at.
            for grade, day in (("good", 0), ("good", 2), ("again", 13)):
                conn.execute(
                    "insert into review_logs (user_id, item_id, grade, correct, "
                    "context, at) values (%s, %s, %s, %s, 'study', "
                    "%s::timestamptz + make_interval(days => %s))",
                    (user_id, item_ids[0], grade, grade != "again", day0, day),
                )

        command.upgrade(config, "head")

        with psycopg.connect(_libpq_url()) as conn:
            rows = {
                row[0]: row[1:]
                for row in conn.execute(
                    "select item_id, state, step, stability, difficulty, due_at, "
                    "last_review, reps, lapses from review_states"
                )
            }
            columns = {
                row[0]
                for row in conn.execute(
                    "select column_name from information_schema.columns "
                    "where table_name = 'review_states'"
                )
            }
    finally:
        command.upgrade(config, "head")

    state, step, stability, difficulty, due_at, last_review, reps, lapses = rows[
        item_ids[0]
    ]
    assert (state, step, reps, lapses) == (2, None, 3, 1)
    # Fuzzing is off in the migration, so the replay is exact and repeatable.
    assert stability == pytest.approx(1.5383, abs=1e-4)
    assert difficulty == pytest.approx(7.3922, abs=1e-4)
    assert due_at == datetime(2026, 11, 18, 12, 0, tzinfo=UTC)
    assert last_review == datetime(2026, 11, 16, 12, 0, tzinfo=UTC)

    assert rows[item_ids[1]] == (
        1,
        0,
        None,
        None,
        datetime(2026, 12, 1, tzinfo=UTC),
        None,
        4,
        0,
    )
    assert not {"interval_days", "ease"} & columns
```

Các số `1.5383`, `7.3922`, `2026-11-18`, `2026-11-16` đã tính bằng `fsrs` 6.3.4 với cấu hình replay (good ngày 0, good ngày 2, again ngày 13).

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_migrations.py tests/test_reviews.py tests/test_exam_attempts.py -q`
Expected: FAIL. `test_fsrs_migration_replays_review_logs` fail vì cột `state` không tồn tại; `test_reviews` fail với `KeyError: 'state'`.

- [ ] **Step 4: Sửa model** — trong `backend/app/models/review.py`, import thêm `Double, SmallInteger` từ `sqlalchemy`, và thay class `ReviewState`:

```python
class ReviewState(Base):
    __tablename__ = "review_states"
    __table_args__ = (
        CheckConstraint("state in (1, 2, 3)", name="state"),
        Index("ix_review_states_user_due", "user_id", "due_at"),
    )

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    item_id: Mapped[int] = mapped_column(
        ForeignKey("items.id", ondelete="CASCADE"), primary_key=True
    )
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # FSRS card: 1 Learning, 2 Review, 3 Relearning. A row with no review yet is
    # Learning at step 0 with no stability, which FSRS treats as a new card.
    state: Mapped[int] = mapped_column(SmallInteger, default=1, server_default="1")
    step: Mapped[int | None] = mapped_column(default=0, server_default="0")
    stability: Mapped[float | None] = mapped_column(Double)
    difficulty: Mapped[float | None] = mapped_column(Double)
    last_review: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reps: Mapped[int] = mapped_column(default=0, server_default="0")
    lapses: Mapped[int] = mapped_column(default=0, server_default="0")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
```

- [ ] **Step 5: Viết migration** — tạo `backend/alembic/versions/0009_fsrs_review_states.py`:

```python
"""fsrs review states

Revision ID: 0009
Revises: 0008
Create Date: 2026-12-23

Replays review_logs through FSRS to rebuild every review state. Self-contained:
it imports the pinned fsrs library but nothing from app.*, so later changes to
app/srs.py cannot change what this migration does. Back up before upgrading;
downgrade restores the SM-2 columns with approximate values only.
"""

from collections import defaultdict
from datetime import UTC, datetime
from typing import Any, Sequence, Union

import sqlalchemy as sa
from alembic import op
from fsrs import Card, Rating, Scheduler, State

revision: str = "0009"
down_revision: Union[str, Sequence[str], None] = "0008"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

RATING = {
    "again": Rating.Again,
    "hard": Rating.Hard,
    "good": Rating.Good,
    "easy": Rating.Easy,
}


def _replayed_states(bind: sa.Connection) -> list[dict[str, Any]]:
    # Fuzzing off: the same logs always give the same states.
    scheduler = Scheduler(
        learning_steps=(), relearning_steps=(), enable_fuzzing=False
    )
    history: dict[tuple[int, int], list[tuple[str, datetime]]] = defaultdict(list)
    for user_id, item_id, grade, at in bind.execute(
        sa.text(
            "select user_id, item_id, grade, at from review_logs "
            "order by user_id, item_id, at, id"
        )
    ):
        history[(user_id, item_id)].append((grade, at.astimezone(UTC)))

    updates = []
    for user_id, item_id in bind.execute(
        sa.text("select user_id, item_id from review_states")
    ):
        logs = history.get((user_id, item_id))
        if not logs:
            # No history to replay: keep due_at and the counters, start FSRS
            # from a new card (the column defaults) at the next review.
            continue
        card = Card(card_id=0, state=State.Learning, step=0, due=logs[0][1])
        for grade, at in logs:
            card, _ = scheduler.review_card(card, RATING[grade], at)
        updates.append(
            {
                "user_id": user_id,
                "item_id": item_id,
                "state": card.state.value,
                "step": card.step,
                "stability": card.stability,
                "difficulty": card.difficulty,
                "due_at": card.due,
                "last_review": card.last_review,
                "reps": len(logs),
                "lapses": sum(1 for grade, _ in logs if grade == "again"),
            }
        )
    return updates


def upgrade() -> None:
    op.add_column(
        "review_states",
        sa.Column("state", sa.SmallInteger(), server_default="1", nullable=False),
    )
    op.add_column(
        "review_states",
        sa.Column("step", sa.Integer(), server_default="0", nullable=True),
    )
    op.add_column("review_states", sa.Column("stability", sa.Double(), nullable=True))
    op.add_column("review_states", sa.Column("difficulty", sa.Double(), nullable=True))
    op.add_column(
        "review_states",
        sa.Column("last_review", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_review_states_state"), "review_states", "state in (1, 2, 3)"
    )

    bind = op.get_bind()
    updates = _replayed_states(bind)
    if updates:
        bind.execute(
            sa.text(
                "update review_states set state = :state, step = :step, "
                "stability = :stability, difficulty = :difficulty, "
                "due_at = :due_at, last_review = :last_review, reps = :reps, "
                "lapses = :lapses "
                "where user_id = :user_id and item_id = :item_id"
            ),
            updates,
        )

    op.drop_constraint(op.f("ck_review_states_ease"), "review_states", type_="check")
    op.drop_column("review_states", "interval_days")
    op.drop_column("review_states", "ease")


def downgrade() -> None:
    # Lossy: SM-2 ease is not recoverable from FSRS, so every card gets 2.5.
    op.add_column(
        "review_states",
        sa.Column("interval_days", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column(
        "review_states",
        sa.Column("ease", sa.Double(), server_default="2.5", nullable=False),
    )
    op.execute(
        "update review_states set interval_days = greatest(0, round("
        "extract(epoch from due_at - coalesce(last_review, due_at)) / 86400))"
    )
    op.create_check_constraint(
        op.f("ck_review_states_ease"), "review_states", "ease >= 1.3"
    )
    op.drop_constraint(op.f("ck_review_states_state"), "review_states", type_="check")
    for column in ("last_review", "difficulty", "stability", "step", "state"):
        op.drop_column("review_states", column)
```

- [ ] **Step 6: Sửa `apply_review`** — trong `backend/app/reviews.py`, thay đoạn từ `row = await db.get(ReviewState, (user_id, item_id))` tới hết khối `if row is None: ... else: ...` (dòng 33-62) bằng:

```python
    row = await db.get(ReviewState, (user_id, item_id))
    current = (
        SrsState(
            due_at=row.due_at,
            state=row.state,
            step=row.step,
            stability=row.stability,
            difficulty=row.difficulty,
            last_review=row.last_review,
            reps=row.reps,
            lapses=row.lapses,
        )
        if row is not None
        else new_state(now)
    )
    updated = schedule(current, grade, now)
    if row is None:
        row = ReviewState(user_id=user_id, item_id=item_id)
        db.add(row)
    row.due_at = updated.due_at
    row.state = updated.state
    row.step = updated.step
    row.stability = updated.stability
    row.difficulty = updated.difficulty
    row.last_review = updated.last_review
    row.reps = updated.reps
    row.lapses = updated.lapses
```

Khối `db.add(ReviewLog(...))` và `return row` phía sau giữ nguyên.

- [ ] **Step 7: Sửa `ReviewStateOut`** — trong `backend/app/user/study.py` dòng 26-34:

```python
class ReviewStateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    item_id: int
    due_at: datetime
    state: int
    step: int | None
    stability: float | None
    difficulty: float | None
    last_review: datetime | None
    reps: int
    lapses: int
```

- [ ] **Step 8: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_migrations.py tests/test_reviews.py tests/test_exam_attempts.py tests/test_study.py tests/test_srs.py -q`
Expected: PASS, gồm `test_migrations_match_the_models` (model khớp migration) và `test_fsrs_migration_replays_review_logs`.

- [ ] **Step 9: Commit**

```bash
git add backend/app/models/review.py backend/alembic/versions/0009_fsrs_review_states.py \
  backend/app/reviews.py backend/app/user/study.py \
  backend/tests/test_reviews.py backend/tests/test_exam_attempts.py backend/tests/test_migrations.py
git commit -m "feat(srs): store FSRS state and replay review logs in migration 0009"
```

---

### Task 3: Hợp đồng API, câu chữ UI, docs

**Files:**
- Modify (sinh lại): `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`
- Modify: `web/src/components/ExamRunner.tsx:290`, `web/src/pages/user/ReviewWrong.tsx:56`
- Modify: `docs/architecture/srs.md` (viết lại), `docs/huong-dan-su-dung.md:49,59-60,77`, `docs/README.md` (mục lục)

**Interfaces:**
- Consumes: `ReviewStateOut` từ Task 2.
- Produces: không.

- [ ] **Step 1: Sinh lại OpenAPI và type**

Run: `make openapi && pnpm --dir web run gen:api`
Expected: `openapi.json` và `schema.d.ts` thay `interval_days`/`ease` bằng `state`, `step`, `stability`, `difficulty`, `last_review` trong `ReviewStateOut`. Frontend không đọc hai trường cũ (chỉ xuất hiện trong `schema.d.ts`), nên không phải sửa code TS khác.

- [ ] **Step 2: Đổi câu chữ UI**

`web/src/components/ExamRunner.tsx:290`:

```tsx
        <p className="text-sm text-muted">Câu sai sẽ vào mục Ôn câu sai từ ngày mai.</p>
```

`web/src/pages/user/ReviewWrong.tsx:56`:

```tsx
        <Card>Chưa có câu sai nào đến hạn. Câu sai xuất hiện lại từ ngày hôm sau.</Card>
```

- [ ] **Step 3: Viết lại `docs/architecture/srs.md`**

```markdown
# SRS: cách tính lịch ôn

Hàm duy nhất quyết định lịch là `backend/app/srs.py:schedule(state, grade, now)`, bọc
thư viện [`fsrs`](https://github.com/open-spaced-repetition/py-fsrs) bản 6.3.4 (pin).
Đổi tham số ở đây, không rải logic sang router.

## Cấu hình

`Scheduler(learning_steps=(), relearning_steps=())`: `desired_retention = 0.9`, trọng số
mặc định của thư viện, fuzzing bật (chỉ áp cho khoảng ≥ 3 ngày). Không có learning step
nên mọi lượt chấm đều xếp lịch theo ngày: một câu gặp tối đa một lần mỗi ngày.

## Trạng thái

| Cột | Ý nghĩa |
|---|---|
| `state` | 1 Learning (chưa ôn lần nào), 2 Review, 3 Relearning (không dùng khi không có relearning step) |
| `step` | bước learning; `0` khi chưa ôn, `NULL` khi ở Review |
| `stability`, `difficulty` | tham số FSRS; `NULL` khi chưa ôn |
| `due_at`, `last_review` | lần đến hạn kế tiếp, lần ôn gần nhất |
| `reps` | số lượt ôn (mọi grade) |
| `lapses` | số lần chấm `again`; `> 0` thì câu vào **Câu sai** khi đến hạn |

Grade → rating: `again=1`, `hard=2`, `good=3`, `easy=4`. Câu quiz chỉ nhận `good` (đúng)
hoặc `again` (sai); `hard`/`easy` chỉ dành cho thẻ.

## Ví dụ (fuzzing tắt)

| Lượt | Lần gặp sau |
|---|---|
| Câu mới: `again` / `hard` / `good` / `easy` | 1 / 1 / 2 / 8 ngày |
| `good` rồi `good` đúng hạn | thêm 11 ngày |
| `good` rồi `again` đúng hạn | 1 ngày |

## Migration từ SM-2

Migration `0009` replay toàn bộ `review_logs` theo thời gian qua FSRS (fuzzing tắt) để
dựng lại `review_states`; dòng không có log giữ `due_at` và bắt đầu như câu mới ở lượt
ôn kế tiếp. Migration không import `app.*`. Backup trước khi upgrade: downgrade chỉ
khôi phục cột SM-2 với giá trị xấp xỉ (`ease = 2.5`).
```

- [ ] **Step 4: Sửa hướng dẫn sử dụng**

`docs/huong-dan-su-dung.md:49`: thay `(sai quay lại sau 10 phút)` bằng `(sai quay lại từ ngày hôm sau)`.

`docs/huong-dan-su-dung.md:59-60`: thay câu `Mức quyết định lần gặp sau: Lại → 10 phút nữa, Được → 1 ngày, 3 ngày, rồi giãn theo \`ease\`.` bằng:

```markdown
  **Lại** (phím 1), **Khó** (2), **Được** (3), **Dễ** (4). Mức quyết định lần gặp sau theo
  FSRS: câu mới Lại/Khó → 1 ngày, Được → 2 ngày, Dễ → khoảng 8 ngày; nhớ tốt thì khoảng
  cách giãn dần (xem [SRS](architecture/srs.md)).
```

`docs/huong-dan-su-dung.md:77`: thay `Câu sai tự vào **Câu sai** sau 10 phút.` bằng `Câu sai tự vào **Câu sai** từ ngày hôm sau.`

`docs/README.md`: thêm dòng vào cuối mục lục:

```markdown
- [Plan 8: bước 1, SM-2 → FSRS](plans/2026-12-23-fsrs-scheduler.md)
```

- [ ] **Step 5: Chạy check toàn bộ**

Run: `make check && make test`
Expected: xanh. `check:api` trong `make check-web` xác nhận `schema.d.ts` khớp `openapi.json`.

- [ ] **Step 6: Commit**

```bash
git add docs/architecture/openapi.json web/src/api/schema.d.ts \
  web/src/components/ExamRunner.tsx web/src/pages/user/ReviewWrong.tsx \
  docs/architecture/srs.md docs/huong-dan-su-dung.md docs/README.md
git commit -m "docs(srs): document FSRS scheduling and next-day wrong queue"
```

---

## Deploy

1. Backup DB theo `docs/huong-dan-chay-server.md`.
2. Deploy như thường lệ; `alembic upgrade head` chạy `0009`.
3. Mở **Hôm nay** và **Câu sai**: số câu đến hạn có thể khác trước vì lịch được tính lại từ log.
