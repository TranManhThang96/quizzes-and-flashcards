# Bước 6: Planner ngân sách ngày + insights theo concept — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `GET /api/study/queue` trả kế hoạch ngày có ngân sách phút (bình thường/ngày bận), tạm dừng concept mới khi tồn đọng, kiểm tra chéo, interleaving; Today hiện thẻ kế hoạch + nút "Hôm nay bận"; admin sửa ba giới hạn của user; Insights liệt kê concept với mastery và blind spot.

**Architecture:** Logic chọn câu là hàm thuần `select_plan`/`interleave` trong `backend/app/planner.py`, nhận ứng viên đã lấy sẵn nên test được bằng dãy tường minh. Phần SQL gồm chuỗi đúng liên tiếp và `concept_mastery` (module `backend/app/mastery.py`), các truy vấn ứng viên và `plan_day` trong `planner.py`. Router `study.py` đổi `GET /api/study/queue` sang object `DayPlan`; `StudySession`/`StudyCard` không đổi vì vẫn nhận từng card. Web đổi `userApi.queue` sang object, thêm `PlanCard` ở Today và `ConceptSection` ở Insights. Không có migration.

**Tech Stack:** FastAPI, SQLAlchemy 2 async (window function, `DISTINCT ON`), pydantic v2, pytest (Postgres thật), React 19 + TanStack Query + Tailwind 4, Vitest, Playwright, openapi-typescript.

**Spec:** `docs/specs/2026-12-23-personal-knowledge-trainer-design.md` (mục 7.2, 7.3, 8 phần concept, 9.3 users, 11 Today/Insights, 13, 14 bước 6). Hợp đồng tên: `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` mục "Sau bước 6". Plan này giả định bước 1-5 đã xong đúng hợp đồng (bước 3: `Question`, `Concept`, `Attempt`, `ReviewState.question_id`, `public_content`, `QueueCardOut`, `UserPatch` có ba trường giới hạn).

## Global Constraints

- Ước lượng giây/câu (`ESTIMATE_SECONDS`): flashcard 20, vocab 20, mcq 30, true_false 30, short_answer 90, scenario 180.
- Ngân sách: `mode=normal` dùng `users.daily_minutes` (mặc định 15), `mode=busy` dùng `users.busy_minutes` (mặc định 5). Ngày bận vẫn dùng cùng công thức concept mới (`daily_new_concepts - introduced_today`).
- Thứ tự ưu tiên: (1) câu đến hạn: concept có blind spot gần đây trước, rồi `lapses` giảm dần, rồi `due_at` tăng dần; (2) cross-check; (3) câu chưa làm của concept đã giới thiệu, mastery thấp trước, cùng mastery theo `FORMAT_ORDER` (flashcard, vocab, mcq, true_false, short_answer, scenario); (4) concept mới, mỗi concept một câu mastery thấp nhất.
- `CROSS_CHECK_STREAK = 2`; đúng liên tiếp = chuỗi attempt `correct=true` gần nhất, bỏ qua attempt `grade IS NULL`; concept mastery = `mastery_level` cao nhất của câu có chuỗi ≥ 2, tính cả câu `archived`, chưa có thì 0.
- `introduced_today` = số concept có attempt đầu tiên trong ngày theo `APP_TIMEZONE`, mọi context kể cả `exam`.
- Tạm dừng nạp mới: tổng ước lượng của **toàn bộ** câu đến hạn **>** ngân sách (nghiêm ngặt) thì bỏ nhóm concept mới, `paused_new=true`; UI chỉ hiện thông báo trung tính, không đỏ, không cảnh báo mất streak.
- Cửa sổ blind spot dùng `INSIGHTS_WINDOW_DAYS = 30`, `BLIND_SPOT_MIN_CONFIDENCE = 3` từ `app/insights.py` (bước 2).
- Giới hạn user do admin sửa: `daily_minutes` 1..240, `daily_new_concepts` 0..50, `busy_minutes` 1..60 (mặc định 15/5/5).
- Card trong queue không lộ `answer`, `back`, `explanation`, `reference_answer`, `key_points`, `tradeoffs` (qua `public_content`).
- Không thêm dependency, không thêm migration, không thêm endpoint mới (chỉ đổi `GET /api/study/queue` và `GET /api/insights/knowledge`); `GET /api/review/wrong` giữ nguyên; `/api/stats` giữ nguyên trừ `new_remaining`.
- Sửa API thì sinh lại `docs/architecture/openapi.json` + `web/src/api/schema.d.ts` trong cùng commit (`make openapi && pnpm --dir web run gen:api`).

**Quyết định diễn giải (spec để ngỏ):**

1. Luôn đưa ít nhất một câu nếu có ứng viên, kể cả khi câu đầu tiên một mình đã vượt ngân sách (ví dụ `scenario` 180s với ngày bận 1 phút). Câu thứ hai trở đi dừng ngay khi cộng thêm sẽ vượt ngân sách (không nhảy cóc sang câu rẻ hơn, để giữ đúng thứ tự ưu tiên).
2. "Câu mức mastery cao nhất gần đó" (cross-check) hiểu là **mức cao hơn gần nhất** mức mastery hiện tại của concept: chọn câu published chưa có `review_states` với `mastery_level` nhỏ nhất trong các mức `>` mastery hiện tại (cùng mức: theo `FORMAT_ORDER`, rồi `id`).
3. Mỗi concept chỉ góp tối đa **một** câu chưa làm vào kế hoạch một ngày (cross-check hoặc next_level, không cả hai), để không dồn cả bốn mức của một concept vào một buổi.
4. Concept mới chọn theo `concepts.id` tăng dần (xác định, test được), không ngẫu nhiên.
5. `GET /api/study/queue` lấy toàn bộ câu đến hạn để biết có tồn đọng hay không; `limit` chỉ cắt danh sách trả về. Web luôn gửi `limit=100` để Today và Study thấy cùng một kế hoạch.

## Review Focus

1. Câu quá hạn nhiều tuần phải xuất hiện đúng một lần, tốn một suất ước lượng, không nhân đôi hàng đợi. Test ở Task 3 (`test_a_card_overdue_for_weeks_is_planned_once_and_costs_one_slot`).
2. Câu đầu tiên đắt hơn cả ngân sách (scenario 3 phút, ngày bận 1 phút) không được làm kế hoạch rỗng: người học vẫn nhận một câu. Test ở Task 2 (`test_the_first_card_is_kept_when_it_alone_exceeds_the_budget`).
3. Làm đề thi hôm nay đã "giới thiệu" concept nên phải trừ vào hạn mức concept mới của ngày. Test ở Task 3 (`test_an_exam_attempt_today_uses_up_the_new_concept_quota`).
4. Câu tự luận đang chờ người học xác nhận grade (`grade` NULL) không được làm đứt hay tính vào chuỗi đúng liên tiếp. Test ở Task 1 (`test_pending_open_answers_do_not_break_a_streak`).
5. Queue mới dựng card từ `PlanCandidate` nên dễ quên lọc đáp án: card mcq/short_answer không được chứa `answer`/`reference_answer`. Test ở Task 3 (`test_queue_items_never_carry_answers`).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `backend/app/mastery.py` (mới) | `MASTERY_STREAK`, `question_streaks`, `concept_mastery`; tách riêng để `insights.py` và `planner.py` không import vòng. `planner.py` import lại `concept_mastery` nên `from app.planner import concept_mastery` vẫn đúng hợp đồng roadmap |
| `backend/app/insights.py` | Thêm `blind_spot_concept_ids`, `ConceptInsight`, `TopicInsight.concepts` |
| `backend/app/planner.py` | Hằng số, `PlanCandidate`, `DayPlan`, `select_plan`, `interleave`, `pick_cross_check`, truy vấn ứng viên, `introduced_concepts_today`, `plan_day`; xoá `build_queue` |
| `backend/app/user/study.py` | `DayPlanOut`, `GET /api/study/queue?mode=`, `reason` thêm `cross_check` |
| `backend/app/reviews.py` | `stats().new_remaining` dùng `introduced_concepts_today` |
| `backend/app/admin/users.py` | Giới hạn `ge`/`le` của ba trường |
| `backend/app/user/insights.py` | `ConceptInsightOut`, `TopicInsightOut.concepts` |
| `backend/tests/planner_seed.py` (mới) | Helper seed concept/question/state/attempt cho các test planner |
| `backend/tests/test_mastery.py`, `test_planner_select.py`, `test_planner_cross_check.py`, `test_study_plan_api.py`, `test_insights_concepts.py` (mới) | Test mới |
| `backend/tests/test_study.py`, `test_admin_users.py` | Cập nhật theo response object và giới hạn |
| `docs/architecture/openapi.json`, `web/src/api/schema.d.ts` | Sinh lại |
| `web/src/api/types.ts`, `web/src/api/endpoints.ts` | `DayPlan`, `QueueCard` lấy từ `items`, `userApi.queue` trả `DayPlan` |
| `web/src/lib/queue.ts` (+ test), `web/src/lib/plan.ts` (+ test) | Tóm tắt theo `reason`; câu chữ thẻ kế hoạch |
| `web/src/components/app/PlanCard.tsx` | Thẻ kế hoạch + công tắc "Hôm nay bận" |
| `web/src/pages/user/Today.tsx`, `Study.tsx` | Dùng `DayPlan`, tham số `mode` |
| `web/src/lib/userLimits.ts` (+ test), `web/src/pages/admin/Users.tsx` | Ba ô giới hạn |
| `web/src/lib/concepts.ts` (+ test), `web/src/components/app/ConceptSection.tsx`, `web/src/pages/user/Insights.tsx` | Danh sách concept |
| `web/e2e/planner.spec.ts` (mới) | E2E ngày bận + concept trong Insights |
| `docs/architecture/srs.md`, `frontend.md`, `docs/huong-dan-su-dung.md`, `docs/README.md`, `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` | Docs, trạng thái bước |

---

### Task 1: Chuỗi đúng liên tiếp, `concept_mastery`, blind spot theo concept

**Files:**
- Create: `backend/app/mastery.py`
- Create: `backend/tests/planner_seed.py`
- Modify: `backend/app/insights.py` (thêm `blind_spot_concept_ids` cuối file; đảm bảo import `Attempt`, `Question` từ `app.models` và `timedelta`)
- Test: `backend/tests/test_mastery.py` (mới)

**Interfaces:**
- Consumes: `Attempt`, `Question`, `Concept`, `ReviewState`, `User` (bước 3); `INSIGHTS_WINDOW_DAYS`, `BLIND_SPOT_MIN_CONFIDENCE` (bước 2); `parse_content`, `content_hash`, `content_key` (bước 3).
- Produces (Task 2, 3, 5 dùng):
  - `app/mastery.py`: `MASTERY_STREAK = 2`; `async def question_streaks(db: AsyncSession, *, user_id: int, question_ids: Sequence[int]) -> dict[int, int]` (mọi id đều có khoá, 0 nếu chưa có attempt đã chấm); `async def concept_mastery(db: AsyncSession, *, user_id: int, concept_ids: Sequence[int]) -> dict[int, int]` (mọi id đều có khoá, 0 nếu chưa vững mức nào).
  - `app/insights.py`: `async def blind_spot_concept_ids(db: AsyncSession, *, user_id: int, now: datetime) -> set[int]`.
  - `tests/planner_seed.py`: `seed_concept(app, topic_id, title=None) -> Concept`, `seed_question(app, *, topic_id, concept_id, format="flashcard", mastery_level=1, level="easy", status="published") -> Question`, `seed_state(app, *, user_id, question_id, due_at, lapses=0) -> None`, `seed_attempt(app, *, user_id, question_id, correct, at, confidence=3, context="study", graded=True) -> None`, `set_limits(app, user_id, **limits) -> None`.

- [ ] **Step 1: Viết helper seed** — tạo `backend/tests/planner_seed.py`:

```python
"""Seed helpers for the planner tests: concepts, questions, states, attempts.

They write straight through the ORM so a test controls every timestamp; the
HTTP layer is not involved.
"""

from datetime import datetime
from typing import Any
from uuid import uuid4

from fastapi import FastAPI
from sqlalchemy import update

from app.content import content_hash, content_key, parse_content
from app.models import Attempt, Concept, Question, ReviewState, User


def _content(format: str, token: str) -> dict[str, Any]:
    return {
        "flashcard": {"front": f"Front {token}", "back": "Back"},
        "vocab": {
            "word": f"word-{token}",
            "part_of_speech": "noun",
            "meaning": "nghĩa",
            "ipa": "",
            "examples": [],
        },
        "mcq": {
            "prompt": f"2 + 2? ({token})",
            "options": ["3", "4"],
            "answer": "4",
            "explanation": "Bốn",
        },
        "true_false": {
            "prompt": f"Đúng hay sai? ({token})",
            "options": ["Đúng", "Sai"],
            "answer": "Đúng",
            "explanation": "",
        },
        "short_answer": {
            "prompt": f"Giải thích ({token})",
            "reference_answer": "Đáp án mẫu",
            "key_points": ["ý chính"],
            "explanation": "",
        },
        "scenario": {
            "situation": f"Tình huống {token}",
            "prompt": "Bạn xử lý thế nào?",
            "reference_answer": "Đáp án mẫu",
            "key_points": ["ý chính"],
            "tradeoffs": [],
            "explanation": "",
        },
    }[format]


async def seed_concept(
    app: FastAPI, topic_id: int, title: str | None = None
) -> Concept:
    async with app.state.sessionmaker() as session:
        concept = Concept(
            topic_id=topic_id, title=title or f"Concept {uuid4().hex[:8]}"
        )
        session.add(concept)
        await session.commit()
        return concept


async def seed_question(
    app: FastAPI,
    *,
    topic_id: int,
    concept_id: int,
    format: str = "flashcard",
    mastery_level: int = 1,
    level: str = "easy",
    status: str = "published",
) -> Question:
    parsed = parse_content(format, _content(format, uuid4().hex[:8]))
    async with app.state.sessionmaker() as session:
        question = Question(
            topic_id=topic_id,
            concept_id=concept_id,
            format=format,
            mastery_level=mastery_level,
            level=level,
            content=parsed.model_dump(),
            content_key=content_key(format, parsed),
            content_hash=content_hash(format, parsed),
            status=status,
        )
        session.add(question)
        await session.commit()
        return question


async def seed_state(
    app: FastAPI,
    *,
    user_id: int,
    question_id: int,
    due_at: datetime,
    lapses: int = 0,
) -> None:
    async with app.state.sessionmaker() as session:
        session.add(
            ReviewState(
                user_id=user_id,
                question_id=question_id,
                due_at=due_at,
                lapses=lapses,
            )
        )
        await session.commit()


async def seed_attempt(
    app: FastAPI,
    *,
    user_id: int,
    question_id: int,
    correct: bool | None,
    at: datetime,
    confidence: int | None = 3,
    context: str = "study",
    graded: bool = True,
) -> None:
    """`graded=False` is an open answer still waiting for the learner's grade."""
    async with app.state.sessionmaker() as session:
        session.add(
            Attempt(
                user_id=user_id,
                question_id=question_id,
                context=context,
                confidence=confidence,
                correct=correct if graded else None,
                grade=("good" if correct else "again") if graded else None,
                at=at,
            )
        )
        await session.commit()


async def set_limits(app: FastAPI, user_id: int, **limits: int) -> None:
    async with app.state.sessionmaker() as session:
        await session.execute(update(User).where(User.id == user_id).values(**limits))
        await session.commit()
```

- [ ] **Step 2: Viết test thất bại** — tạo `backend/tests/test_mastery.py`:

```python
from datetime import UTC, datetime, timedelta

import pytest

from app.insights import (
    BLIND_SPOT_MIN_CONFIDENCE,
    INSIGHTS_WINDOW_DAYS,
    blind_spot_concept_ids,
)
from app.mastery import MASTERY_STREAK, concept_mastery, question_streaks
from tests.planner_seed import seed_attempt, seed_concept, seed_question

T0 = datetime(2026, 12, 1, 8, 0, tzinfo=UTC)
NOW = datetime(2026, 12, 23, 12, 0, tzinfo=UTC)


def day(n: int) -> datetime:
    return T0 + timedelta(days=n)


async def _setup(app, make_user, make_topic, *, format="flashcard", mastery=1):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    concept = await seed_concept(app, topic.id)
    question = await seed_question(
        app,
        topic_id=topic.id,
        concept_id=concept.id,
        format=format,
        mastery_level=mastery,
    )
    return user, topic, concept, question


async def _streak(app, user_id: int, question_id: int) -> int:
    async with app.state.sessionmaker() as s:
        result = await question_streaks(
            s, user_id=user_id, question_ids=[question_id]
        )
    return result[question_id]


def test_the_streak_threshold_matches_the_spec():
    assert MASTERY_STREAK == 2


@pytest.mark.parametrize(
    ("outcomes", "expected"),
    [
        ([], 0),
        ([True], 1),
        ([True, True, True], 3),
        ([True, True, False], 0),
        ([False, True], 1),
        ([True, True, False, True, True], 2),
    ],
)
async def test_the_streak_is_the_latest_run_of_correct_attempts(
    app, make_user, make_topic, outcomes, expected
):
    user, _, _, question = await _setup(app, make_user, make_topic)
    for index, correct in enumerate(outcomes):
        await seed_attempt(
            app, user_id=user.id, question_id=question.id, correct=correct, at=day(index)
        )

    assert await _streak(app, user.id, question.id) == expected


@pytest.mark.parametrize(
    ("outcomes", "expected"),
    [
        ([True, True, None], 2),
        ([True, False, None, True, True], 2),
        ([None, None], 0),
    ],
)
async def test_pending_open_answers_do_not_break_a_streak(
    app, make_user, make_topic, outcomes, expected
):
    # None = an open answer whose grade the learner has not confirmed yet.
    user, _, _, question = await _setup(
        app, make_user, make_topic, format="short_answer", mastery=3
    )
    for index, correct in enumerate(outcomes):
        await seed_attempt(
            app,
            user_id=user.id,
            question_id=question.id,
            correct=bool(correct),
            graded=correct is not None,
            at=day(index),
        )

    assert await _streak(app, user.id, question.id) == expected


async def test_one_users_attempts_do_not_count_for_another(
    app, make_user, make_topic
):
    alice, _, _, question = await _setup(app, make_user, make_topic)
    bob = await make_user("bob")
    for index in range(3):
        await seed_attempt(
            app, user_id=bob.id, question_id=question.id, correct=True, at=day(index)
        )

    assert await _streak(app, alice.id, question.id) == 0


async def test_concept_mastery_is_the_highest_level_with_a_streak_of_two(
    app, make_user, make_topic
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    concept = await seed_concept(app, topic.id)
    other = await seed_concept(app, topic.id)
    untouched = await seed_concept(app, topic.id)
    levels = {}
    for level, format in ((1, "flashcard"), (2, "mcq"), (3, "short_answer")):
        levels[level] = await seed_question(
            app,
            topic_id=topic.id,
            concept_id=concept.id,
            format=format,
            mastery_level=level,
        )
    lone = await seed_question(
        app, topic_id=topic.id, concept_id=other.id, mastery_level=2, format="mcq"
    )
    # Level 1: two right in a row. Level 2: right, right, then a miss.
    # Level 3: a single right answer. Mastery of the concept is therefore 1.
    for index, correct in enumerate((True, True)):
        await seed_attempt(
            app, user_id=user.id, question_id=levels[1].id, correct=correct, at=day(index)
        )
    for index, correct in enumerate((True, True, False)):
        await seed_attempt(
            app, user_id=user.id, question_id=levels[2].id, correct=correct, at=day(index)
        )
    await seed_attempt(
        app, user_id=user.id, question_id=levels[3].id, correct=True, at=day(0)
    )
    await seed_attempt(
        app, user_id=user.id, question_id=lone.id, correct=True, at=day(0)
    )

    async with app.state.sessionmaker() as s:
        result = await concept_mastery(
            s, user_id=user.id, concept_ids=[concept.id, other.id, untouched.id]
        )

    assert result == {concept.id: 1, other.id: 0, untouched.id: 0}


async def test_an_archived_question_still_counts_towards_mastery(
    app, make_user, make_topic
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    concept = await seed_concept(app, topic.id)
    archived = await seed_question(
        app,
        topic_id=topic.id,
        concept_id=concept.id,
        format="mcq",
        mastery_level=2,
        status="archived",
    )
    for index in range(2):
        await seed_attempt(
            app, user_id=user.id, question_id=archived.id, correct=True, at=day(index)
        )

    async with app.state.sessionmaker() as s:
        result = await concept_mastery(s, user_id=user.id, concept_ids=[concept.id])

    assert result == {concept.id: 2}


async def test_concept_mastery_of_no_concepts_is_empty(app, make_user):
    user = await make_user("alice")

    async with app.state.sessionmaker() as s:
        assert await concept_mastery(s, user_id=user.id, concept_ids=[]) == {}


async def _blind(app, user_id: int) -> set[int]:
    async with app.state.sessionmaker() as s:
        return await blind_spot_concept_ids(s, user_id=user_id, now=NOW)


def test_the_blind_spot_constants_are_the_ones_the_planner_relies_on():
    assert (INSIGHTS_WINDOW_DAYS, BLIND_SPOT_MIN_CONFIDENCE) == (30, 3)


async def test_a_blind_spot_concept_needs_a_confident_miss_inside_the_window(
    app, make_user, make_topic
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    confident_miss = await seed_concept(app, topic.id)
    guessed_miss = await seed_concept(app, topic.id)
    confident_hit = await seed_concept(app, topic.id)
    stale = await seed_concept(app, topic.id)
    for concept, confidence, correct, at in (
        (confident_miss, 3, False, NOW - timedelta(days=2)),
        (guessed_miss, 2, False, NOW - timedelta(days=2)),
        (confident_hit, 4, True, NOW - timedelta(days=2)),
        (stale, 4, False, NOW - timedelta(days=30, minutes=1)),
    ):
        question = await seed_question(
            app, topic_id=topic.id, concept_id=concept.id
        )
        await seed_attempt(
            app,
            user_id=user.id,
            question_id=question.id,
            correct=correct,
            confidence=confidence,
            at=at,
        )

    assert await _blind(app, user.id) == {confident_miss.id}


async def test_a_blind_spot_on_an_archived_question_is_not_actionable(
    app, make_user, make_topic
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    concept = await seed_concept(app, topic.id)
    archived = await seed_question(
        app, topic_id=topic.id, concept_id=concept.id, status="archived"
    )
    await seed_attempt(
        app,
        user_id=user.id,
        question_id=archived.id,
        correct=False,
        confidence=4,
        at=NOW - timedelta(days=1),
    )

    assert await _blind(app, user.id) == set()
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_mastery.py -q`
Expected: FAIL khi import: `ModuleNotFoundError: No module named 'app.mastery'`.

- [ ] **Step 4: Viết `backend/app/mastery.py`**

```python
from collections.abc import Sequence
from typing import Any

from sqlalchemy import ColumnElement, Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Attempt, Question

# Consecutive correct answers on one question before it counts as mastered.
MASTERY_STREAK = 2


def _streaks(user_id: int, scope: ColumnElement[bool] | None = None) -> Select[Any]:
    """(question_id, streak): the length of the newest run of correct attempts.

    Attempts without a grade (an open answer the learner has not confirmed)
    are skipped, so they neither extend nor break a run. Number the graded
    attempts newest first; the run ends just before the first miss, or covers
    every attempt when there is no miss.
    """
    conditions = [Attempt.user_id == user_id, Attempt.grade.is_not(None)]
    if scope is not None:
        conditions.append(scope)
    graded = (
        select(
            Attempt.question_id,
            Attempt.correct,
            func.row_number()
            .over(
                partition_by=Attempt.question_id,
                order_by=(Attempt.at.desc(), Attempt.id.desc()),
            )
            .label("rn"),
        )
        .where(*conditions)
        .cte("graded")
    )
    first_miss = func.min(graded.c.rn).filter(graded.c.correct.is_(False))
    return select(
        graded.c.question_id,
        func.coalesce(first_miss - 1, func.count()).label("streak"),
    ).group_by(graded.c.question_id)


async def question_streaks(
    db: AsyncSession, *, user_id: int, question_ids: Sequence[int]
) -> dict[int, int]:
    result = dict.fromkeys(question_ids, 0)
    if not question_ids:
        return result
    rows = await db.execute(
        _streaks(user_id, Attempt.question_id.in_(question_ids))
    )
    result.update({question_id: streak for question_id, streak in rows})
    return result


async def concept_mastery(
    db: AsyncSession, *, user_id: int, concept_ids: Sequence[int]
) -> dict[int, int]:
    """Highest mastery_level with a streak of MASTERY_STREAK; 0 when none.

    Archived questions count: a concept does not forget what was answered on
    a question the admin later retired.
    """
    result = dict.fromkeys(concept_ids, 0)
    if not concept_ids:
        return result
    in_scope = Attempt.question_id.in_(
        select(Question.id).where(Question.concept_id.in_(concept_ids))
    )
    streaks = _streaks(user_id, in_scope).subquery("streaks")
    rows = await db.execute(
        select(Question.concept_id, func.max(Question.mastery_level))
        .join(streaks, streaks.c.question_id == Question.id)
        .where(streaks.c.streak >= MASTERY_STREAK)
        .group_by(Question.concept_id)
    )
    result.update({concept_id: level for concept_id, level in rows})
    return result
```

- [ ] **Step 5: Thêm `blind_spot_concept_ids`** — cuối `backend/app/insights.py`:

```python
async def blind_spot_concept_ids(
    db: AsyncSession, *, user_id: int, now: datetime
) -> set[int]:
    """Concepts with a confident wrong answer in the last 30 days.

    Same rule as the blind-spot list (confidence >= 3, wrong, published
    question) so the planner and the Insights page agree.
    """
    since = now - timedelta(days=INSIGHTS_WINDOW_DAYS)
    rows = await db.execute(
        select(Question.concept_id)
        .join(Attempt, Attempt.question_id == Question.id)
        .where(
            Attempt.user_id == user_id,
            Attempt.at >= since,
            Attempt.confidence >= BLIND_SPOT_MIN_CONFIDENCE,
            Attempt.correct.is_(False),
            Question.status == "published",
        )
        .distinct()
    )
    return set(rows.scalars())
```

- [ ] **Step 6: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_mastery.py tests/test_insights.py -q`
Expected: PASS.

- [ ] **Step 7: Kiểm tra backend**

Run: `make check-backend`
Expected: ruff + mypy xanh.

- [ ] **Step 8: Commit**

```bash
git add backend/app/mastery.py backend/app/insights.py \
  backend/tests/planner_seed.py backend/tests/test_mastery.py
git commit -m "feat(planner): consecutive-correct streaks, concept mastery and blind-spot concepts"
```

---

### Task 2: Hàm thuần `select_plan` và `interleave`

**Files:**
- Modify: `backend/app/planner.py` (thêm khối hằng số, `PlanCandidate`, `Selection`, `select_plan`, `interleave` ngay sau phần import; không đụng `build_queue` của bước 3, Task 3 mới thay nó)
- Test: `backend/tests/test_planner_select.py` (mới)

**Interfaces:**
- Consumes: `MASTERY_STREAK` từ Task 1.
- Produces (Task 3 dùng):
  - `ESTIMATE_SECONDS: dict[str, int]`, `CROSS_CHECK_STREAK: int`, `FORMAT_ORDER: tuple[str, ...]`, `Reason = Literal["due", "cross_check", "next_level", "new_concept"]`.
  - `@dataclass(frozen=True) class PlanCandidate: question_id: int; concept_id: int; topic_id: int; format: str; mastery_level: int; reason: Reason; due_at: datetime | None = None; lapses: int = 0; blind_spot: bool = False` với property `estimate_seconds -> int`.
  - `@dataclass(frozen=True) class Selection: cards: list[PlanCandidate]; estimated_seconds: int; paused_new: bool`.
  - `def select_plan(*, due: Sequence[PlanCandidate], cross_check: Sequence[PlanCandidate], next_level: Sequence[PlanCandidate], new_concepts: Sequence[PlanCandidate], budget_seconds: int, new_quota: int) -> Selection`.
  - `def interleave(cards: Sequence[PlanCandidate]) -> list[PlanCandidate]`.

- [ ] **Step 1: Viết test thất bại** — tạo `backend/tests/test_planner_select.py`:

```python
from datetime import UTC, datetime, timedelta

import pytest

from app.planner import (
    CROSS_CHECK_STREAK,
    ESTIMATE_SECONDS,
    FORMAT_ORDER,
    PlanCandidate,
    interleave,
    select_plan,
)

T0 = datetime(2026, 12, 20, 8, 0, tzinfo=UTC)


def cand(
    qid: int,
    *,
    reason: str = "due",
    format: str = "flashcard",
    concept: int | None = None,
    topic: int = 1,
    mastery: int = 1,
    due_hours: int | None = 0,
    lapses: int = 0,
    blind: bool = False,
) -> PlanCandidate:
    return PlanCandidate(
        question_id=qid,
        concept_id=concept if concept is not None else qid,
        topic_id=topic,
        format=format,
        mastery_level=mastery,
        reason=reason,  # type: ignore[arg-type]
        due_at=None if due_hours is None else T0 + timedelta(hours=due_hours),
        lapses=lapses,
        blind_spot=blind,
    )


def plan(**kwargs):
    base = {
        "due": [],
        "cross_check": [],
        "next_level": [],
        "new_concepts": [],
        "budget_seconds": 900,
        "new_quota": 5,
    }
    base.update(kwargs)
    return select_plan(**base)


def ids(selection) -> list[int]:
    return [c.question_id for c in selection.cards]


def test_the_constants_match_the_spec():
    assert ESTIMATE_SECONDS == {
        "flashcard": 20,
        "vocab": 20,
        "mcq": 30,
        "true_false": 30,
        "short_answer": 90,
        "scenario": 180,
    }
    assert CROSS_CHECK_STREAK == 2
    assert FORMAT_ORDER == (
        "flashcard",
        "vocab",
        "mcq",
        "true_false",
        "short_answer",
        "scenario",
    )


def test_the_budget_cuts_the_list_when_the_next_card_would_not_fit():
    due = [cand(1), cand(2), cand(3)]

    selection = plan(due=due, budget_seconds=50)

    assert ids(selection) == [1, 2]
    assert selection.estimated_seconds == 40


def test_the_first_card_is_kept_when_it_alone_exceeds_the_budget():
    # A 3-minute scenario on a 1-minute busy day: an empty plan would tell the
    # learner there is nothing to do while a card is due.
    selection = plan(due=[cand(1, format="scenario")], budget_seconds=60)

    assert ids(selection) == [1]
    assert selection.estimated_seconds == 180


def test_the_second_card_is_not_forced_in_over_the_budget():
    due = [cand(1, format="scenario"), cand(2)]

    selection = plan(due=due, budget_seconds=60)

    assert ids(selection) == [1]


def test_selection_stops_at_the_first_card_that_does_not_fit_instead_of_skipping():
    # 90 fits in 115; the scenario (180) does not; the cheap flashcard behind it
    # would fit but must not jump the queue ahead of higher priority cards.
    due = [cand(1, format="short_answer"), cand(2, format="scenario"), cand(3)]

    selection = plan(due=due, budget_seconds=115)

    assert ids(selection) == [1]
    assert selection.estimated_seconds == 90


def test_a_card_that_exactly_fills_the_budget_fits():
    selection = plan(due=[cand(1), cand(2), cand(3)], budget_seconds=60)

    assert ids(selection) == [1, 2, 3]
    assert selection.estimated_seconds == 60


def test_nothing_to_study_gives_an_empty_unpaused_plan():
    selection = plan()

    assert (selection.cards, selection.estimated_seconds) == ([], 0)
    assert selection.paused_new is False


def test_a_backlog_over_the_budget_pauses_new_concepts():
    # 5 due x 20s = 100s > 60s. The whole backlog counts, not only what fits.
    due = [cand(i) for i in range(1, 6)]
    new = [cand(10, reason="new_concept", due_hours=None)]

    selection = plan(due=due, new_concepts=new, budget_seconds=60)

    assert selection.paused_new is True
    assert ids(selection) == [1, 2, 3]


def test_a_backlog_exactly_equal_to_the_budget_does_not_pause():
    due = [cand(1), cand(2), cand(3)]
    new = [cand(10, reason="new_concept", due_hours=None)]

    selection = plan(due=due, new_concepts=new, budget_seconds=60)

    assert selection.paused_new is False
    assert ids(selection) == [1, 2, 3]


def test_a_paused_plan_also_drops_new_concepts_when_budget_is_left():
    # The backlog is large but the plan has no due card that fits first: new
    # concepts must still be left out.
    due = [cand(1, format="scenario"), cand(2, format="scenario")]
    new = [cand(10, reason="new_concept", due_hours=None)]

    selection = plan(due=due, new_concepts=new, budget_seconds=200)

    assert selection.paused_new is True
    assert 10 not in ids(selection)


def test_new_concepts_follow_the_quota_in_concept_order():
    new = [
        cand(30, reason="new_concept", concept=3, due_hours=None),
        cand(10, reason="new_concept", concept=1, due_hours=None),
        cand(20, reason="new_concept", concept=2, due_hours=None),
    ]

    assert ids(plan(new_concepts=new, new_quota=2)) == [10, 20]
    assert ids(plan(new_concepts=new, new_quota=0)) == []


def test_a_negative_quota_adds_nothing():
    new = [cand(10, reason="new_concept", due_hours=None)]

    assert ids(plan(new_concepts=new, new_quota=-3)) == []


def test_due_cards_are_ordered_blind_spot_then_lapses_then_oldest_due():
    due = [
        cand(1, due_hours=1),
        cand(2, due_hours=5, lapses=3),
        cand(3, due_hours=9, blind=True),
        cand(4, due_hours=0, lapses=3),
        cand(5, due_hours=2, blind=True, lapses=1),
    ]

    # Blind spots first (more lapses first), then lapses, then oldest due.
    assert ids(plan(due=due)) == [5, 3, 4, 2, 1]


def test_groups_come_in_priority_order_due_cross_check_next_level_new():
    selection = plan(
        due=[cand(1)],
        cross_check=[cand(2, reason="cross_check", due_hours=None, mastery=3)],
        next_level=[cand(3, reason="next_level", due_hours=None, mastery=2)],
        new_concepts=[cand(4, reason="new_concept", due_hours=None)],
    )

    assert ids(selection) == [1, 2, 3, 4]


def test_next_level_cards_go_by_mastery_then_format_order():
    next_level = [
        cand(1, reason="next_level", due_hours=None, mastery=3, format="short_answer"),
        cand(2, reason="next_level", due_hours=None, mastery=2, format="true_false"),
        cand(3, reason="next_level", due_hours=None, mastery=2, format="mcq"),
        cand(4, reason="next_level", due_hours=None, mastery=1, format="vocab"),
        cand(5, reason="next_level", due_hours=None, mastery=1, format="flashcard"),
    ]

    assert ids(plan(next_level=next_level)) == [5, 4, 3, 2, 1]


def test_a_concept_gets_one_unseen_card_a_day_and_cross_check_wins():
    cross = [cand(1, reason="cross_check", due_hours=None, concept=7, mastery=3)]
    nxt = [
        cand(2, reason="next_level", due_hours=None, concept=7, mastery=2),
        cand(3, reason="next_level", due_hours=None, concept=8, mastery=2),
        cand(4, reason="next_level", due_hours=None, concept=8, mastery=3),
    ]

    selection = plan(cross_check=cross, next_level=nxt)

    assert ids(selection) == [1, 3]


def seq(*pairs: tuple[int, int, int]) -> list[PlanCandidate]:
    """(question_id, topic_id, concept_id)."""
    return [cand(q, topic=t, concept=c) for q, t, c in pairs]


def test_interleave_separates_cards_of_the_same_topic():
    cards = seq((1, 1, 1), (2, 1, 2), (3, 2, 3), (4, 2, 4))

    assert [c.question_id for c in interleave(cards)] == [1, 3, 2, 4]


def test_interleave_keeps_a_sequence_that_already_alternates():
    cards = seq((1, 1, 1), (2, 2, 2), (3, 1, 3), (4, 2, 4))

    assert [c.question_id for c in interleave(cards)] == [1, 2, 3, 4]


def test_interleave_keeps_priority_order_when_only_one_topic_exists():
    cards = seq((3, 1, 1), (1, 1, 2), (2, 1, 3))

    assert [c.question_id for c in interleave(cards)] == [3, 1, 2]


def test_interleave_never_places_two_cards_of_one_concept_side_by_side():
    # Same topic everywhere: only the concept can differ.
    cards = seq((1, 1, 1), (2, 1, 1), (3, 1, 2), (4, 1, 2))

    assert [c.question_id for c in interleave(cards)] == [1, 3, 2, 4]


def test_interleave_prefers_a_different_topic_over_a_different_concept():
    cards = seq((1, 1, 1), (2, 1, 2), (3, 2, 3))

    # After card 1 both 2 (other concept) and 3 (other topic) qualify; the
    # topic change wins, then 2 follows.
    assert [c.question_id for c in interleave(cards)] == [1, 3, 2]


def test_interleave_falls_back_to_priority_order_at_the_tail():
    cards = seq((1, 1, 1), (2, 1, 2), (3, 1, 3), (4, 2, 4))

    # 1, then 4 (only other topic), then the same-topic remainder in order.
    assert [c.question_id for c in interleave(cards)] == [1, 4, 2, 3]


def test_interleave_does_not_mutate_its_input_and_handles_empty():
    cards = seq((1, 1, 1), (2, 1, 2), (3, 2, 3))
    before = list(cards)

    interleave(cards)

    assert cards == before
    assert interleave([]) == []


@pytest.mark.parametrize("fmt", sorted(ESTIMATE_SECONDS))
def test_every_format_has_an_estimate(fmt):
    assert cand(1, format=fmt).estimate_seconds == ESTIMATE_SECONDS[fmt]
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_planner_select.py -q`
Expected: FAIL khi import: `ImportError: cannot import name 'CROSS_CHECK_STREAK' from 'app.planner'`.

- [ ] **Step 3: Viết phần thuần** — `backend/app/planner.py`: thêm vào danh sách import đầu file `from collections.abc import Sequence`, `from dataclasses import dataclass`, `from typing import Literal` (nếu chưa có) và `from app.mastery import MASTERY_STREAK`, rồi chèn ngay sau import:

```python
# Seconds a learner is expected to spend on one card. The budget is spent in
# these units, so it measures planned effort, not a wall clock.
ESTIMATE_SECONDS: dict[str, int] = {
    "flashcard": 20,
    "vocab": 20,
    "mcq": 30,
    "true_false": 30,
    "short_answer": 90,
    "scenario": 180,
}
# Consecutive correct answers on one question that open the next mastery level.
CROSS_CHECK_STREAK = MASTERY_STREAK
# Cheapest, most basic format first; used to break ties at the same mastery.
FORMAT_ORDER: tuple[str, ...] = (
    "flashcard",
    "vocab",
    "mcq",
    "true_false",
    "short_answer",
    "scenario",
)

Reason = Literal["due", "cross_check", "next_level", "new_concept"]


@dataclass(frozen=True)
class PlanCandidate:
    """A question the planner may hand out today; no content, only what ranks it."""

    question_id: int
    concept_id: int
    topic_id: int
    format: str
    mastery_level: int
    reason: Reason
    due_at: datetime | None = None
    lapses: int = 0
    blind_spot: bool = False

    @property
    def estimate_seconds(self) -> int:
        return ESTIMATE_SECONDS[self.format]


@dataclass(frozen=True)
class Selection:
    cards: list[PlanCandidate]
    estimated_seconds: int
    paused_new: bool


def _by_priority_tier(card: PlanCandidate) -> tuple[int, int, int]:
    return (
        card.mastery_level,
        FORMAT_ORDER.index(card.format),
        card.question_id,
    )


def _due_order(card: PlanCandidate) -> tuple[bool, int, datetime, int]:
    assert card.due_at is not None
    # A recent blind spot first, then the most lapsed, then the longest overdue.
    return (not card.blind_spot, -card.lapses, card.due_at, card.question_id)


def select_plan(
    *,
    due: Sequence[PlanCandidate],
    cross_check: Sequence[PlanCandidate],
    next_level: Sequence[PlanCandidate],
    new_concepts: Sequence[PlanCandidate],
    budget_seconds: int,
    new_quota: int,
) -> Selection:
    """Order the candidates and keep as many as the budget allows.

    Every due card counts towards the backlog test, not only the ones that fit:
    a backlog bigger than the budget pauses new concepts. At least one card is
    always kept when any exists, even if it alone costs more than the budget.
    """
    backlog_seconds = sum(card.estimate_seconds for card in due)
    paused_new = backlog_seconds > budget_seconds

    ordered = sorted(due, key=_due_order)
    ordered += sorted(cross_check, key=_by_priority_tier)
    seen_concepts = {card.concept_id for card in cross_check}
    for card in sorted(next_level, key=_by_priority_tier):
        # One unseen card per concept per day; cross-check already took it.
        if card.concept_id not in seen_concepts:
            seen_concepts.add(card.concept_id)
            ordered.append(card)
    if not paused_new and new_quota > 0:
        ordered += sorted(new_concepts, key=lambda c: (c.concept_id, c.question_id))[
            :new_quota
        ]

    chosen: list[PlanCandidate] = []
    total = 0
    for card in ordered:
        # Stop at the first card that does not fit instead of skipping it, so
        # a cheap low-priority card never jumps ahead of an expensive one.
        if chosen and total + card.estimate_seconds > budget_seconds:
            break
        chosen.append(card)
        total += card.estimate_seconds
    return Selection(cards=chosen, estimated_seconds=total, paused_new=paused_new)


def interleave(cards: Sequence[PlanCandidate]) -> list[PlanCandidate]:
    """Greedy reorder: avoid neighbours from one topic, then from one concept.

    Each step takes the earliest remaining card whose topic differs from the
    previous card; failing that, whose concept differs; failing that, simply
    the earliest. With nothing to separate, the input order is kept.
    """
    remaining = list(cards)
    result: list[PlanCandidate] = []
    while remaining:
        pick = 0
        if result:
            previous = result[-1]
            by_topic = next(
                (i for i, c in enumerate(remaining) if c.topic_id != previous.topic_id),
                None,
            )
            by_concept = next(
                (
                    i
                    for i, c in enumerate(remaining)
                    if c.concept_id != previous.concept_id
                ),
                None,
            )
            if by_topic is not None:
                pick = by_topic
            elif by_concept is not None:
                pick = by_concept
        result.append(remaining.pop(pick))
    return result
```

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_planner_select.py -q`
Expected: PASS (toàn bộ, gồm 6 case của `test_every_format_has_an_estimate`).

- [ ] **Step 5: Kiểm tra backend**

Run: `make check-backend`
Expected: ruff + mypy xanh. (Nếu mypy phàn nàn `assert card.due_at is not None` bị ruff `B011`, giữ nguyên: B011 chỉ cấm `assert False`.)

- [ ] **Step 6: Commit**

```bash
git add backend/app/planner.py backend/tests/test_planner_select.py
git commit -m "feat(planner): pure budget selection and interleaving"
```

---

### Task 3: `plan_day`, `GET /api/study/queue?mode=` trả `DayPlan`

**Files:**
- Modify: `backend/app/planner.py` (thêm `DayPlan`, `PlanMode`, `pick_cross_check`, các truy vấn ứng viên, `introduced_concepts_today`, `plan_day`; xoá `build_queue`)
- Modify: `backend/app/user/study.py` (`DayPlanOut`, route `GET /study/queue`, `QueueCardOut.reason` thêm `cross_check`)
- Modify: `backend/app/reviews.py` (`stats().new_remaining` cùng công thức với planner, nếu bước 3 chưa làm)
- Modify (sinh lại): `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`
- Test: `backend/tests/test_study_plan_api.py` (mới), `backend/tests/test_planner_cross_check.py` (mới), `backend/tests/test_study.py` (các test đọc `/api/study/queue`)

**Interfaces:**
- Consumes: Task 1 (`concept_mastery`, `blind_spot_concept_ids`, helper `tests/planner_seed.py`), Task 2 (`select_plan`, `interleave`, `PlanCandidate`, `Reason`, `FORMAT_ORDER`), bước 3 (`QueueCard`, `public_content`, `User.daily_minutes/daily_new_concepts/busy_minutes`, `Concept`, `Question`, `Attempt`, `ReviewState.question_id`).
- Produces (Task 4 và docs dùng):
  - `PlanMode = Literal["normal", "busy"]`.
  - `@dataclass(frozen=True) class DayPlan: budget_minutes: int; estimated_minutes: int; paused_new: bool; cards: list[QueueCard]`.
  - `def pick_cross_check(unseen: Sequence[PlanCandidate], mastery: Mapping[int, int]) -> list[PlanCandidate]`.
  - `async def introduced_concepts_today(db: AsyncSession, user_id: int, now: datetime, tz: ZoneInfo) -> int` (thân hàm thay thế bản của bước 3).
  - `async def plan_day(db: AsyncSession, *, user: User, now: datetime, tz: ZoneInfo, mode: PlanMode, limit: int, topic_id: int | None = None, level: str | None = None) -> DayPlan`.
  - HTTP: `GET /api/study/queue?mode=normal|busy&topic_id=&level=&limit=` → `DayPlanOut {budget_minutes: int, estimated_minutes: int, paused_new: bool, count: int, items: [QueueCardOut]}`; `QueueCardOut.reason ∈ {"due","cross_check","next_level","new_concept"}`.

Giả định về bước 3 (đọc code thật trước khi sửa): `QueueCard` là dataclass `QueueCard(question: Question, concept_title: str, topic_name: str, due_at: datetime | None, is_new: bool, reason: str)` import được từ `app.planner`; `introduced_concepts_today` nằm trong `planner.py`. Chạy `grep -n "class QueueCard\|def introduced_concepts_today\|def build_queue" backend/app/*.py` để xác nhận; lệch tên trường thì sửa cho khớp khi chép code dưới đây, không đổi hợp đồng HTTP.

- [ ] **Step 1: Viết test thuần cho cross-check** — tạo `backend/tests/test_planner_cross_check.py`:

```python
from app.planner import CROSS_CHECK_STREAK, PlanCandidate, pick_cross_check


def unseen(
    qid: int, concept: int, mastery: int, format: str = "flashcard"
) -> PlanCandidate:
    return PlanCandidate(
        question_id=qid,
        concept_id=concept,
        topic_id=1,
        format=format,
        mastery_level=mastery,
        reason="next_level",
    )


def picked(cards, mastery):
    return {c.concept_id: c.question_id for c in pick_cross_check(cards, mastery)}


def test_the_streak_is_the_same_threshold_as_mastery():
    assert CROSS_CHECK_STREAK == 2


def test_a_concept_without_a_mastered_level_has_no_cross_check():
    cards = [unseen(1, 10, 2)]

    assert pick_cross_check(cards, {10: 0}) == []


def test_the_nearest_higher_unseen_level_is_chosen():
    cards = [unseen(1, 10, 4, "scenario"), unseen(2, 10, 2, "mcq"), unseen(3, 10, 3)]

    result = pick_cross_check(cards, {10: 1})

    assert [(c.question_id, c.reason) for c in result] == [(2, "cross_check")]


def test_unseen_cards_at_or_below_the_mastered_level_do_not_qualify():
    cards = [unseen(1, 10, 1), unseen(2, 10, 2, "mcq")]

    assert pick_cross_check(cards, {10: 2}) == []


def test_same_level_ties_follow_the_format_order_and_concepts_are_independent():
    cards = [
        unseen(1, 10, 2, "true_false"),
        unseen(2, 10, 2, "mcq"),
        unseen(3, 11, 3, "short_answer"),
    ]

    assert picked(cards, {10: 1, 11: 2}) == {10: 2, 11: 3}
```

- [ ] **Step 2: Viết test API thất bại** — tạo `backend/tests/test_study_plan_api.py`:

```python
from datetime import UTC, datetime, timedelta

import pytest

from tests.conftest import login
from tests.planner_seed import (
    seed_attempt,
    seed_concept,
    seed_question,
    seed_state,
    set_limits,
)


async def _login(client, make_user, username="alice"):
    user = await make_user(username, "correct-horse")
    await login(client, username, "correct-horse")
    return user


async def _due(
    app, user, topic, count, *, format="flashcard", mastery=1, age_hours=0
):
    """`count` published questions, one concept each, due oldest first.

    `age_hours` shifts the whole group into the past, so one group can be
    strictly older than another.
    """
    now = datetime.now(UTC)
    made = []
    for index in range(count):
        concept = await seed_concept(app, topic.id)
        question = await seed_question(
            app,
            topic_id=topic.id,
            concept_id=concept.id,
            format=format,
            mastery_level=mastery,
        )
        await seed_state(
            app,
            user_id=user.id,
            question_id=question.id,
            due_at=now - timedelta(hours=age_hours + count - index),
        )
        made.append(question)
    return made


async def _plan(client, **params) -> dict:
    resp = await client.get("/api/study/queue", params=params)
    assert resp.status_code == 200, resp.text
    return resp.json()


def _ids(plan: dict) -> list[int]:
    return [item["question_id"] for item in plan["items"]]


async def test_the_daily_budget_cuts_the_plan(client, make_user, make_topic, app):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    await set_limits(app, user.id, daily_minutes=1)
    questions = await _due(app, user, topic, 4)

    plan = await _plan(client)

    # 4 flashcards x 20s = 80s; 60s of budget keeps the three oldest.
    assert (plan["budget_minutes"], plan["estimated_minutes"]) == (1, 1)
    assert plan["count"] == 3 == len(plan["items"])
    assert _ids(plan) == [q.id for q in questions[:3]]


async def test_busy_mode_uses_the_busy_budget(client, make_user, make_topic, app):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    await set_limits(app, user.id, daily_minutes=15, busy_minutes=1)
    await _due(app, user, topic, 4, format="mcq", mastery=2)

    normal = await _plan(client)
    busy = await _plan(client, mode="busy")

    assert (normal["budget_minutes"], normal["count"]) == (15, 4)
    assert normal["estimated_minutes"] == 2
    assert (busy["budget_minutes"], busy["estimated_minutes"]) == (1, 1)
    assert busy["count"] == 2


async def test_a_backlog_over_the_budget_pauses_new_concepts(
    client, make_user, make_topic, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    await set_limits(app, user.id, daily_minutes=1)
    await _due(app, user, topic, 4)
    fresh = await seed_concept(app, topic.id)
    await seed_question(app, topic_id=topic.id, concept_id=fresh.id)

    plan = await _plan(client)

    assert plan["paused_new"] is True
    assert {item["reason"] for item in plan["items"]} == {"due"}


async def test_a_backlog_that_fits_lets_new_concepts_in(
    client, make_user, make_topic, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    await set_limits(app, user.id, daily_minutes=2)
    await _due(app, user, topic, 4)
    fresh = await seed_concept(app, topic.id)
    question = await seed_question(app, topic_id=topic.id, concept_id=fresh.id)

    plan = await _plan(client)

    assert plan["paused_new"] is False
    assert question.id in _ids(plan)
    [new] = [i for i in plan["items"] if i["reason"] == "new_concept"]
    assert (new["is_new"], new["due_at"]) == (True, None)


async def test_an_exam_attempt_today_uses_up_the_new_concept_quota(
    client, make_user, make_topic, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    await set_limits(app, user.id, daily_new_concepts=2)
    concepts = [await seed_concept(app, topic.id) for _ in range(3)]
    questions = [
        await seed_question(app, topic_id=topic.id, concept_id=c.id)
        for c in concepts
    ]
    now = datetime.now(UTC)
    # The first concept was met in an exam today: it is no longer new, and it
    # consumes one of the two slots. Submitting an exam also leaves a state.
    await seed_attempt(
        app, user_id=user.id, question_id=questions[0].id, correct=True,
        at=now, context="exam", confidence=None,
    )
    await seed_state(
        app, user_id=user.id, question_id=questions[0].id,
        due_at=now + timedelta(days=2),
    )

    plan = await _plan(client)

    assert [(i["concept_id"], i["reason"]) for i in plan["items"]] == [
        (concepts[1].id, "new_concept")
    ]
    stats = (await client.get("/api/stats")).json()
    assert stats["new_remaining"] == 1


async def test_a_concept_met_on_an_earlier_day_does_not_use_todays_quota(
    client, make_user, make_topic, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    await set_limits(app, user.id, daily_new_concepts=1)
    old = await seed_concept(app, topic.id)
    old_question = await seed_question(app, topic_id=topic.id, concept_id=old.id)
    fresh = await seed_concept(app, topic.id)
    fresh_question = await seed_question(app, topic_id=topic.id, concept_id=fresh.id)
    now = datetime.now(UTC)
    await seed_attempt(
        app, user_id=user.id, question_id=old_question.id, correct=True,
        at=now - timedelta(days=2),
    )
    await seed_state(
        app, user_id=user.id, question_id=old_question.id,
        due_at=now + timedelta(days=3),
    )

    plan = await _plan(client)

    assert _ids(plan) == [fresh_question.id]
    assert (await client.get("/api/stats")).json()["new_remaining"] == 1


async def test_cross_check_needs_two_correct_in_a_row(
    client, make_user, make_topic, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    concept = await seed_concept(app, topic.id)
    low = await seed_question(app, topic_id=topic.id, concept_id=concept.id)
    high = await seed_question(
        app, topic_id=topic.id, concept_id=concept.id, format="mcq", mastery_level=2
    )
    now = datetime.now(UTC)
    await seed_state(
        app, user_id=user.id, question_id=low.id, due_at=now + timedelta(days=1)
    )

    async def reason_of_high() -> str:
        plan = await _plan(client)
        [item] = plan["items"]
        assert item["question_id"] == high.id and item["is_new"] is True
        return item["reason"]

    await seed_attempt(
        app, user_id=user.id, question_id=low.id, correct=True,
        at=now - timedelta(days=3),
    )
    assert await reason_of_high() == "next_level"

    await seed_attempt(
        app, user_id=user.id, question_id=low.id, correct=True,
        at=now - timedelta(days=2),
    )
    assert await reason_of_high() == "cross_check"

    # A later miss breaks the run: the higher level goes back to being a
    # plain "next level" card.
    await seed_attempt(
        app, user_id=user.id, question_id=low.id, correct=False,
        at=now - timedelta(days=1),
    )
    assert await reason_of_high() == "next_level"


async def test_a_card_overdue_for_weeks_is_planned_once_and_costs_one_slot(
    client, make_user, make_topic, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    await set_limits(app, user.id, daily_minutes=1)
    now = datetime.now(UTC)
    made = []
    for days in (40, 20, 1):
        concept = await seed_concept(app, topic.id)
        question = await seed_question(app, topic_id=topic.id, concept_id=concept.id)
        await seed_state(
            app, user_id=user.id, question_id=question.id,
            due_at=now - timedelta(days=days),
        )
        made.append(question)

    plan = await _plan(client)

    # No catch-up: three cards cost 60s whatever their age, and each appears once.
    assert _ids(plan) == [q.id for q in made]
    assert (plan["estimated_minutes"], plan["paused_new"]) == (1, False)


async def test_due_cards_of_a_blind_spot_concept_come_first(
    client, make_user, make_topic, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    older, newer = await _due(app, user, topic, 2)
    await seed_attempt(
        app, user_id=user.id, question_id=newer.id, correct=False, confidence=4,
        at=datetime.now(UTC) - timedelta(days=1),
    )

    plan = await _plan(client)

    assert _ids(plan) == [newer.id, older.id]


async def test_the_plan_alternates_topics_when_it_can(
    client, make_user, make_topic, app
):
    user = await _login(client, make_user)
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    # Both math cards are older than both english cards, so priority order alone
    # would give math, math, english, english.
    await _due(app, user, math, 2, age_hours=10)
    await _due(app, user, english, 2)

    plan = await _plan(client)

    topics = [item["topic_id"] for item in plan["items"]]
    assert topics == [math.id, english.id, math.id, english.id]


async def test_queue_items_never_carry_answers(client, make_user, make_topic, app):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    await _due(app, user, topic, 1, format="mcq", mastery=2)
    await _due(app, user, topic, 1, format="short_answer", mastery=3)
    await _due(app, user, topic, 1, format="scenario", mastery=4)

    plan = await _plan(client)

    assert plan["count"] == 3
    for item in plan["items"]:
        assert set(item["content"]) <= {"prompt", "options", "situation"}
    assert "Đáp án mẫu" not in str(plan) and "Bốn" not in str(plan)


async def test_filters_and_limit_still_apply(client, make_user, make_topic, app):
    user = await _login(client, make_user)
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    await _due(app, user, math, 3)
    [only] = await _due(app, user, english, 1)

    by_topic = await _plan(client, topic_id=english.id)
    limited = await _plan(client, limit=2)

    assert _ids(by_topic) == [only.id]
    assert limited["count"] == 2


@pytest.mark.parametrize("params", [{"mode": "weekend"}, {"limit": 0}])
async def test_invalid_parameters_are_rejected(client, make_user, params):
    await _login(client, make_user)

    assert (await client.get("/api/study/queue", params=params)).status_code == 422


async def test_the_queue_requires_login(client):
    assert (await client.get("/api/study/queue")).status_code == 401
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_planner_cross_check.py tests/test_study_plan_api.py -q`
Expected: FAIL. File đầu: `ImportError: cannot import name 'pick_cross_check'`; file API: `TypeError`/`KeyError: 'items'` (queue vẫn trả list).

- [ ] **Step 4: Viết phần SQL của planner** — `backend/app/planner.py`: bổ sung import (`Mapping` từ `collections.abc`; `replace` từ `dataclasses`; `Any` từ `typing`; `ZoneInfo` từ `zoneinfo`; `Select, exists, func, select` từ `sqlalchemy`; `aliased` từ `sqlalchemy.orm`; `AsyncSession`; `day_start` từ `app.clock`; `blind_spot_concept_ids` từ `app.insights`; `concept_mastery` từ `app.mastery`; `Attempt, Concept, Question, ReviewState, Topic, User` từ `app.models`), xoá `build_queue` cùng import chỉ nó dùng, rồi thêm cuối file:

```python
PlanMode = Literal["normal", "busy"]

# A question with the concept and topic names the queue card shows.
_Row = tuple[Question, str, str]


@dataclass(frozen=True)
class DayPlan:
    budget_minutes: int
    estimated_minutes: int
    paused_new: bool
    cards: list[QueueCard]


def to_minutes(seconds: int) -> int:
    """Whole minutes, rounded up: 20 seconds of work still reads as 1 minute."""
    return -(-seconds // 60)


def pick_cross_check(
    unseen: Sequence[PlanCandidate], mastery: Mapping[int, int]
) -> list[PlanCandidate]:
    """Per concept, the nearest unseen level above the mastered one.

    `mastery` comes from `concept_mastery`, which already demands a streak of
    CROSS_CHECK_STREAK, so a concept with mastery >= 1 qualifies.
    """
    best: dict[int, PlanCandidate] = {}
    for card in unseen:
        mastered = mastery.get(card.concept_id, 0)
        if mastered < 1 or card.mastery_level <= mastered:
            continue
        current = best.get(card.concept_id)
        if current is None or _by_priority_tier(card) < _by_priority_tier(current):
            best[card.concept_id] = card
    return [replace(card, reason="cross_check") for card in best.values()]


def _introduced_ids(user_id: int) -> Select[Any]:
    # Aliased: this select is nested in queries that already read `questions`,
    # and an un-aliased table would be auto-correlated away and break the join.
    asked = aliased(Question)
    return (
        select(asked.concept_id)
        .join(Attempt, Attempt.question_id == asked.id)
        .where(Attempt.user_id == user_id)
    )


def _seen(user_id: int, question: Any = Question) -> Any:
    """EXISTS (a review state of this user for `question`); correlated on purpose."""
    return exists().where(
        ReviewState.user_id == user_id, ReviewState.question_id == question.id
    )


def _questions() -> Select[Any]:
    return (
        select(Question, Concept.title, Topic.name)
        .join(Concept, Concept.id == Question.concept_id)
        .join(Topic, Topic.id == Question.topic_id)
        .where(Question.status == "published")
    )


def _scoped(
    stmt: Select[Any],
    topic_id: int | None,
    level: str | None,
    question: Any = Question,
) -> Select[Any]:
    if topic_id is not None:
        stmt = stmt.where(question.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(question.level == level)
    return stmt


def _candidate(
    question: Question,
    reason: Reason,
    *,
    due_at: datetime | None = None,
    lapses: int = 0,
    blind_spot: bool = False,
) -> PlanCandidate:
    return PlanCandidate(
        question_id=question.id,
        concept_id=question.concept_id,
        topic_id=question.topic_id,
        format=question.format,
        mastery_level=question.mastery_level,
        reason=reason,
        due_at=due_at,
        lapses=lapses,
        blind_spot=blind_spot,
    )


async def introduced_concepts_today(
    db: AsyncSession, user_id: int, now: datetime, tz: ZoneInfo
) -> int:
    """Concepts whose first attempt, in any context (exams included), is today."""
    first_attempts = (
        select(Question.concept_id)
        .join(Attempt, Attempt.question_id == Question.id)
        .where(Attempt.user_id == user_id)
        .group_by(Question.concept_id)
        .having(func.min(Attempt.at) >= day_start(now, tz))
        .subquery()
    )
    return (
        await db.execute(select(func.count()).select_from(first_attempts))
    ).scalar_one()


async def _new_concept_rows(
    db: AsyncSession,
    *,
    user_id: int,
    quota: int,
    topic_id: int | None,
    level: str | None,
) -> list[_Row]:
    """The lowest tier question of each of the first `quota` untouched concepts."""
    candidate = aliased(Question)
    fresh = _scoped(
        select(candidate.concept_id).where(
            candidate.status == "published",
            ~_seen(user_id, candidate),
            candidate.concept_id.not_in(_introduced_ids(user_id)),
        ),
        topic_id,
        level,
        candidate,
    )
    fresh = fresh.distinct().order_by(candidate.concept_id).limit(quota)
    stmt = _scoped(
        _questions().where(~_seen(user_id), Question.concept_id.in_(fresh)),
        topic_id,
        level,
    )
    best: dict[int, _Row] = {}
    for row in (await db.execute(stmt)).all():
        question = row[0]
        current = best.get(question.concept_id)
        if current is None or (
            (question.mastery_level, FORMAT_ORDER.index(question.format), question.id)
            < (
                current[0].mastery_level,
                FORMAT_ORDER.index(current[0].format),
                current[0].id,
            )
        ):
            best[question.concept_id] = (row[0], row[1], row[2])
    return list(best.values())


async def plan_day(
    db: AsyncSession,
    *,
    user: User,
    now: datetime,
    tz: ZoneInfo,
    mode: PlanMode,
    limit: int,
    topic_id: int | None = None,
    level: str | None = None,
) -> DayPlan:
    budget = user.busy_minutes if mode == "busy" else user.daily_minutes
    rows: dict[int, _Row] = {}

    # Every due card is read, not only the first `limit`: the backlog size is
    # what decides whether new concepts pause.
    due_stmt = _scoped(
        _questions()
        .add_columns(ReviewState.due_at, ReviewState.lapses)
        .join(ReviewState, ReviewState.question_id == Question.id)
        .where(ReviewState.user_id == user.id, ReviewState.due_at <= now),
        topic_id,
        level,
    )
    due_rows = (await db.execute(due_stmt)).all()
    blind = (
        await blind_spot_concept_ids(db, user_id=user.id, now=now)
        if due_rows
        else set()
    )
    due: list[PlanCandidate] = []
    for question, concept_title, topic_name, due_at, lapses in due_rows:
        rows[question.id] = (question, concept_title, topic_name)
        due.append(
            _candidate(
                question,
                "due",
                due_at=due_at,
                lapses=lapses,
                blind_spot=question.concept_id in blind,
            )
        )
    backlog_over = sum(c.estimate_seconds for c in due) > budget * 60

    unseen_stmt = _scoped(
        _questions().where(
            Question.concept_id.in_(_introduced_ids(user.id)), ~_seen(user.id)
        ),
        topic_id,
        level,
    )
    unseen: list[PlanCandidate] = []
    for question, concept_title, topic_name in (await db.execute(unseen_stmt)).all():
        rows[question.id] = (question, concept_title, topic_name)
        unseen.append(_candidate(question, "next_level"))
    mastery = await concept_mastery(
        db,
        user_id=user.id,
        concept_ids=sorted({card.concept_id for card in unseen}),
    )
    cross_check = pick_cross_check(unseen, mastery)

    quota = 0
    if not backlog_over:
        quota = max(
            0,
            user.daily_new_concepts
            - await introduced_concepts_today(db, user.id, now, tz),
        )
    new_concepts: list[PlanCandidate] = []
    if quota > 0:
        for question, concept_title, topic_name in await _new_concept_rows(
            db, user_id=user.id, quota=quota, topic_id=topic_id, level=level
        ):
            rows[question.id] = (question, concept_title, topic_name)
            new_concepts.append(_candidate(question, "new_concept"))

    selection = select_plan(
        due=due,
        cross_check=cross_check,
        next_level=unseen,
        new_concepts=new_concepts,
        budget_seconds=budget * 60,
        new_quota=quota,
    )
    # `limit` trims the tail of the priority order before it is interleaved,
    # and the estimate describes what is actually returned.
    chosen = interleave(selection.cards[:limit])
    cards = []
    for card in chosen:
        question, concept_title, topic_name = rows[card.question_id]
        cards.append(
            QueueCard(
                question=question,
                concept_title=concept_title,
                topic_name=topic_name,
                due_at=card.due_at,
                is_new=card.reason != "due",
                reason=card.reason,
            )
        )
    return DayPlan(
        budget_minutes=budget,
        estimated_minutes=to_minutes(sum(c.estimate_seconds for c in chosen)),
        paused_new=selection.paused_new,
        cards=cards,
    )
```

- [ ] **Step 5: Đổi route** — `backend/app/user/study.py`: thay import `build_queue` bằng `from app.planner import PlanMode, Reason, plan_day`; `QueueCardOut.reason: Reason` (bỏ Literal cũ nếu có); thêm model và thay route `GET /study/queue`:

```python
class DayPlanOut(BaseModel):
    budget_minutes: int
    estimated_minutes: int
    paused_new: bool
    count: int
    items: list[QueueCardOut]


@router.get("/study/queue", response_model=DayPlanOut)
async def queue(
    request: Request,
    mode: PlanMode = "normal",
    limit: int = Query(default=30, ge=1, le=100),
    topic_id: int | None = None,
    level: Level | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DayPlanOut:
    tz = ZoneInfo(request.app.state.settings.app_timezone)
    plan = await plan_day(
        db,
        user=user,
        now=utcnow(),
        tz=tz,
        mode=mode,
        limit=limit,
        topic_id=topic_id,
        level=level,
    )
    items = [_card_out(card) for card in plan.cards]
    return DayPlanOut(
        budget_minutes=plan.budget_minutes,
        estimated_minutes=plan.estimated_minutes,
        paused_new=plan.paused_new,
        count=len(items),
        items=items,
    )
```

`_card_out` của bước 3 giữ nguyên (nó đã đọc `card.reason`); `GET /api/review/wrong` không đổi. Nếu `reviews.stats()` chưa tính `new_remaining` bằng `max(0, user.daily_new_concepts - await introduced_concepts_today(db, user.id, now, tz))` thì sửa đúng như vậy (test `test_an_exam_attempt_today_uses_up_the_new_concept_quota` bắt lỗi này).

- [ ] **Step 6: Cập nhật test cũ** — chạy `grep -rn "study/queue" backend/tests/test_study.py backend/tests/test_app.py`; mỗi chỗ đọc `resp.json()` của `/api/study/queue` đổi thành `resp.json()["items"]` (ví dụ `cards = first.json()["items"]`, `(await client.get("/api/study/queue")).json()["items"] == []`). Test cũ gắn với `daily_new_limit` (nếu bước 3 còn giữ dạng "tối đa N thẻ mới") đổi sang `daily_new_concepts`, mỗi câu một concept (`seed_concept` + `seed_question` từ `tests/planner_seed.py`).

- [ ] **Step 7: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_planner_cross_check.py tests/test_planner_select.py tests/test_study_plan_api.py tests/test_study.py tests/test_mastery.py -q`
Expected: PASS.

- [ ] **Step 8: Sinh lại hợp đồng API**

Run: `make openapi && pnpm --dir web run gen:api`
Expected: `openapi.json` có `DayPlanOut`, tham số query `mode`; `schema.d.ts` đổi theo. (Web typecheck đỏ tới hết Task 4 vì `QueueCard` đổi nguồn; không deploy giữa Task 3 và Task 4.)

- [ ] **Step 9: Kiểm tra backend**

Run: `make check-backend`
Expected: ruff + mypy xanh.

- [ ] **Step 10: Commit**

```bash
git add backend/app/planner.py backend/app/user/study.py backend/app/reviews.py \
  backend/tests/test_study_plan_api.py backend/tests/test_planner_cross_check.py \
  backend/tests/test_study.py docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(planner): daily budget plan with busy mode, backlog pause and cross-check"
```

---

### Task 4: Web: thẻ kế hoạch Today, "Hôm nay bận", Study đọc `items`

**Files:**
- Create: `web/src/lib/plan.ts`, `web/src/lib/plan.test.ts`, `web/src/components/app/PlanCard.tsx`
- Modify (viết lại): `web/src/lib/queue.ts`, `web/src/lib/queue.test.ts`
- Modify: `web/src/api/types.ts` (thêm `DayPlan`, `QueueCard` suy ra từ `items`), `web/src/api/endpoints.ts` (`userApi.queue` trả `DayPlan`)
- Modify: `web/src/pages/user/Today.tsx`, `web/src/pages/user/Study.tsx`

**Interfaces:**
- Consumes: `GET /api/study/queue` → `DayPlanOut` (Task 3, đã có trong `schema.d.ts`); `Switch` (`components/ui/field.tsx`), `Card`, `LinkButton`.
- Produces:
  - `types.ts`: `DayPlan = Res<"/api/study/queue", "get">`, `QueueCard = DayPlan["items"][number]`, `PlanMode = "normal" | "busy"`.
  - `userApi.queue(query: Query<"/api/study/queue">): Promise<DayPlan>`.
  - `lib/queue.ts`: `QueueSummary {total, due, crossCheck, nextLevel, newConcept}`, `summarizeQueue(cards)`, `summaryText(summary)`, `groupByTopic(cards)` (`orderForDisplay` bị xoá: thứ tự do server quyết định, sắp lại ở client sẽ phá interleaving).
  - `lib/plan.ts`: `newConceptCount(plan: DayPlan): number`, `planHeadline(plan: DayPlan): string`, `budgetText(plan: DayPlan): string`, `pausedNotice(plan: DayPlan): string | null`.
  - `PlanCard({plan, busy, onBusyChange})`, `data-testid="plan-card"`, công tắc `role="switch"` tên "Hôm nay bận".
  - URL Study: `/study?mode=busy` (thiếu tham số = `normal`).

- [ ] **Step 1: Viết test thất bại** — thay toàn bộ `web/src/lib/queue.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { QueueCard } from "../api/types";
import { groupByTopic, summarizeQueue, summaryText } from "./queue";

function card(
  question_id: number,
  reason: QueueCard["reason"],
  topic: [number, string] = [1, "Toán"],
): QueueCard {
  return {
    question_id,
    concept_id: question_id,
    concept_title: `Concept ${question_id}`,
    topic_id: topic[0],
    topic_name: topic[1],
    format: "flashcard",
    mastery_level: 1,
    level: "easy",
    content: {},
    is_new: reason !== "due",
    due_at: reason === "due" ? "2026-11-01T08:00:00Z" : null,
    reason,
  };
}

describe("queue summary", () => {
  it("counts every reason separately", () => {
    const cards = [
      card(1, "due"),
      card(2, "due"),
      card(3, "cross_check"),
      card(4, "next_level"),
      card(5, "new_concept"),
      card(6, "new_concept"),
    ];
    expect(summarizeQueue(cards)).toEqual({
      total: 6,
      due: 2,
      crossCheck: 1,
      nextLevel: 1,
      newConcept: 2,
    });
  });

  it("words the summary for each mix and skips empty parts", () => {
    const empty = { total: 0, due: 0, crossCheck: 0, nextLevel: 0, newConcept: 0 };
    expect(summaryText(empty)).toBe("Không còn thẻ nào hôm nay");
    expect(summaryText({ ...empty, total: 3, due: 3 })).toBe("3 đến hạn");
    expect(summaryText({ ...empty, total: 2, newConcept: 2 })).toBe("2 khái niệm mới");
    expect(
      summaryText({ total: 8, due: 2, crossCheck: 1, nextLevel: 2, newConcept: 3 }),
    ).toBe("2 đến hạn · 1 kiểm tra chéo · 2 câu mức tiếp theo · 3 khái niệm mới");
  });
});

describe("queue grouping", () => {
  it("counts due and new cards per topic, biggest topic first", () => {
    const math: [number, string] = [1, "Toán"];
    const english: [number, string] = [2, "Tiếng Anh"];
    const cards = [
      card(1, "new_concept", math),
      card(2, "due", english),
      card(3, "due", english),
      card(4, "next_level", english),
    ];
    expect(groupByTopic(cards)).toEqual([
      { topic_id: 2, topic_name: "Tiếng Anh", due: 2, fresh: 1 },
      { topic_id: 1, topic_name: "Toán", due: 0, fresh: 1 },
    ]);
  });

  it("breaks ties by topic name and returns nothing for an empty queue", () => {
    const a: [number, string] = [5, "Đầu tư"];
    const b: [number, string] = [6, "Toán"];
    expect(
      groupByTopic([card(1, "new_concept", b), card(2, "new_concept", a)]).map(
        (g) => g.topic_name,
      ),
    ).toEqual(["Đầu tư", "Toán"]);
    expect(groupByTopic([])).toEqual([]);
  });
});
```

Tạo `web/src/lib/plan.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { DayPlan, QueueCard } from "../api/types";
import { budgetText, newConceptCount, pausedNotice, planHeadline } from "./plan";

function item(question_id: number, reason: QueueCard["reason"]): QueueCard {
  return {
    question_id,
    concept_id: question_id,
    concept_title: `Concept ${question_id}`,
    topic_id: 1,
    topic_name: "Toán",
    format: "flashcard",
    mastery_level: 1,
    level: "easy",
    content: {},
    is_new: reason !== "due",
    due_at: null,
    reason,
  };
}

function plan(over: Partial<DayPlan> = {}): DayPlan {
  const items = over.items ?? [];
  return {
    budget_minutes: 15,
    estimated_minutes: 0,
    paused_new: false,
    count: items.length,
    items,
    ...over,
  };
}

describe("day plan wording", () => {
  it("counts only new_concept cards as new concepts", () => {
    const items = [item(1, "due"), item(2, "new_concept"), item(3, "next_level"), item(4, "new_concept")];
    expect(newConceptCount(plan({ items }))).toBe(2);
  });

  it("says the day is clear when there is nothing to study", () => {
    expect(planHeadline(plan())).toBe("Hôm nay không còn câu nào cần ôn");
  });

  it("gives minutes and count, and adds new concepts only when there are some", () => {
    const due = [item(1, "due"), item(2, "due")];
    expect(planHeadline(plan({ items: due, estimated_minutes: 1 }))).toBe(
      "Khoảng 1 phút · 2 câu",
    );
    const mixed = [item(1, "due"), item(2, "new_concept")];
    expect(planHeadline(plan({ items: mixed, estimated_minutes: 2 }))).toBe(
      "Khoảng 2 phút · 2 câu · 1 khái niệm mới",
    );
  });

  it("shows the budget of the chosen mode", () => {
    expect(budgetText(plan({ budget_minutes: 5 }))).toBe("Ngân sách 5 phút");
  });

  it("explains a paused day in neutral words, and says nothing otherwise", () => {
    expect(pausedNotice(plan())).toBeNull();
    const notice = pausedNotice(plan({ paused_new: true }));
    expect(notice).toBe(
      "Đang có nhiều câu đến hạn nên hôm nay chưa thêm khái niệm mới. Ôn xong phần này là quay lại bình thường.",
    );
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `pnpm --dir web exec vitest run src/lib/queue.test.ts src/lib/plan.test.ts`
Expected: FAIL: `Failed to resolve import "./plan"`; `queue.test.ts` lỗi vì `summarizeQueue` chưa trả `crossCheck`.

- [ ] **Step 3: Kiểu và endpoint** — `web/src/api/types.ts`: thay dòng `export type QueueCard = Res<"/api/study/queue", "get">[number];` bằng:

```ts
export type DayPlan = Res<"/api/study/queue", "get">;
export type QueueCard = DayPlan["items"][number];
export type PlanMode = NonNullable<Query<"/api/study/queue">["mode"]>;
```

`web/src/api/endpoints.ts`: thêm `DayPlan,` vào danh sách import kiểu (cạnh `CommitResult`), và thay dòng `queue:`:

```ts
  queue: (query: Query<"/api/study/queue">) => api.get<DayPlan>("/api/study/queue", query),
```

(`wrong` giữ `api.get<QueueCard[]>`: `QueueCardOut` dùng chung.)

- [ ] **Step 4: Viết lại `web/src/lib/queue.ts`**

```ts
import type { QueueCard } from "../api/types";

// The server already returns cards in study order, interleaved across topics
// and concepts. Do not re-sort them here: that would undo the interleaving.

export interface QueueSummary {
  total: number;
  due: number;
  crossCheck: number;
  nextLevel: number;
  newConcept: number;
}

export function summarizeQueue(cards: readonly QueueCard[]): QueueSummary {
  const count = (reason: QueueCard["reason"]) =>
    cards.filter((card) => card.reason === reason).length;
  return {
    total: cards.length,
    due: count("due"),
    crossCheck: count("cross_check"),
    nextLevel: count("next_level"),
    newConcept: count("new_concept"),
  };
}

export function summaryText(summary: QueueSummary): string {
  if (summary.total === 0) return "Không còn thẻ nào hôm nay";
  const parts: string[] = [];
  if (summary.due > 0) parts.push(`${summary.due} đến hạn`);
  if (summary.crossCheck > 0) parts.push(`${summary.crossCheck} kiểm tra chéo`);
  if (summary.nextLevel > 0) parts.push(`${summary.nextLevel} câu mức tiếp theo`);
  if (summary.newConcept > 0) parts.push(`${summary.newConcept} khái niệm mới`);
  return parts.join(" · ");
}

export interface TopicGroup {
  topic_id: number;
  topic_name: string;
  due: number;
  fresh: number;
}

/** Per-topic counts, biggest first, ties by name. Used by the Today screen. */
export function groupByTopic(cards: readonly QueueCard[]): TopicGroup[] {
  const groups = new Map<number, TopicGroup>();
  for (const card of cards) {
    const group = groups.get(card.topic_id) ?? {
      topic_id: card.topic_id,
      topic_name: card.topic_name,
      due: 0,
      fresh: 0,
    };
    if (card.is_new) group.fresh += 1;
    else group.due += 1;
    groups.set(card.topic_id, group);
  }
  return [...groups.values()].sort(
    (a, b) => b.due + b.fresh - (a.due + a.fresh) || a.topic_name.localeCompare(b.topic_name, "vi"),
  );
}
```

- [ ] **Step 5: Viết `web/src/lib/plan.ts`**

```ts
import type { DayPlan } from "../api/types";

export function newConceptCount(plan: DayPlan): number {
  return plan.items.filter((card) => card.reason === "new_concept").length;
}

export function planHeadline(plan: DayPlan): string {
  if (plan.count === 0) return "Hôm nay không còn câu nào cần ôn";
  const parts = [`Khoảng ${plan.estimated_minutes} phút`, `${plan.count} câu`];
  const fresh = newConceptCount(plan);
  if (fresh > 0) parts.push(`${fresh} khái niệm mới`);
  return parts.join(" · ");
}

export function budgetText(plan: DayPlan): string {
  return `Ngân sách ${plan.budget_minutes} phút`;
}

/** Neutral on purpose: a backlog is not a failure, so no warning tone or streak talk. */
export function pausedNotice(plan: DayPlan): string | null {
  return plan.paused_new
    ? "Đang có nhiều câu đến hạn nên hôm nay chưa thêm khái niệm mới. Ôn xong phần này là quay lại bình thường."
    : null;
}
```

- [ ] **Step 6: Chạy test, xác nhận pass**

Run: `pnpm --dir web exec vitest run src/lib/queue.test.ts src/lib/plan.test.ts`
Expected: PASS.

- [ ] **Step 7: Component `PlanCard`** — tạo `web/src/components/app/PlanCard.tsx`:

```tsx
import type { DayPlan } from "../../api/types";
import { budgetText, pausedNotice, planHeadline } from "../../lib/plan";
import { Card, LinkButton, Switch } from "../ui";

interface Props {
  plan: DayPlan;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
}

export function PlanCard({ plan, busy, onBusyChange }: Props) {
  const notice = pausedNotice(plan);
  return (
    <Card className="grid gap-3">
      <div data-testid="plan-card" className="grid gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="grid gap-0.5">
            <p className="text-sm font-medium text-muted">Kế hoạch hôm nay</p>
            <p className="font-display text-xl font-semibold">{planHeadline(plan)}</p>
            <p className="text-xs text-muted">{budgetText(plan)}</p>
          </div>
          <label className="flex min-h-11 shrink-0 items-center gap-2 text-sm">
            <Switch checked={busy} onChange={onBusyChange} label="Hôm nay bận" />
            <span aria-hidden>Hôm nay bận</span>
          </label>
        </div>
        {notice ? <p className="text-sm text-muted">{notice}</p> : null}
        <LinkButton to={busy ? "/study?mode=busy" : "/study"}>
          {plan.count > 0 ? "Bắt đầu ôn" : "Ôn thêm"}
        </LinkButton>
      </div>
    </Card>
  );
}
```

- [ ] **Step 8: Today đọc `DayPlan`** — `web/src/pages/user/Today.tsx`:

Import: thêm `useState` (`import { useState } from "react";`), `keepPreviousData` vào import từ `@tanstack/react-query`, `PlanCard` và bỏ `LinkButton` khỏi import `../../components/ui` nếu không còn dùng:

```tsx
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { PlanCard } from "../../components/app/PlanCard";
import { ProgressRing } from "../../components/app/ProgressRing";
import { InstallBanner } from "../../components/app/InstallBanner";
import { StreakStrip } from "../../components/app/StreakStrip";
import { TopicProgress, type TopicRow } from "../../components/app/TopicProgress";
import { Card, ErrorNote, Spinner } from "../../components/ui";
```

Thay khối `const queue = useQuery(...)` bằng:

```tsx
  const [busy, setBusy] = useState(false);
  const mode = busy ? "busy" : "normal";
  const queue = useQuery({
    queryKey: qk.queue({ limit: 100, mode, view: "today" }),
    queryFn: () => userApi.queue({ limit: 100, mode }),
    placeholderData: keepPreviousData,
  });
```

Thay `const groups = queue.data ? groupByTopic(queue.data) : [];` bằng `const groups = queue.data ? groupByTopic(queue.data.items) : [];`.

Trong Card "Tiến độ hôm nay", xoá `<LinkButton to="/study">…</LinkButton>` (nút bắt đầu chuyển sang `PlanCard`); khối `div className="grid min-w-0 flex-1 gap-3"` còn lại một `<p>`. Ngay sau Card đó chèn:

```tsx
      {queue.data ? (
        <PlanCard plan={queue.data} busy={busy} onBusyChange={setBusy} />
      ) : (
        <ErrorNote error={queue.error} />
      )}
```

- [ ] **Step 9: Study đọc `items` và `mode`** — `web/src/pages/user/Study.tsx`:

Import: bỏ `orderForDisplay` (chỉ còn `summarizeQueue, summaryText`) và thêm `import { budgetText } from "../../lib/plan";`.

Đổi `const BATCH = 30;` thành `const BATCH = 100; // same cap as Today, so both screens show one plan`.

Sau dòng `const level = LEVELS.find(...)`, thêm:

```tsx
  const mode = params.get("mode") === "busy" ? "busy" : "normal";
```

Thay `const query = { limit: BATCH, topic_id: topicId, level };` bằng `const query = { limit: BATCH, topic_id: topicId, level, mode } as const;`.

Đổi chữ ký `setFilter` thành `(key: "topic_id" | "level" | "mode", value: string)`. Thay `const cards = queue.data ? orderForDisplay(queue.data) : [];` bằng `const cards = queue.data?.items ?? [];`.

Sau group "Lọc level", thêm nhóm chế độ:

```tsx
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Chế độ">
        <Chip
          active={mode === "busy"}
          onClick={() => setFilter("mode", mode === "busy" ? "" : "busy")}
        >
          Hôm nay bận
        </Chip>
      </div>
```

Thay đoạn hiển thị tóm tắt bằng:

```tsx
      {queue.data && cards.length > 0 ? (
        <p className="text-sm text-muted">
          {summaryText(summarizeQueue(cards))} · khoảng {queue.data.estimated_minutes} phút ·{" "}
          {budgetText(queue.data)}
        </p>
      ) : null}
```

và đổi `key` của `StudySession` thành `` key={`${topicId ?? ""}:${level ?? ""}:${mode}`} ``.

- [ ] **Step 10: Kiểm tra web**

Run: `grep -rn "orderForDisplay" web/src; pnpm --dir web run typecheck && pnpm --dir web test && pnpm --dir web run check:contract && pnpm --dir web run check:api`
Expected: `grep` không còn kết quả (nếu `ReviewWrong.tsx` dùng, thay bằng `data` trực tiếp); typecheck, vitest, contract, api đều xanh.

- [ ] **Step 11: Commit**

```bash
git add web/src/api/types.ts web/src/api/endpoints.ts web/src/lib/queue.ts \
  web/src/lib/queue.test.ts web/src/lib/plan.ts web/src/lib/plan.test.ts \
  web/src/components/app/PlanCard.tsx web/src/pages/user/Today.tsx \
  web/src/pages/user/Study.tsx
git commit -m "feat(web): daily plan card, busy-day toggle and study from the plan"
```

---

### Task 5: Admin sửa giới hạn ngày của user (biên giá trị + UI)

Bước 3 đã đổi `UserAdminOut`/`UserPatch` sang `daily_minutes`, `daily_new_concepts`, `busy_minutes` (hợp đồng roadmap, mặc định 15/5/5) và thay `daily_new_limit` ở `Users.tsx` đủ để typecheck. Task này **chỉ** sở hữu hai việc bước 3 không cam kết: **biên giá trị ở server** (1..240, 0..50, 1..60) và **ba ô nhập ở drawer sửa tài khoản + cột bảng**. Không thêm endpoint.

**Files:**
- Modify: `backend/app/admin/users.py` (`UserPatch`, nhánh gán trong `patch_user`)
- Create: `web/src/lib/userLimits.ts`, `web/src/lib/userLimits.test.ts`
- Modify: `web/src/pages/admin/Users.tsx` (`EditUserDrawer` và cột bảng)
- Modify (sinh lại): `docs/architecture/openapi.json`, `web/src/api/schema.d.ts` (biên xuất hiện trong schema)
- Test: `backend/tests/test_admin_users.py` (thêm test)

**Interfaces:**
- Consumes: `UserAdminOut.daily_minutes/daily_new_concepts/busy_minutes` (bước 3), `adminApi.patchUser(id, body)`.
- Produces: `PATCH /api/admin/users/{id}` nhận `daily_minutes` ∈ [1, 240], `daily_new_concepts` ∈ [0, 50], `busy_minutes` ∈ [1, 60], ngoài khoảng → 422; `lib/userLimits.ts`: `USER_LIMITS: Record<LimitKey, {min: number; max: number; label: string; hint: string}>`, `parseLimit(raw: string, key: LimitKey): number | null`, `type LimitKey = "daily_minutes" | "daily_new_concepts" | "busy_minutes"`.

- [ ] **Step 1: Viết test thất bại** — thêm vào cuối `backend/tests/test_admin_users.py` (thêm `import pytest` ở đầu file nếu chưa có):

```python
@pytest.mark.parametrize(
    ("field", "low", "high"),
    [
        ("daily_minutes", 1, 240),
        ("daily_new_concepts", 0, 50),
        ("busy_minutes", 1, 60),
    ],
)
async def test_limits_accept_their_bounds_and_reject_one_step_outside(
    client, make_user, field, low, high
):
    await _admin(client, make_user)
    bob = await make_user("bob", "correct-horse")

    for value in (low, high):
        resp = await client.patch(f"/api/admin/users/{bob.id}", json={field: value})
        assert resp.status_code == 200 and resp.json()[field] == value

    for value in (low - 1, high + 1):
        resp = await client.patch(f"/api/admin/users/{bob.id}", json={field: value})
        assert resp.status_code == 422

    kept = [u for u in (await client.get("/api/admin/users")).json() if u["id"] == bob.id]
    assert kept[0][field] == high


async def test_patching_one_limit_leaves_the_others_alone(client, make_user):
    await _admin(client, make_user)
    bob = await make_user("bob", "correct-horse")

    resp = await client.patch(f"/api/admin/users/{bob.id}", json={"busy_minutes": 10})

    body = resp.json()
    assert (body["daily_minutes"], body["daily_new_concepts"], body["busy_minutes"]) == (
        15,
        5,
        10,
    )
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_admin_users.py -q -k limits`
Expected: FAIL ở case `high + 1` (server nhận giá trị ngoài khoảng, trả 200). Nếu `UserPatch` của bước 3 đã có đúng ba biên này thì test PASS ngay: bỏ qua Step 3, chuyển sang Step 4.

- [ ] **Step 3: Sửa biên** — `backend/app/admin/users.py`, trong `UserPatch` thay các dòng giới hạn của bước 3 bằng:

```python
    daily_minutes: int | None = Field(default=None, ge=1, le=240)
    daily_new_concepts: int | None = Field(default=None, ge=0, le=50)
    busy_minutes: int | None = Field(default=None, ge=1, le=60)
```

và trong `patch_user`, thay nhánh gán giới hạn (trước `if revoke_sessions:`) bằng:

```python
    if body.daily_minutes is not None:
        user.daily_minutes = body.daily_minutes
    if body.daily_new_concepts is not None:
        user.daily_new_concepts = body.daily_new_concepts
    if body.busy_minutes is not None:
        user.busy_minutes = body.busy_minutes
```

Run: `cd backend && uv run pytest tests/test_admin_users.py -q`
Expected: PASS.

- [ ] **Step 4: Viết test Vitest** — tạo `web/src/lib/userLimits.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { USER_LIMITS, parseLimit } from "./userLimits";

describe("user limits", () => {
  it("mirrors the server bounds", () => {
    expect(USER_LIMITS.daily_minutes).toMatchObject({ min: 1, max: 240 });
    expect(USER_LIMITS.daily_new_concepts).toMatchObject({ min: 0, max: 50 });
    expect(USER_LIMITS.busy_minutes).toMatchObject({ min: 1, max: 60 });
  });

  it("accepts the edges", () => {
    expect(parseLimit("1", "daily_minutes")).toBe(1);
    expect(parseLimit("240", "daily_minutes")).toBe(240);
    expect(parseLimit("0", "daily_new_concepts")).toBe(0);
    expect(parseLimit(" 60 ", "busy_minutes")).toBe(60);
  });

  it("rejects one step outside, blanks and fractions", () => {
    expect(parseLimit("0", "daily_minutes")).toBeNull();
    expect(parseLimit("241", "daily_minutes")).toBeNull();
    expect(parseLimit("51", "daily_new_concepts")).toBeNull();
    expect(parseLimit("0", "busy_minutes")).toBeNull();
    expect(parseLimit("61", "busy_minutes")).toBeNull();
    expect(parseLimit("", "busy_minutes")).toBeNull();
    expect(parseLimit("2.5", "busy_minutes")).toBeNull();
  });
});
```

Run: `pnpm --dir web exec vitest run src/lib/userLimits.test.ts`
Expected: FAIL: `Failed to resolve import "./userLimits"`.

- [ ] **Step 5: Viết `web/src/lib/userLimits.ts`**

```ts
import { parseWhole } from "./numbers";

export type LimitKey = "daily_minutes" | "daily_new_concepts" | "busy_minutes";

/** Same bounds as `UserPatch` in backend/app/admin/users.py. */
export const USER_LIMITS: Record<
  LimitKey,
  { min: number; max: number; label: string; hint: string }
> = {
  daily_minutes: {
    min: 1,
    max: 240,
    label: "Phút ôn mỗi ngày",
    hint: "Số nguyên 1-240; mặc định 15",
  },
  daily_new_concepts: {
    min: 0,
    max: 50,
    label: "Khái niệm mới mỗi ngày",
    hint: "Số nguyên 0-50; mặc định 5",
  },
  busy_minutes: {
    min: 1,
    max: 60,
    label: "Phút ôn ngày bận",
    hint: "Số nguyên 1-60; mặc định 5",
  },
};

export function parseLimit(raw: string, key: LimitKey): number | null {
  const value = parseWhole(raw);
  const { min, max } = USER_LIMITS[key];
  return value !== null && value >= min && value <= max ? value : null;
}
```

Run: `pnpm --dir web exec vitest run src/lib/userLimits.test.ts`
Expected: PASS.

- [ ] **Step 6: Sửa `Users.tsx`** — import: thay `import { parseCount } from "../../lib/numbers";` bằng `import { USER_LIMITS, parseLimit, type LimitKey } from "../../lib/userLimits";`.

Trong `EditUserDrawer`, thay state `limit`, `parsedLimit`, `dirty`, `save` bằng:

```tsx
  const LIMIT_KEYS: LimitKey[] = ["daily_minutes", "daily_new_concepts", "busy_minutes"];
  const [limits, setLimits] = useState<Record<LimitKey, string>>({
    daily_minutes: String(user?.daily_minutes ?? 15),
    daily_new_concepts: String(user?.daily_new_concepts ?? 5),
    busy_minutes: String(user?.busy_minutes ?? 5),
  });
```

(đặt sau các `useState` hiện có, xoá `const [limit, setLimit] = ...`), rồi:

```tsx
  const parsed = {
    daily_minutes: parseLimit(limits.daily_minutes, "daily_minutes"),
    daily_new_concepts: parseLimit(limits.daily_new_concepts, "daily_new_concepts"),
    busy_minutes: parseLimit(limits.busy_minutes, "busy_minutes"),
  };
  const limitsValid = LIMIT_KEYS.every((key) => parsed[key] !== null);
  const dirty =
    user !== null &&
    (role !== user.role ||
      LIMIT_KEYS.some((key) => parsed[key] !== user[key]) ||
      password.length > 0 ||
      active !== user.is_active);

  const save = () => {
    if (!user || !limitsValid) return;
    patch.mutate({
      role,
      daily_minutes: parsed.daily_minutes!,
      daily_new_concepts: parsed.daily_new_concepts!,
      busy_minutes: parsed.busy_minutes!,
      ...(password ? { password } : {}),
      is_active: active,
    });
  };
```

Nút Lưu: `disabled={!dirty || !limitsValid}`. Thay `<label>` "Thẻ mới mỗi ngày" bằng:

```tsx
        {LIMIT_KEYS.map((key) => (
          <label key={key} className="grid gap-1 text-[13px]">
            <span className="font-medium">{USER_LIMITS[key].label}</span>
            <Input
              inputMode="numeric"
              value={limits[key]}
              invalid={parsed[key] === null}
              onChange={(event) => setLimits((current) => ({ ...current, [key]: event.target.value }))}
              hint={USER_LIMITS[key].hint}
            />
          </label>
        ))}
```

Cột bảng: thay cột `limit` (`Thẻ mới/ngày`) bằng ba cột `daily_minutes` ("Phút/ngày", width 100px), `daily_new_concepts` ("Khái niệm mới/ngày", width 150px), `busy_minutes` ("Phút ngày bận", width 120px) cùng dạng:

```tsx
    {
      key: "daily_minutes",
      header: "Phút/ngày",
      width: "100px",
      align: "right",
      sortValue: (user) => user.daily_minutes,
      render: (user) => <span className="tabular-nums">{user.daily_minutes}</span>,
    },
    {
      key: "daily_new_concepts",
      header: "Khái niệm mới/ngày",
      width: "150px",
      align: "right",
      sortValue: (user) => user.daily_new_concepts,
      render: (user) => <span className="tabular-nums">{user.daily_new_concepts}</span>,
    },
    {
      key: "busy_minutes",
      header: "Phút ngày bận",
      width: "120px",
      align: "right",
      sortValue: (user) => user.busy_minutes,
      render: (user) => <span className="tabular-nums">{user.busy_minutes}</span>,
    },
```

`PageHeader.description`: `"Quản lý vai trò, giới hạn học mỗi ngày và phiên đăng nhập."`.

- [ ] **Step 7: Hợp đồng + kiểm tra**

Run: `make openapi && pnpm --dir web run gen:api && pnpm --dir web run typecheck && pnpm --dir web test && make check-backend`
Expected: tất cả xanh; `schema.d.ts` có `minimum`/`maximum` trong chú thích của ba trường.

- [ ] **Step 8: Commit**

```bash
git add backend/app/admin/users.py backend/tests/test_admin_users.py \
  web/src/lib/userLimits.ts web/src/lib/userLimits.test.ts web/src/pages/admin/Users.tsx \
  docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(admin): bounded daily minutes, new concepts and busy minutes per user"
```

---

### Task 6: `KnowledgeOut.topics[].concepts` (mastery + blind spot)

**Files:**
- Modify: `backend/app/insights.py` (`ConceptInsight`, `TopicInsight.concepts`, `knowledge()` gắn concept)
- Modify: `backend/app/user/insights.py` (`ConceptInsightOut`, `TopicInsightOut.concepts`)
- Modify (sinh lại): `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`
- Test: `backend/tests/test_insights_concepts.py` (mới)

**Interfaces:**
- Consumes: `concept_mastery`, `blind_spot_concept_ids` (Task 1), `knowledge()`/`TopicInsight` (bước 2, 3), `planner_seed` helpers.
- Produces (Task 7 dùng):
  - `app/insights.py`: `@dataclass(frozen=True) class ConceptInsight: concept_id: int; title: str; mastery: int; has_blind_spot: bool`; `TopicInsight.concepts: list[ConceptInsight] = field(default_factory=list)`.
  - HTTP: `KnowledgeOut.topics[].concepts: [{concept_id: int, title: str, mastery: int (0..4), has_blind_spot: bool}]`. Chỉ liệt kê concept có ít nhất một câu `published` trong topic. Thứ tự: có blind spot trước, rồi mastery tăng dần (yếu trước), rồi `title`, rồi `concept_id`.

- [ ] **Step 1: Viết test thất bại** — tạo `backend/tests/test_insights_concepts.py`:

```python
from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from app.models import User
from tests.planner_seed import seed_attempt, seed_concept, seed_question


async def _user_id(app) -> int:
    async with app.state.sessionmaker() as s:
        return (
            await s.execute(select(User.id).where(User.username == "reader"))
        ).scalar_one()


async def _concepts(client, topic_id: int) -> list[dict]:
    body = (await client.get("/api/insights/knowledge")).json()
    [topic] = [t for t in body["topics"] if t["topic_id"] == topic_id]
    return topic["concepts"]


async def test_concepts_carry_mastery_and_blind_spot_flags_weakest_first(
    user_client, app, make_topic
):
    user_id = await _user_id(app)
    topic = await make_topic("Toán")
    now = datetime.now(UTC)
    solid = await seed_concept(app, topic.id, "Lãi kép")
    shaky = await seed_concept(app, topic.id, "Lạm phát")
    untouched = await seed_concept(app, topic.id, "Alpha")
    q_solid = await seed_question(app, topic_id=topic.id, concept_id=solid.id)
    q_shaky = await seed_question(
        app, topic_id=topic.id, concept_id=shaky.id, format="mcq", mastery_level=2
    )
    await seed_question(app, topic_id=topic.id, concept_id=untouched.id)
    for days in (2, 1):
        await seed_attempt(
            app, user_id=user_id, question_id=q_solid.id, correct=True,
            at=now - timedelta(days=days),
        )
    await seed_attempt(
        app, user_id=user_id, question_id=q_shaky.id, correct=False, confidence=4,
        at=now - timedelta(days=1),
    )

    concepts = await _concepts(user_client, topic.id)

    # Blind spot first, then weakest mastery, then title.
    assert [(c["title"], c["mastery"], c["has_blind_spot"]) for c in concepts] == [
        ("Lạm phát", 0, True),
        ("Alpha", 0, False),
        ("Lãi kép", 1, False),
    ]
    assert concepts[0]["concept_id"] == shaky.id


async def test_a_concept_with_only_unpublished_questions_is_not_listed(
    user_client, app, make_topic
):
    topic = await make_topic("Toán")
    live = await seed_concept(app, topic.id, "Có câu đã xuất bản")
    draft_only = await seed_concept(app, topic.id, "Chỉ có nháp")
    archived_only = await seed_concept(app, topic.id, "Chỉ còn câu lưu trữ")
    await seed_question(app, topic_id=topic.id, concept_id=live.id)
    await seed_question(
        app, topic_id=topic.id, concept_id=draft_only.id, status="draft"
    )
    await seed_question(
        app, topic_id=topic.id, concept_id=archived_only.id, status="archived"
    )

    concepts = await _concepts(user_client, topic.id)

    assert [c["title"] for c in concepts] == ["Có câu đã xuất bản"]


async def test_another_users_progress_does_not_leak_into_the_list(
    user_client, app, make_user, make_topic
):
    other = await make_user("bob", "correct-horse")
    topic = await make_topic("Toán")
    concept = await seed_concept(app, topic.id, "Chung")
    question = await seed_question(app, topic_id=topic.id, concept_id=concept.id)
    now = datetime.now(UTC)
    for days in (2, 1):
        await seed_attempt(
            app, user_id=other.id, question_id=question.id, correct=True,
            at=now - timedelta(days=days),
        )
    await seed_attempt(
        app, user_id=other.id, question_id=question.id, correct=False, confidence=4,
        at=now,
    )

    [row] = await _concepts(user_client, topic.id)

    assert (row["mastery"], row["has_blind_spot"]) == (0, False)


async def test_a_blind_spot_older_than_the_window_is_not_flagged(
    user_client, app, make_topic
):
    user_id = await _user_id(app)
    topic = await make_topic("Toán")
    concept = await seed_concept(app, topic.id, "Cũ")
    question = await seed_question(app, topic_id=topic.id, concept_id=concept.id)
    await seed_attempt(
        app, user_id=user_id, question_id=question.id, correct=False, confidence=4,
        at=datetime.now(UTC) - timedelta(days=31),
    )

    [row] = await _concepts(user_client, topic.id)

    assert row["has_blind_spot"] is False
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_insights_concepts.py -q`
Expected: FAIL: `KeyError: 'concepts'`.

- [ ] **Step 3: Sửa `insights.py`** — import thêm `dataclass, field, replace` từ `dataclasses`, `concept_mastery` từ `app.mastery`, `Concept` từ `app.models`. Thêm dataclass trước `TopicInsight` và trường mới:

```python
@dataclass(frozen=True)
class ConceptInsight:
    concept_id: int
    title: str
    mastery: int
    has_blind_spot: bool
```

trong `TopicInsight` thêm dòng cuối (sau `assessment`):

```python
    concepts: list[ConceptInsight] = field(default_factory=list)
```

Thêm hàm và sửa `knowledge()`:

```python
async def _concepts_by_topic(
    db: AsyncSession, *, user_id: int, now: datetime
) -> dict[int, list[ConceptInsight]]:
    rows = (
        await db.execute(
            select(Concept.id, Concept.topic_id, Concept.title).where(
                Concept.id.in_(
                    select(Question.concept_id).where(Question.status == "published")
                )
            )
        )
    ).all()
    concept_ids = [row[0] for row in rows]
    mastery = await concept_mastery(db, user_id=user_id, concept_ids=concept_ids)
    blind = await blind_spot_concept_ids(db, user_id=user_id, now=now)
    grouped: dict[int, list[ConceptInsight]] = defaultdict(list)
    for concept_id, topic_id, title in rows:
        grouped[topic_id].append(
            ConceptInsight(
                concept_id=concept_id,
                title=title,
                mastery=mastery[concept_id],
                has_blind_spot=concept_id in blind,
            )
        )
    for concepts in grouped.values():
        # Blind spots first, then the least mastered, so the top of the list is
        # what needs attention.
        concepts.sort(
            key=lambda c: (not c.has_blind_spot, c.mastery, c.title, c.concept_id)
        )
    return grouped


async def knowledge(
    db: AsyncSession, *, user_id: int, now: datetime
) -> KnowledgeReport:
    since = now - timedelta(days=INSIGHTS_WINDOW_DAYS)
    concepts = await _concepts_by_topic(db, user_id=user_id, now=now)
    topics = [
        replace(topic, concepts=concepts.get(topic.topic_id, []))
        for topic in await _topic_insights(db, user_id, since)
    ]
    return KnowledgeReport(
        window_days=INSIGHTS_WINDOW_DAYS,
        topics=topics,
        blind_spots=await _blind_spots(db, user_id, since),
    )
```

(Thay đúng hàm `knowledge` hiện có; giữ nguyên chữ ký.)

- [ ] **Step 4: Sửa router** — `backend/app/user/insights.py`: thêm model trước `TopicInsightOut` và trường mới:

```python
class ConceptInsightOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    concept_id: int
    title: str
    mastery: int
    has_blind_spot: bool
```

trong `TopicInsightOut` thêm `concepts: list[ConceptInsightOut]` (sau `assessment`).

- [ ] **Step 5: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_insights_concepts.py tests/test_insights.py -q`
Expected: PASS.

- [ ] **Step 6: Hợp đồng + kiểm tra**

Run: `make openapi && pnpm --dir web run gen:api && make check-backend`
Expected: `schema.d.ts` có `ConceptInsightOut`; ruff + mypy xanh. (Web typecheck vẫn xanh vì trường mới chỉ thêm.)

- [ ] **Step 7: Commit**

```bash
git add backend/app/insights.py backend/app/user/insights.py \
  backend/tests/test_insights_concepts.py \
  docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(insights): concept mastery and blind-spot flag per topic"
```

---

### Task 7: Web: danh sách concept trong Insights

**Files:**
- Create: `web/src/lib/concepts.ts`, `web/src/lib/concepts.test.ts`, `web/src/components/app/ConceptList.tsx`
- Modify: `web/src/api/types.ts` (thêm `ConceptInsight`), `web/src/pages/user/Insights.tsx` (trong hàng chủ đề do bước 2 tạo)

**Interfaces:**
- Consumes: `Knowledge["topics"][number]["concepts"]` (Task 6, đã có trong `schema.d.ts`); `Badge`, `BadgeTone` (`components/ui/badge.tsx`), `ProgressBar` (`components/ui/progress.tsx`); trang `Insights.tsx` của bước 2 với hàng chủ đề `data-testid={`topic-${topic.topic_id}`}`.
- Produces:
  - `types.ts`: `ConceptInsight = TopicInsight["concepts"][number]`.
  - `lib/concepts.ts`: `MAX_MASTERY = 4`; `masteryLabel(mastery: number): string`; `masteryPercent(mastery: number): number`; `conceptSummary(concepts: readonly ConceptInsight[]): string`.
  - `ConceptList({concepts})`: mỗi concept là `<li data-testid={`concept-${concept_id}`}>`, huy hiệu "Điểm mù" khi `has_blind_spot`.

- [ ] **Step 1: Viết test thất bại** — tạo `web/src/lib/concepts.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { ConceptInsight } from "../api/types";
import { MAX_MASTERY, conceptSummary, masteryLabel, masteryPercent } from "./concepts";

function concept(concept_id: number, mastery: number, has_blind_spot = false): ConceptInsight {
  return { concept_id, title: `C${concept_id}`, mastery, has_blind_spot };
}

describe("mastery wording", () => {
  it("names the four levels and the not-yet-solid state", () => {
    expect(masteryLabel(0)).toBe("Chưa vững mức nào");
    expect(masteryLabel(1)).toBe("Mức 1 · Nhận diện");
    expect(masteryLabel(2)).toBe("Mức 2 · Nhớ lại");
    expect(masteryLabel(3)).toBe("Mức 3 · Hiểu bản chất");
    expect(masteryLabel(4)).toBe("Mức 4 · Vận dụng");
  });

  it("does not break on the reserved level 5", () => {
    expect(masteryLabel(5)).toBe("Mức 5");
  });

  it("maps mastery to a bar percentage within 0..100", () => {
    expect(MAX_MASTERY).toBe(4);
    expect([0, 1, 2, 4, 5].map(masteryPercent)).toEqual([0, 25, 50, 100, 100]);
  });
});

describe("concept summary", () => {
  it("counts concepts and blind spots, and omits blind spots when there are none", () => {
    expect(conceptSummary([])).toBe("Chưa có khái niệm");
    expect(conceptSummary([concept(1, 0), concept(2, 3)])).toBe("2 khái niệm");
    expect(conceptSummary([concept(1, 0, true), concept(2, 3), concept(3, 1, true)])).toBe(
      "3 khái niệm · 2 điểm mù",
    );
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `pnpm --dir web exec vitest run src/lib/concepts.test.ts`
Expected: FAIL: `Failed to resolve import "./concepts"`.

- [ ] **Step 3: Kiểu** — `web/src/api/types.ts`, thêm sau dòng `export type TopicInsight = ...` (do bước 2 tạo):

```ts
export type ConceptInsight = TopicInsight["concepts"][number];
```

- [ ] **Step 4: Viết `web/src/lib/concepts.ts`**

```ts
import type { ConceptInsight } from "../api/types";

/** Mastery levels in use; the spec reserves 5 for presenting/voice. */
export const MAX_MASTERY = 4;

const NAMES: Record<number, string> = {
  1: "Nhận diện",
  2: "Nhớ lại",
  3: "Hiểu bản chất",
  4: "Vận dụng",
};

export function masteryLabel(mastery: number): string {
  if (mastery <= 0) return "Chưa vững mức nào";
  const name = NAMES[mastery];
  return name ? `Mức ${mastery} · ${name}` : `Mức ${mastery}`;
}

export function masteryPercent(mastery: number): number {
  return Math.min(100, Math.max(0, (mastery / MAX_MASTERY) * 100));
}

export function conceptSummary(concepts: readonly ConceptInsight[]): string {
  if (concepts.length === 0) return "Chưa có khái niệm";
  const blind = concepts.filter((concept) => concept.has_blind_spot).length;
  const parts = [`${concepts.length} khái niệm`];
  if (blind > 0) parts.push(`${blind} điểm mù`);
  return parts.join(" · ");
}
```

- [ ] **Step 5: Chạy test, xác nhận pass**

Run: `pnpm --dir web exec vitest run src/lib/concepts.test.ts`
Expected: PASS.

- [ ] **Step 6: Component** — tạo `web/src/components/app/ConceptList.tsx`:

```tsx
import type { ConceptInsight } from "../../api/types";
import { conceptSummary, masteryLabel, masteryPercent } from "../../lib/concepts";
import { Badge } from "../ui/badge";
import { ProgressBar } from "../ui/progress";

export function ConceptList({ concepts }: { concepts: readonly ConceptInsight[] }) {
  if (concepts.length === 0) return null;
  return (
    <details className="group mt-1">
      <summary className="min-h-11 cursor-pointer list-none py-2 text-sm text-accent">
        {conceptSummary(concepts)}
      </summary>
      <ul className="grid gap-3 pb-1">
        {concepts.map((concept) => (
          <li
            key={concept.concept_id}
            data-testid={`concept-${concept.concept_id}`}
            className="grid gap-1"
          >
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate font-medium">{concept.title}</span>
              {concept.has_blind_spot ? <Badge tone="warn">Điểm mù</Badge> : null}
            </div>
            <ProgressBar
              value={masteryPercent(concept.mastery)}
              label={`${concept.title}: ${masteryLabel(concept.mastery)}`}
            />
            <span className="text-xs text-muted">{masteryLabel(concept.mastery)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
```

- [ ] **Step 7: Gắn vào Insights** — `web/src/pages/user/Insights.tsx`: thêm `import { ConceptList } from "../../components/app/ConceptList";`; trong `<li data-testid={`topic-${topic.topic_id}`}>` của danh sách chủ đề, ngay sau thẻ `<p className="text-sm text-muted">…lượt</p>`, thêm:

```tsx
                <ConceptList concepts={topic.concepts} />
```

Run: `pnpm --dir web run typecheck && pnpm --dir web test && pnpm --dir web run build`
Expected: xanh. (`details` đóng mặc định: concept chỉ hiện khi mở; e2e ở Task 8 mở bằng cách bấm `summary`.)

- [ ] **Step 8: Commit**

```bash
git add web/src/lib/concepts.ts web/src/lib/concepts.test.ts \
  web/src/components/app/ConceptList.tsx web/src/api/types.ts \
  web/src/pages/user/Insights.tsx
git commit -m "feat(web): concept mastery list on the Insights page"
```

---

### Task 8: E2E, docs, kiểm tra toàn bộ, đóng bước

**Files:**
- Create: `web/e2e/planner.spec.ts`
- Modify: `docs/architecture/srs.md`, `docs/architecture/frontend.md`, `docs/huong-dan-su-dung.md`, `docs/README.md`
- Modify: `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` (dòng trạng thái bước 6)

**Interfaces:**
- Consumes: mọi task trước; fixture `test`, `expect`, `signIn` từ `web/e2e/fixtures.ts`; admin API của bước 3 (`POST /api/admin/questions` với `concept: {title, summary}`, `POST /api/admin/questions/{id}/publish`); `POST /api/study/attempts` (bước 3); `PATCH /api/admin/users/{id}` (Task 5).
- Produces: không.

E2E không dùng `seed` của `fixtures.ts` (nó dùng chung nội dung giữa test và đề thi); mỗi test tự tạo user, topic và câu hỏi riêng bằng fixture `admin`. Dữ liệu e2e nằm trong DB dùng chung, nên mọi khẳng định về số câu đều lọc theo `topic_id`; chỉ chữ "Ngân sách N phút" (phụ thuộc cấu hình user, không phụ thuộc nội dung khác) được kiểm tra trên Today.

- [ ] **Step 1: Viết e2e** — tạo `web/e2e/planner.spec.ts`:

```ts
import type { APIRequestContext, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const RIGHT = "Đáp án đúng";
const WRONG = "Đáp án sai";

async function send(api: APIRequestContext, method: "post" | "patch", path: string, data?: unknown) {
  const response = await api[method](path, { data });
  if (!response.ok()) throw new Error(`${method} ${path} -> ${response.status()} ${await response.text()}`);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

interface World {
  username: string;
  password: string;
  topicId: number;
  userId: number;
  suffix: string;
}

async function world(admin: APIRequestContext, limits: Record<string, number>): Promise<World> {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const username = `plan-${suffix}`;
  const password = "e2e-pass-12345";
  const user = await send(admin, "post", "/api/admin/users", { username, password, role: "user" });
  await send(admin, "patch", `/api/admin/users/${user.id}`, limits);
  const topic = await send(admin, "post", "/api/admin/topics", { name: `Plan ${suffix}` });
  return { username, password, topicId: topic.id, userId: user.id, suffix };
}

async function question(
  admin: APIRequestContext,
  w: World,
  title: string,
  format: "flashcard" | "mcq",
  mastery: number,
): Promise<{ id: number; concept_id: number }> {
  const content =
    format === "flashcard"
      ? { front: `${title} ${w.suffix}`, back: "Mặt sau" }
      : { prompt: `${title} ${w.suffix}`, options: [RIGHT, WRONG], answer: RIGHT, explanation: "Giải thích" };
  const created = await send(admin, "post", "/api/admin/questions", {
    topic_id: w.topicId,
    concept: { title: `${title} ${w.suffix}`, summary: "" },
    format,
    mastery_level: mastery,
    level: "easy",
    content,
  });
  await send(admin, "post", `/api/admin/questions/${created.id}/publish`);
  return created;
}

async function login(page: Page, w: World) {
  await page.goto("/login");
  await page.getByLabel("Tên đăng nhập").fill(w.username);
  await page.getByLabel("Mật khẩu", { exact: true }).fill(w.password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByTestId("plan-card")).toBeVisible();
}

test("busy day: the toggle switches to the busy budget and the study plan shrinks", async ({ page, admin }) => {
  const w = await world(admin, { daily_minutes: 15, busy_minutes: 1, daily_new_concepts: 4 });
  for (const n of [1, 2, 3, 4]) await question(admin, w, `Câu ${n}`, "mcq", 2);

  await login(page, w);
  const card = page.getByTestId("plan-card");
  await expect(card.getByText("Ngân sách 15 phút")).toBeVisible();
  // Neutral wording only: no warning about losing a streak.
  await expect(page.getByText(/mất chuỗi|sắp mất|streak/i)).toHaveCount(0);

  await page.getByRole("switch", { name: "Hôm nay bận" }).click();
  await expect(card.getByText("Ngân sách 1 phút")).toBeVisible();

  const normal = await (await page.request.get(`/api/study/queue?topic_id=${w.topicId}`)).json();
  const busy = await (await page.request.get(`/api/study/queue?topic_id=${w.topicId}&mode=busy`)).json();
  // 4 mcq x 30s = 2 minutes of work; one minute of busy budget keeps two.
  expect([normal.count, normal.estimated_minutes, normal.budget_minutes]).toEqual([4, 2, 15]);
  expect([busy.count, busy.estimated_minutes, busy.budget_minutes]).toEqual([2, 1, 1]);

  await page.goto(`/study?topic_id=${w.topicId}&mode=busy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();
});

test("with no backlog the plan keeps new concepts and shows no pause notice", async ({ page, admin }) => {
  const w = await world(admin, { daily_minutes: 1, busy_minutes: 1, daily_new_concepts: 5 });
  const cards = [];
  for (const n of [1, 2, 3, 4]) cards.push(await question(admin, w, `Ôn ${n}`, "flashcard", 1));
  const fresh = await question(admin, w, "Khái niệm mới", "flashcard", 1);

  await login(page, w);
  const origin = new URL(page.url()).origin;
  // Meet four cards today. FSRS schedules them for tomorrow, so nothing is due:
  // no backlog, the fifth concept is still offered, and the notice stays hidden.
  for (const c of cards) {
    const ok = await page.request.post("/api/study/attempts", {
      data: { question_id: c.id, context: "study", confidence: 3, grade: "good" },
      headers: { Origin: origin },
    });
    expect(ok.ok()).toBeTruthy();
  }
  const plan = await (await page.request.get(`/api/study/queue?topic_id=${w.topicId}`)).json();
  expect(plan.paused_new).toBe(false);
  expect(plan.items.map((i: { question_id: number }) => i.question_id)).toEqual([fresh.id]);
  await page.reload();
  await expect(page.getByTestId("plan-card")).toBeVisible();
  await expect(page.getByText(/chưa thêm khái niệm mới/)).toHaveCount(0);
});

test("insights lists concepts with mastery and a blind spot flag", async ({ page, admin }) => {
  const w = await world(admin, { daily_minutes: 15, busy_minutes: 5, daily_new_concepts: 5 });
  const solid = await question(admin, w, "Vững", "flashcard", 1);
  const blind = await question(admin, w, "Điểm mù", "mcq", 2);

  await login(page, w);
  const origin = new URL(page.url()).origin;
  const post = (data: unknown) =>
    page.request.post("/api/study/attempts", { data, headers: { Origin: origin } });
  for (let round = 0; round < 2; round += 1) {
    const ok = await post({ question_id: solid.id, context: "study", confidence: 3, grade: "good" });
    expect(ok.ok()).toBeTruthy();
  }
  const miss = await post({ question_id: blind.id, context: "study", confidence: 4, answer: WRONG });
  expect(miss.ok()).toBeTruthy();

  await page.goto("/insights");
  const row = page.getByTestId(`topic-${w.topicId}`);
  await expect(row).toBeVisible();
  await row.getByText(/2 khái niệm/).click();

  const solidRow = page.getByTestId(`concept-${solid.concept_id}`);
  const blindRow = page.getByTestId(`concept-${blind.concept_id}`);
  await expect(solidRow.getByText("Mức 1 · Nhận diện")).toBeVisible();
  await expect(solidRow.getByText("Điểm mù")).toHaveCount(0);
  await expect(blindRow.getByText("Điểm mù")).toBeVisible();
  await expect(blindRow.getByText("Chưa vững mức nào")).toBeVisible();
});
```

Một backlog thật cần câu quá hạn, mà e2e không đổi được `due_at` qua API công khai. Việc **tạm dừng khi tồn đọng** được test đầy đủ ở backend (`test_a_backlog_over_the_budget_pauses_new_concepts`, `test_a_backlog_exactly_equal_to_the_budget_does_not_pause`, `test_a_backlog_over_the_budget_pauses_new_concepts` trong `test_planner_select.py`); e2e kiểm tra nhánh ngược (không tồn đọng thì không có thông báo) và chữ của thông báo được phủ bởi `plan.test.ts` (`pausedNotice`).

- [ ] **Step 2: Chạy e2e**

Run: `make e2e E2E_ARGS="e2e/planner.spec.ts"`
Expected: 3 test PASS. Nếu lệnh báo thiếu `E2E_ADMIN_USER`/`E2E_ADMIN_PASSWORD`, export chúng (admin có sẵn trong DB local, xem `scripts/e2e-local.sh`).

Run: `make e2e E2E_ARGS="e2e/study.spec.ts e2e/exam.spec.ts"`
Expected: PASS (xác nhận Study vẫn chạy với `DayPlan`; thông báo tiến độ `1/2` giữ nguyên khi lọc theo `topic_id`).

- [ ] **Step 3: Docs `srs.md`** — thêm vào cuối `docs/architecture/srs.md`:

```markdown

## Kế hoạch ngày (planner)

`backend/app/planner.py:plan_day` dựng hàng đợi cho `GET /api/study/queue?mode=normal|busy`.
Phần chọn câu là hàm thuần `select_plan`/`interleave` (test bằng dãy tường minh); phần SQL
chỉ lấy ứng viên. FSRS vẫn quyết định *khi nào* một câu đến hạn; planner quyết định *hôm nay
làm gì* với ngân sách thời gian.

| Thành phần | Quy tắc |
|---|---|
| Ngân sách | `mode=normal` → `users.daily_minutes` (mặc định 15); `mode=busy` → `users.busy_minutes` (mặc định 5) |
| Ước lượng/câu | flashcard 20s, vocab 20s, mcq 30s, true_false 30s, short_answer 90s, scenario 180s (`ESTIMATE_SECONDS`) |
| Thứ tự | (1) đến hạn: concept có blind spot 30 ngày gần nhất, rồi `lapses` giảm dần, rồi `due_at` tăng dần; (2) kiểm tra chéo; (3) câu chưa làm của concept đã giới thiệu, mastery thấp trước, cùng mastery theo `FORMAT_ORDER`; (4) concept mới |
| Cắt theo ngân sách | thêm lần lượt tới khi câu kế tiếp làm tổng vượt ngân sách thì dừng (không nhảy cóc). Luôn giữ ít nhất một câu nếu có ứng viên, kể cả khi một mình nó vượt ngân sách |
| Tạm dừng nạp mới | tổng ước lượng của **toàn bộ** câu đến hạn **>** ngân sách → không thêm concept mới, `paused_new=true`. Bằng đúng ngân sách thì không tạm dừng |
| Concept mới | tối đa `daily_new_concepts - introduced_today`, mỗi concept một câu mức mastery thấp nhất, theo `concepts.id` tăng dần |
| `introduced_today` | số concept có attempt đầu tiên trong ngày (theo `APP_TIMEZONE`), mọi context, kể cả `exam` |
| Interleaving | xếp lại tham lam: câu kế tiếp khác topic với câu trước, không được thì khác concept, không được thì giữ thứ tự ưu tiên |
| Không học bù | câu quá hạn nhiều ngày là câu đến hạn bình thường: xuất hiện một lần, tốn một suất ước lượng |

### Kiểm tra chéo và mastery

- Chuỗi đúng liên tiếp của một câu là dãy `attempts.correct = true` gần nhất, bỏ qua attempt
  chưa có `grade` (câu mở đang chờ người học xác nhận). Không lưu cờ riêng.
- Mastery của concept là `mastery_level` cao nhất trong các câu có chuỗi ≥ `CROSS_CHECK_STREAK`
  (= 2); tính cả câu đã `archived`; chưa có thì 0.
- Kiểm tra chéo: concept có mastery `m ≥ 1` và còn câu published chưa từng làm (chưa có
  `review_states`) ở mức `> m` thì đưa vào kế hoạch câu ở mức **cao hơn gần nhất** (spec ghi
  "mức cao nhất gần đó"; planner hiểu là nhích lên từng mức một). Mỗi concept chỉ góp tối đa
  một câu chưa làm mỗi ngày. Lý do trả về là `cross_check`; không tính vào concept mới và
  không đụng lịch FSRS của câu đã làm.

`GET /api/stats` trả `new_remaining = max(0, daily_new_concepts - introduced_today)`.
```

- [ ] **Step 4: Docs `frontend.md`** — trong `docs/architecture/frontend.md`: (a) ở mục Today (dòng nhắc `AppHeader`/Today) thêm đoạn sau; (b) ở mục Kiến thức/Insights thêm đoạn thứ hai; (c) ở mục admin Users thêm đoạn thứ ba:

```markdown
- Today: thẻ kế hoạch `PlanCard` đọc `GET /api/study/queue?limit=100&mode=` (ước tính phút, số câu, số khái niệm mới, ngân sách) kèm công tắc "Hôm nay bận" gửi `mode=busy`; khi `paused_new` hiện một dòng trung tính, không màu cảnh báo, không nhắc chuỗi. Nút "Bắt đầu ôn" dẫn tới `/study` hoặc `/study?mode=busy`. Logic chữ ở `lib/plan.ts`.
- Study: nhận `DayPlan.items` đúng thứ tự server (đã interleave), không sắp lại ở client; chip "Hôm nay bận" ghi `mode=busy` lên URL. `lib/queue.ts` đếm theo `reason` (`due`, `cross_check`, `next_level`, `new_concept`).
- Insights: mỗi chủ đề có `ConceptList` (thu gọn bằng `<details>`) liệt kê khái niệm với mức mastery 0..4 (`lib/concepts.ts`) và huy hiệu "Điểm mù"; thứ tự do server: điểm mù trước, rồi mastery thấp.
- Admin Tài khoản: ba ô giới hạn (`lib/userLimits.ts`, biên 1-240 / 0-50 / 1-60 khớp `UserPatch`).
```

- [ ] **Step 5: Docs hướng dẫn sử dụng** — `docs/huong-dan-su-dung.md`: (a) thay hàng bảng bắt đầu bằng `| **Hôm nay** (`/`)` bằng:

```markdown
| **Hôm nay** (`/`) | vòng tiến độ, **thẻ kế hoạch** (ước tính phút, số câu, số khái niệm mới, ngân sách phút) với công tắc **Hôm nay bận**, dải 7 ngày, 3 số (đến hạn, mới, chuỗi), tiến độ từng chủ đề, card câu sai và đề gần nhất. Nút làm mới ở góc phải |
```

(b) thêm mục sau "Một lượt ôn":

```markdown
### Kế hoạch ngày và ngày bận

- Mỗi ngày app lập danh sách theo **ngân sách phút** của tài khoản (mặc định 15 phút; ngày bận
  5 phút). Phút là ước lượng: thẻ/từ vựng 20 giây, trắc nghiệm 30 giây, câu ngắn 90 giây,
  tình huống 180 giây. Danh sách luôn có ít nhất một câu nếu còn câu cần làm.
- Bật **Hôm nay bận** ở màn Hôm nay (hoặc chip **Hôm nay bận** ở màn Ôn) để dùng ngân sách ngày
  bận; tắt thì về bình thường. Đây là lựa chọn của bạn mỗi lần, không cần giải thích gì.
- Thứ tự: câu đến hạn (khái niệm từng có điểm mù trước), rồi **kiểm tra chéo**
  (khi bạn đã đúng liên tiếp 2 lần ở một mức, câu mức cao hơn gần nhất của khái niệm đó xuất
  hiện), rồi câu chưa làm của khái niệm đã học, rồi khái niệm mới. Các câu được xen kẽ để
  tránh liên tiếp cùng chủ đề/khái niệm.
- Khi số câu đến hạn nhiều hơn ngân sách, app tạm không thêm khái niệm mới và báo bằng một
  dòng trung tính. Câu quá hạn nhiều ngày chỉ là câu đến hạn bình thường: không dồn thêm giờ.
- Khái niệm mới mỗi ngày bị giới hạn bởi `daily_new_concepts` (mặc định 5); làm một câu của
  khái niệm trong đề thi cũng tính là đã gặp khái niệm đó hôm nay.

Ở **Thống kê → Kiến thức** (`/insights`), mỗi chủ đề mở được danh sách khái niệm với mức đã
vững (1 Nhận diện, 2 Nhớ lại, 3 Hiểu bản chất, 4 Vận dụng) và nhãn **Điểm mù**.
```

(c) mục quản trị tài khoản: thay mô tả giới hạn thẻ mới/ngày (`grep -n "daily_new" docs/huong-dan-su-dung.md`) bằng: `Giới hạn mỗi tài khoản (sửa ở /admin/users): phút ôn mỗi ngày (1-240, mặc định 15), khái niệm mới mỗi ngày (0-50, mặc định 5), phút ngày bận (1-60, mặc định 5).`

- [ ] **Step 6: Mục lục docs** — `docs/README.md`: thêm cuối mục lục, sau dòng Plan bước 5 (hoặc bước gần nhất đang có):

```markdown
- [Plan bước 6: planner ngân sách ngày + insights theo concept](plans/2026-12-23-daily-planner-insights.md)
```

- [ ] **Step 7: Kiểm tra toàn bộ**

Run: `make check && make test`
Expected: xanh (ruff, mypy, tsc, vitest, build, check:contract, check:api, pytest toàn bộ).

Run: `make e2e E2E_ARGS="e2e/planner.spec.ts e2e/study.spec.ts e2e/exam.spec.ts e2e/insights.spec.ts"`
Expected: PASS.

- [ ] **Step 8: Commit code và docs**

```bash
git add web/e2e/planner.spec.ts docs/architecture/srs.md docs/architecture/frontend.md \
  docs/huong-dan-su-dung.md docs/README.md
git commit -m "docs(planner): daily plan, busy mode and concept insights"
```

- [ ] **Step 9: Đánh dấu xong bước** — lấy SHA: `git rev-parse --short HEAD`. Trong `docs/plans/2026-12-23-knowledge-trainer-roadmap.md`, hàng `| 6. Planner ngân sách + insights đầy đủ | ... | không | chưa làm |` đổi cột cuối thành ``xong (`<sha vừa lấy>`)``, rồi:

```bash
git add docs/plans/2026-12-23-knowledge-trainer-roadmap.md
git commit -m "docs(roadmap): mark step 6 done"
```

---

## Deploy

1. **Backup** DB trước (`deploy/backup`, xem `docs/huong-dan-chay-server.md`). Bước này không có migration nên không đổi schema; backup chỉ để phòng khi triển khai cùng đợt với bước trước.
2. **Triển khai** như thường lệ (`docker compose up -d --build`); không có `alembic upgrade` mới.
3. **Smoke check** (đăng nhập tài khoản người học):
   - `GET /api/study/queue` trả object có `budget_minutes`, `estimated_minutes`, `paused_new`, `count`, `items`; `items[]` không chứa `answer`, `back`, `explanation`, `reference_answer`, `key_points`.
   - Màn **Hôm nay** hiện thẻ kế hoạch; bật **Hôm nay bận** đổi "Ngân sách 15 phút" thành ngân sách ngày bận và số câu giảm.
   - Mở **Ôn** (`/study`) và làm một câu; `/api/stats` vẫn trả `new_remaining` hợp lý.
   - `/insights`: mở một chủ đề, thấy danh sách khái niệm có mức mastery.
   - `/admin/users`: sửa một tài khoản thành `daily_minutes=1`, `busy_minutes=60`, lưu được; nhập 241 hoặc 0 phút bị chặn ngay ở form.
4. **Lưu ý dữ liệu cũ:** mỗi item cũ là một concept riêng (bước 3) nên đến khi admin gộp concept, kiểm tra chéo hầu như không kích hoạt và `daily_new_concepts` tương đương số câu mới/ngày. Đây là hành vi mong đợi, không phải lỗi planner.
5. **Rollback:** không có migration, deploy lại image bước trước là đủ (client cũ gọi `/api/study/queue` mong list sẽ lỗi: rollback cả web và api cùng lúc).
