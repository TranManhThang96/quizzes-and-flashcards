# Bước 3: Concept-centric, 6 định dạng, câu mở tự chấm — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chuyển kho kiến thức sang `concepts` + `questions` (6 định dạng, `mastery_level`), thay `review_logs` bằng `attempts` + `ai_evaluations`, thêm API study mới (queue không lộ đáp án, reveal, attempts, `/grade` cho câu mở tự chấm), admin concepts (CRUD + gộp) và questions, exam chỉ `mcq`/`true_false`, rồi cập nhật web/e2e/docs.

**Architecture:** Migration `0011` gộp `items` → `questions`, mỗi item cũ thành một `concept`, `review_logs` → `attempts`; logic fold/hash chép sẵn trong migration, không import `app.*`. `backend/app/content.py` là nguồn duy nhất cho schema 6 định dạng, key/hash, `public_content`, `question_title`, `legacy_format`, `default_mastery`. `attempts.py` ghi attempt + gọi `reviews.update_review_state` (FSRS) khi đã có grade; câu mở để `grade NULL` tới khi người học xác nhận qua `/grade`. `planner.build_queue` tối giản (due → concept mới theo `daily_new_concepts` → câu chưa làm của concept đã giới thiệu). Pipeline candidate tạm giữ `kind`: commit tạo một concept mỗi candidate; bước 4 thay bằng nhóm concept.

**Tech Stack:** FastAPI, SQLAlchemy 2 async, Alembic, PostgreSQL (pgvector, pg_trgm), pydantic v2, pytest (Postgres thật), React 19, TanStack Query, Tailwind 4, Vitest, Playwright, openapi-typescript.

**Spec:** `docs/specs/2026-12-23-personal-knowledge-trainer-design.md` (mục 2, 4, 5 trừ 5.7, 6.1 không AI, 6.3, 7, 8, 9.3, 10, 11, 13, 14 bước 3). Hợp đồng tên: `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` mục "Sau bước 3". Plan giả định bước 1 (`2026-12-23-fsrs-scheduler.md`) và bước 2 (`2026-12-23-confidence-blind-spots.md`) đã xong đúng hợp đồng; bước 4+ (`ai-concept-pipeline.md`, `ai-grading.md`, `daily-planner-insights.md`) dùng đúng các tên plan này sinh ra.

## Global Constraints

- Định dạng: `flashcard`, `vocab`, `mcq`, `true_false`, `short_answer`, `scenario`; `OPEN_FORMATS = ("short_answer", "scenario")`, `CHOICE_FORMATS = ("mcq", "true_false")`. `mastery_level` 1..5 trong DB (check), API/UI chỉ 1..4 (`MasteryLevel = Literal[1,2,3,4]`). `level` giữ `easy..expert`.
- `content_key`: flashcard → `fold(front)`; vocab → `fold(word) + "\x1f" + fold(part_of_speech)`; mcq/true_false/short_answer → `fold(prompt)`; scenario → `fold(situation) + "\x1f" + fold(prompt)`. `content_hash = sha256(f"{format}\n{content_key}")`.
- `true_false` đúng 2 `options`; `mcq` 2..8 options khác nhau; `answer ∈ options`; `key_points` 1..10 mỗi ý 1..500 ký tự; `tradeoffs` 0..10; `reference_answer` ≤4000; `situation` ≤4000.
- `ChoiceContent` không có trường `type`; migration 0011 xoá `type` khỏi content của câu `mcq`/`true_false` cũ. Candidate vẫn giữ `kind`, content `question` vẫn giữ `type` tới bước 4; commit cũ tạo một concept mỗi candidate (`question_title`, `legacy_format`, `default_mastery`).
- `questions`: `concept_id` NOT NULL, composite FK `(concept_id, topic_id)` → `concepts(id, topic_id)` ON DELETE RESTRICT ON UPDATE CASCADE; unique `(topic_id, content_hash)` giữ nguyên; `concepts` unique `(id, topic_id)`, không unique title (UI cảnh báo trùng).
- `attempts`: `context` ∈ `study/wrong_queue/exam`; `confidence` 1..4 cho study/wrong_queue (bắt buộc ở API), NULL cho exam và dữ liệu migrate; `grade` NULL cho câu mở chờ xác nhận; `correct` NULL khi chưa chấm xong; `/grade` lần hai → 409; attempt của user khác → 404.
- Queue không bao giờ trả `back`, `answer`, `explanation`, `reference_answer`, `key_points`, `tradeoffs` trong `content`; `POST /questions/{id}/reveal` chỉ trả cho flashcard/vocab đã `published`.
- `Attempt.score` và `AiEvaluation.total_score` dùng `Double` (không dùng `real` float4 để tránh sai số đọc lại); `score` 0..10.
- `apply_review` và `POST /api/review/answer` bị xoá; mọi ghi lịch đi qua `reviews.update_review_state` (lock advisory + FSRS).
- Migration `0011_concepts_questions` không import `app.*`; chạy backup (`deploy/backup`) trước khi upgrade DB thật. Downgrade không bảo toàn dữ liệu mới.
- Tên/type dùng chung với bước 4–6: `dedupe.find_matches(..., format=..., exclude_question_id=...)`, `Match.question_id/format`, `SkippedOut.question_id`, `DuplicateOut` matches có `question_id`/`format`; `planner.QueueCard(question, concept_title, topic_name, due_at, is_new, reason)` với `reason ∈ {"due","next_level","new_concept"}`; `planner.introduced_concepts_today(db, user_id, now, tz) -> int`; `UserPatch`: `daily_minutes` 1..240, `daily_new_concepts` 0..50, `busy_minutes` 1..60.
- Giữ từ bước 2: phím độ tự tin `A/S/D/F` (1–4 vẫn là phím chấm của `GradeButtons`); topic chỉ hiện trong Insights nếu có ít nhất một câu `published`; blind spot bỏ câu `archived`; `item_title` bị thay bằng `question_title`.
- API đổi → `make openapi && pnpm --dir web run gen:api` + `web/scripts/check-contract.mjs` (`REQUIRED`), commit `docs/architecture/openapi.json` + `web/src/api/schema.d.ts` cùng commit. Trong chuỗi Task 1–11 cây mã backend chưa import được đầy đủ giữa các task (Task 2 tạm rút `app/main.py` còn auth/users/sources, mỗi task API gắn lại router của mình); **không deploy** cho tới khi Task 11 xong.
- Test chạy với Postgres thật (`backend/tests/conftest.py`); export `QUIZZ_TEST_DATABASE_URL` như `Makefile` khi chạy ngoài Makefile; test thuần dùng `uv run pytest tests/test_content.py --noconftest -q`.

## Review Focus

1. Queue trả về đúng 6 định dạng nhưng không lộ đáp án/giải thích/đáp án tham chiếu/key points/tradeoffs ở bất kỳ đâu trong response. Test ở Task 4 (`test_queue_never_exposes_answers_for_any_format`).
2. Dữ liệu cũ (flashcard, vocab, mcq, true_false, `review_logs`, exam) sau migration `0011`: mỗi item thành một concept, `type` bị xoá khỏi content câu trắc nghiệm, hash tính lại theo format, attempts giữ nguyên lịch sử, liên kết đề không đứt. Test ở Task 2 (`test_concepts_migration_maps_old_data`).
3. Hai lượt `/grade` đồng thời cho cùng một câu tự luận: chỉ một lượt thắng, lượt kia 409, lịch FSRS chỉ cập nhật một lần. Test ở Task 3 (`test_confirm_grade_is_applied_once_under_concurrency`) và API ở Task 4 (`test_grade_a_second_time_is_409`).
4. Gộp concept khác chủ đề hoặc có `target_id` nằm trong `source_ids`: phải 422 và không câu nào bị chuyển/xoá. Test ở Task 6 (`test_merge_rejects_concepts_from_another_topic_and_changes_nothing`).
5. Attempt câu mở đang chờ xác nhận (`grade NULL`): concept vẫn tính đã giới thiệu trong ngày (attempt đã tồn tại, kể cả nộp đề) nhưng câu đó chưa được xếp lịch FSRS và không bị đếm là đã làm xong khi kiểm tra câu chưa làm của concept khác. Test ở Task 3 (`test_a_pending_open_attempt_introduces_the_concept_without_scheduling`).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `backend/app/content.py` | 6 schema content, `parse_content`, `content_key`, `content_hash`, `public_content`, `question_title`, `legacy_format`, `default_mastery`; xoá `Kind`/`ItemStatus`/`QuestionContent`/`item_title` |
| `backend/app/models/concept.py`, `question.py`, `review.py`, `exam.py`, `user.py`, `__init__.py` | `Concept`, `Question`, `ReviewState.question_id`, `Attempt`, `AiEvaluation`, FK `question_id`, giới hạn user; xoá `Item`/`ReviewLog` |
| `backend/alembic/versions/0011_concepts_questions.py` | Migration gộp bảng + dữ liệu + constraint/index |
| `backend/alembic/versions/0008_candidates_and_embeddings.py` | Bỏ import `app.content`, chép `fold`/`content_key` vào migration |
| `backend/app/reviews.py` | `update_review_state`, `stats` (Attempt/Question); xoá `apply_review`, `build_queue`, `QueueCard` |
| `backend/app/attempts.py` | `grade_choice`, `AttemptResult`, `record_attempt`, `confirm_grade`, `latest_evaluation` |
| `backend/app/planner.py` | `QueueCard`, `introduced_concepts_today`, `build_queue` tối giản, `wrong_cards` |
| `backend/app/user/study.py` | Queue, reveal, attempts, `/grade`, wrong, stats; xoá `/review/answer` |
| `backend/app/exams.py`, `admin/exams.py`, `user/exams.py` | Exam chỉ `mcq`/`true_false`, FK `question_id`, submit ghi `Attempt` context `exam` |
| `backend/app/admin/concepts.py`, `admin/topics.py` | CRUD + merge concept; chặn xoá topic còn concept; đếm câu theo `questions` |
| `backend/app/admin/questions.py` (thay `admin/items.py`), `dedupe.py` | CRUD câu hỏi 6 định dạng, chọn/tạo concept, lock đáp án trong đề publish; dedupe theo `format` |
| `backend/app/admin/users.py`, `admin/overview.py`, `user/library.py`, `user/topics.py` | Limits mới, overview counts, vocab/attempts/series theo `Attempt`/`Question` |
| `backend/app/insights.py`, `user/insights.py` | Blind Spots nhóm theo concept |
| `backend/app/admin/candidates.py`, `generation.py`, `llm.py`, `cli.py` | Candidate giữ `kind`, commit tạo concept/câu theo `legacy_format`, đọc/ghi theo tên mới |
| `backend/app/main.py` | Gắn lại router theo từng task; cuối cùng đủ router + runner |
| `backend/tests/conftest.py`, `tests/test_content.py`, `test_migration_concepts.py`, `test_attempts.py`, `test_planner.py`, `test_study.py`, `test_questions.py`, `test_admin_concepts.py`, `test_insights.py`, ... | Factory mới (`make_concept`, `make_question`, `db`, `sessionmaker`), test mới/viết lại |
| `web/src/api/types.ts`, `endpoints.ts`, `web/scripts/check-contract.mjs` | Type + endpoint mới; `Grade`/`Confidence`/`ReviewSource` lấy từ `AttemptIn` |
| `web/src/lib/questionForm.ts` (+test), `questionText.ts` (+test), `status.ts`, `queue.ts`, `exam.ts`, `mastery.ts` | Validate 6 form, tiêu đề/tóm tắt câu hỏi, nhãn format, mastery |
| `web/src/components/admin/QuestionEditor.tsx`, `QuestionFields.tsx`, `QuestionTable.tsx`, `QuestionDrawer.tsx`, `CandidateEditor.tsx`, `ReviewModal.tsx`, `DuplicatePanel.tsx`, `ExamPreview.tsx` | Thay `Item*`, form 6 định dạng, chọn/tạo concept |
| `web/src/pages/admin/Questions.tsx`, `Concepts.tsx`, `Drafts.tsx`, `Topics.tsx`, `Users.tsx`, `Overview.tsx`, `components/admin/nav.ts`, `routes.tsx`, `CommandPalette.tsx` | Trang mới + nav "Câu hỏi"/"Khái niệm", limits |
| `web/src/components/StudySession.tsx`, `StudyCard.tsx`, `components/study/{FlipCard,ChoiceCard,OpenAnswerCard}.tsx`, `pages/user/Study.tsx`, `ReviewWrong.tsx`, `Vocab.tsx`, `Today.tsx`, `components/ExamRunner.tsx`, `ExamBuilder.tsx` | State machine học mới theo format, exam/vocab theo field mới |
| `web/e2e/fixtures.ts`, `admin-basic.spec.ts`, `admin-exam.spec.ts`, `study.spec.ts`, `exam.spec.ts` | E2E cập nhật |
| `docs/architecture/{openapi.json,srs.md,frontend.md,ai-pipeline.md}`, `docs/huong-dan-su-dung.md`, `docs/README.md`, `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` | Hợp đồng + tài liệu + trạng thái bước |

---

### Task 1: `content.py` — 6 định dạng, key/hash, public view

**Files:**
- Modify: `backend/app/content.py` (viết lại toàn bộ)
- Modify: `backend/alembic/versions/0008_candidates_and_embeddings.py:23` (bỏ `from app.content import ...`, chép helper vào file)
- Test: `backend/tests/test_content.py` (mới)

**Interfaces:**
- Consumes: `app.text.fold`, `app.text.normalize_ws`.
- Produces (Task 2 trở đi):
  - `Format = Literal["flashcard","vocab","mcq","true_false","short_answer","scenario"]`, `OPEN_FORMATS = ("short_answer","scenario")`, `CHOICE_FORMATS = ("mcq","true_false")`, `FORMATS`, `MasteryLevel = Literal[1,2,3,4]`, `Level`, `QuestionStatus`.
  - Models `FlashcardContent`, `VocabContent`, `ChoiceContent`, `ShortAnswerContent`, `ScenarioContent`; `Content = FlashcardContent | VocabContent | ChoiceContent | ShortAnswerContent | ScenarioContent`.
  - `parse_content(format: str, raw: dict[str, Any]) -> Content` (raise `ValidationError`; context `format` để kiểm `true_false` đúng 2 options).
  - `content_key(format: str, content: Content) -> str`, `content_hash(format: str, content: Content) -> str`.
  - `public_content(format: str, content: dict[str, Any]) -> dict[str, Any]`.
  - `question_title(format: str, content: dict[str, Any]) -> str` (≤200), `legacy_format(kind: str, content: dict[str, Any]) -> Format`, `default_mastery(format: str) -> int`.

- [ ] **Step 1: Viết test thất bại** — tạo `backend/tests/test_content.py`:

```python
import hashlib

import pytest
from pydantic import ValidationError

from app.content import (
    CHOICE_FORMATS,
    FORMATS,
    OPEN_FORMATS,
    content_hash,
    content_key,
    default_mastery,
    legacy_format,
    parse_content,
    public_content,
    question_title,
)
from app.text import fold

FLASHCARD = {"front": "Thủ đô Pháp?", "back": "Paris"}
VOCAB = {
    "word": "resilient",
    "part_of_speech": "adjective",
    "meaning": "kiên cường",
    "ipa": "/rɪˈzɪliənt/",
    "examples": ["She is resilient."],
}
MCQ = {"prompt": "2 + 2?", "options": ["3", "4"], "answer": "4", "explanation": "Bốn"}
TF = {"prompt": "2 + 2 = 4?", "options": ["Đúng", "Sai"], "answer": "Đúng", "explanation": ""}
SHORT = {
    "prompt": "Vì sao lãi kép tăng nhanh?",
    "reference_answer": "Vì lãi được tính trên cả gốc lẫn lãi cũ.",
    "key_points": ["Lãi trên gốc", "Lãi trên lãi cũ"],
    "explanation": "",
}
SCENARIO = {
    "situation": "Bạn vay 100 triệu lãi 10%/năm, không trả trong 2 năm.",
    "prompt": "Số tiền phải trả sau 2 năm?",
    "reference_answer": "121 triệu nếu lãi kép hằng năm.",
    "key_points": ["Lãi kép", "Thời hạn 2 năm"],
    "tradeoffs": ["Lãi đơn cho 120 triệu"],
    "explanation": "",
}


def test_the_six_formats_and_groups_match_the_spec():
    assert FORMATS == ("flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario")
    assert OPEN_FORMATS == ("short_answer", "scenario")
    assert CHOICE_FORMATS == ("mcq", "true_false")
    assert [default_mastery(f) for f in FORMATS] == [1, 1, 2, 2, 3, 4]


@pytest.mark.parametrize(
    ("format_", "raw"),
    [("flashcard", FLASHCARD), ("vocab", VOCAB), ("mcq", MCQ), ("true_false", TF),
     ("short_answer", SHORT), ("scenario", SCENARIO)],
)
def test_each_format_parses_and_keeps_its_fields(format_, raw):
    parsed = parse_content(format_, raw)
    assert parsed.model_dump() == raw


@pytest.mark.parametrize(
    ("format_", "raw"),
    [
        ("flashcard", {"front": "", "back": "b"}),
        ("mcq", {"prompt": "p", "options": ["4"], "answer": "4"}),
        ("mcq", {"prompt": "p", "options": ["4", "4"], "answer": "4"}),
        ("mcq", {"prompt": "p", "options": ["3", "4"], "answer": "5"}),
        ("true_false", {"prompt": "p", "options": ["Đúng", "Sai", "Không rõ"], "answer": "Đúng"}),
        ("short_answer", {**SHORT, "key_points": []}),
        ("short_answer", {**SHORT, "key_points": [""]}),
        ("short_answer", {**SHORT, "key_points": ["x" * 501]}),
        ("short_answer", {**SHORT, "key_points": [f"điểm {i}" for i in range(11)]}),
        ("scenario", {**SCENARIO, "tradeoffs": [f"đánh đổi {i}" for i in range(11)]}),
        ("scenario", {**SCENARIO, "situation": ""}),
    ],
)
def test_invalid_content_is_rejected(format_, raw):
    with pytest.raises(ValidationError):
        parse_content(format_, raw)


def test_true_false_needs_exactly_two_options_while_mcq_can_have_three():
    assert len(parse_content("mcq", {**MCQ, "options": ["3", "4", "5"]}).options) == 3
    with pytest.raises(ValidationError, match="exactly two options"):
        parse_content("true_false", {**TF, "options": ["Đúng", "Sai", "Không rõ"]})


def test_keys_follow_the_format_formula():
    assert content_key("flashcard", parse_content("flashcard", FLASHCARD)) == fold("Thủ đô Pháp?")
    assert content_key("vocab", parse_content("vocab", VOCAB)) == (
        f"{fold('resilient')}\x1f{fold('adjective')}"
    )
    assert content_key("mcq", parse_content("mcq", MCQ)) == fold("2 + 2?")
    assert content_key("true_false", parse_content("true_false", TF)) == fold("2 + 2 = 4?")
    assert content_key("short_answer", parse_content("short_answer", SHORT)) == fold(SHORT["prompt"])
    assert content_key("scenario", parse_content("scenario", SCENARIO)) == (
        f"{fold(SCENARIO['situation'])}\x1f{fold(SCENARIO['prompt'])}"
    )


def test_the_same_prompt_in_two_formats_hashes_differently():
    raw = {"prompt": "2 + 2?", "options": ["Đúng", "Sai"], "answer": "Đúng"}
    mcq = parse_content("mcq", raw)
    tf = parse_content("true_false", raw)
    assert content_hash("mcq", mcq) != content_hash("true_false", tf)
    assert content_hash("mcq", mcq) == hashlib.sha256(
        f"mcq\n{fold('2 + 2?')}".encode()
    ).hexdigest()


def test_public_content_hides_answers_for_every_format():
    assert public_content("flashcard", FLASHCARD) == {"front": FLASHCARD["front"]}
    assert public_content("vocab", VOCAB) == {
        "word": "resilient",
        "part_of_speech": "adjective",
    }
    assert public_content("mcq", MCQ) == {"prompt": MCQ["prompt"], "options": MCQ["options"]}
    assert public_content("true_false", TF) == {"prompt": TF["prompt"], "options": TF["options"]}
    assert public_content("short_answer", SHORT) == {"prompt": SHORT["prompt"]}
    assert public_content("scenario", SCENARIO) == {
        "situation": SCENARIO["situation"],
        "prompt": SCENARIO["prompt"],
    }
    leaked = {"back", "answer", "explanation", "reference_answer", "key_points", "tradeoffs", "meaning"}
    for format_, raw in (
        ("flashcard", FLASHCARD), ("vocab", VOCAB), ("mcq", MCQ), ("true_false", TF),
        ("short_answer", SHORT), ("scenario", SCENARIO),
    ):
        assert not leaked & set(public_content(format_, raw))


def test_question_title_is_a_single_line_of_at_most_200_chars():
    assert question_title("flashcard", FLASHCARD) == "Thủ đô Pháp?"
    assert question_title("vocab", VOCAB) == "resilient (adjective)"
    assert question_title("mcq", MCQ) == "2 + 2?"
    assert question_title("scenario", SCENARIO) == SCENARIO["prompt"]
    long_prompt = "  Câu   dài " + "x" * 300
    title = question_title("short_answer", {"prompt": long_prompt})
    assert len(title) == 200 and "  " not in title


def test_legacy_format_maps_kinds_and_content_type():
    assert legacy_format("flashcard", FLASHCARD) == "flashcard"
    assert legacy_format("vocab", VOCAB) == "vocab"
    assert legacy_format("question", {"type": "mcq"}) == "mcq"
    assert legacy_format("question", {"type": "true_false"}) == "true_false"
    with pytest.raises(ValueError):
        legacy_format("podcast", {})
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_content.py --noconftest -q`
Expected: FAIL, `ImportError` cho `CHOICE_FORMATS`, `public_content`, `question_title`.

- [ ] **Step 3: Viết `backend/app/content.py`** (thay toàn bộ):

```python
import hashlib
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, ValidationInfo, model_validator

from app.text import fold, normalize_ws

Level = Literal["easy", "medium", "hard", "expert"]
Format = Literal[
    "flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario"
]
QuestionStatus = Literal["draft", "published", "archived"]
MasteryLevel = Literal[1, 2, 3, 4]

OPEN_FORMATS: tuple[Format, ...] = ("short_answer", "scenario")
CHOICE_FORMATS: tuple[Format, ...] = ("mcq", "true_false")
FORMATS: tuple[Format, ...] = (
    "flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario"
)

# One "point" is short enough to be shown as a bullet in the rubric.
Point = Annotated[str, Field(min_length=1, max_length=500)]


class FlashcardContent(BaseModel):
    front: str = Field(min_length=1, max_length=2000)
    back: str = Field(min_length=1, max_length=4000)


class VocabContent(BaseModel):
    word: str = Field(min_length=1, max_length=200)
    part_of_speech: str = Field(min_length=1, max_length=40)
    meaning: str = Field(min_length=1, max_length=2000)
    ipa: str = Field(default="", max_length=200)
    examples: list[str] = Field(default_factory=list, max_length=10)


class ChoiceContent(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    options: list[str] = Field(min_length=2, max_length=8)
    answer: str = Field(min_length=1, max_length=2000)
    explanation: str = Field(default="", max_length=4000)

    @model_validator(mode="after")
    def _options_are_consistent(self, info: ValidationInfo) -> "ChoiceContent":
        if info.context and info.context.get("format") == "true_false" and len(self.options) != 2:
            raise ValueError("true_false questions need exactly two options")
        if len(set(self.options)) != len(self.options):
            raise ValueError("options must be unique")
        if self.answer not in self.options:
            raise ValueError("answer must be one of the options")
        return self


class ShortAnswerContent(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    reference_answer: str = Field(min_length=1, max_length=4000)
    key_points: list[Point] = Field(min_length=1, max_length=10)
    explanation: str = Field(default="", max_length=4000)

    @model_validator(mode="after")
    def _points_are_not_blank(self) -> "ShortAnswerContent":
        if any(not point.strip() for point in self.key_points):
            raise ValueError("key_points must not contain blank entries")
        return self


class ScenarioContent(ShortAnswerContent):
    situation: str = Field(min_length=1, max_length=4000)
    tradeoffs: list[Point] = Field(default_factory=list, max_length=10)


Content = FlashcardContent | VocabContent | ChoiceContent | ShortAnswerContent | ScenarioContent

_SCHEMAS: dict[str, type[BaseModel]] = {
    "flashcard": FlashcardContent,
    "vocab": VocabContent,
    "mcq": ChoiceContent,
    "true_false": ChoiceContent,
    "short_answer": ShortAnswerContent,
    "scenario": ScenarioContent,
}

_PUBLIC_FIELDS: dict[str, tuple[str, ...]] = {
    "flashcard": ("front",),
    "vocab": ("word", "part_of_speech"),
    "mcq": ("prompt", "options"),
    "true_false": ("prompt", "options"),
    "short_answer": ("prompt",),
    "scenario": ("situation", "prompt"),
}

_MASTERY: dict[str, int] = {
    "flashcard": 1,
    "vocab": 1,
    "mcq": 2,
    "true_false": 2,
    "short_answer": 3,
    "scenario": 4,
}


def parse_content(format: str, raw: dict[str, Any]) -> Content:
    """Validate one question payload against its format's schema."""
    try:
        schema = _SCHEMAS[format]
    except KeyError as exc:
        raise ValueError(f"Unknown format: {format}") from exc
    return schema.model_validate(raw, context={"format": format})  # type: ignore[return-value]


def content_key(format: str, content: Content) -> str:
    if format == "flashcard":
        assert isinstance(content, FlashcardContent)
        return fold(content.front)
    if format == "vocab":
        assert isinstance(content, VocabContent)
        return f"{fold(content.word)}\x1f{fold(content.part_of_speech)}"
    if format == "scenario":
        assert isinstance(content, ScenarioContent)
        return f"{fold(content.situation)}\x1f{fold(content.prompt)}"
    assert isinstance(content, (ChoiceContent, ShortAnswerContent))
    return fold(content.prompt)


def content_hash(format: str, content: Content) -> str:
    return hashlib.sha256(f"{format}\n{content_key(format, content)}".encode()).hexdigest()


def public_content(format: str, content: dict[str, Any]) -> dict[str, Any]:
    """Only the side shown before the learner answers; never answers or notes."""
    return {field: content.get(field) for field in _PUBLIC_FIELDS[format]}


def question_title(format: str, content: dict[str, Any]) -> str:
    """One line that names a question/concept; at most 200 characters."""
    if format == "flashcard":
        raw = str(content.get("front", ""))
    elif format == "vocab":
        raw = f"{content.get('word', '')} ({content.get('part_of_speech', '')})"
    else:
        raw = str(content.get("prompt", ""))
    return normalize_ws(raw)[:200]


def legacy_format(kind: str, content: dict[str, Any]) -> Format:
    if kind == "flashcard" or kind == "vocab":
        return kind
    if kind == "question":
        return "true_false" if content.get("type") == "true_false" else "mcq"
    raise ValueError(f"Unknown legacy kind: {kind}")


def default_mastery(format: str) -> int:
    return _MASTERY[format]
```

- [ ] **Step 4: Bỏ import `app.*` khỏi migration 0008** — trong `backend/alembic/versions/0008_candidates_and_embeddings.py`, thay dòng `from app.content import content_key, parse_content` bằng bản chép tay (logic y hệt bản cũ) và đổi hai chỗ gọi (khoảng dòng 69-74):

```python
import re
import unicodedata


def _fold(value: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", value).casefold()).strip()


def _legacy_content_key(kind: str, content: dict) -> str:
    if kind == "flashcard":
        return _fold(str(content.get("front", "")))
    if kind == "vocab":
        return (
            f"{_fold(str(content.get('word', '')))}\x1f"
            f"{_fold(str(content.get('part_of_speech', '')))}"
        )
    return _fold(str(content.get("prompt", "")))
```

và trong vòng lặp backfill:

```python
        bind.execute(
            sa.text("update items set content_key = :key where id = :id"),
            {"key": _legacy_content_key(row["kind"], row["content"]), "id": row["id"]},
        )
```

- [ ] **Step 5: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_content.py --noconftest -q`
Expected: PASS (khoảng 30 case, tính cả parametrize). Ghi chú: từ đây tới hết Task 3, các module còn gọi `parse_content(kind, ...)`, `Kind`, `item_title`, `Item`, `ReviewLog` sẽ lỗi import; không chạy `make test-backend` và **không deploy** cho tới khi các task dưới port xong.

- [ ] **Step 6: Commit**

```bash
git add backend/app/content.py backend/tests/test_content.py \
  backend/alembic/versions/0008_candidates_and_embeddings.py
git commit -m "feat(content): six question formats with per-format keys and public views"
```

---

### Task 2: Models `Concept`/`Question`/`Attempt`/`AiEvaluation`, migration `0011`, conftest

**Files:**
- Create: `backend/app/models/concept.py`, `backend/app/models/question.py`, `backend/alembic/versions/0011_concepts_questions.py`, `backend/tests/test_migration_concepts.py`
- Modify: `backend/app/models/review.py` (viết lại), `exam.py` (`question_id`), `user.py` (limits), `__init__.py`; xoá `backend/app/models/item.py`
- Modify: `backend/app/main.py` (tạm chỉ gắn auth + admin users + admin sources, bỏ runner)
- Modify: `backend/tests/conftest.py` (factory `make_concept`, `make_question`, `db`, `sessionmaker`, lazy `create_app`), `backend/tests/test_migrations.py:23-36`
- Test: `backend/tests/test_migration_concepts.py`

**Interfaces:**
- Consumes: `content.question_title`, `content.default_mastery`, `content.FORMATS`, `content.Format`, `content.Content`.
- Produces (mọi task sau):
  - `Concept` (`concepts`), `Question` (`questions`), `ReviewState.question_id`, `Attempt` (`attempts`), `AiEvaluation` (`ai_evaluations`); `Attempt.answer: Mapped[Any]` JSONB; `Attempt.score: float | None` (Double); `AiEvaluation.total_score: float` (Double).
  - conftest: `make_concept(topic_id, *, title=None, summary="") -> Concept`; `make_question(topic_id, *, concept_id=None, format="flashcard", mastery_level=None, level="easy", content=None, status="draft") -> Question`; `sessionmaker` (async_sessionmaker) và `db` (AsyncSession) fixtures tách khỏi `app`; `make_exam(*, title: str, user_id: int, questions: list[int]) -> Exam`.
  - HTTP: không đổi ở task này.

- [ ] **Step 1: Viết test migration thất bại** — tạo `backend/tests/test_migration_concepts.py` (tự quản schema để chạy được cả khi app chưa import xong):

```python
import hashlib
import json
import os
import re
import unicodedata
from datetime import UTC, datetime
from pathlib import Path

import psycopg
from alembic import command
from alembic.config import Config

BACKEND_DIR = Path(__file__).resolve().parents[1]
TEST_DB_URL = os.environ["QUIZZ_TEST_DATABASE_URL"]


def _libpq_url() -> str:
    return TEST_DB_URL.replace("+psycopg", "", 1)


def _fold(value: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", value).casefold()).strip()


def _config() -> Config:
    with psycopg.connect(_libpq_url(), autocommit=True) as conn:
        conn.execute("drop schema public cascade")
        conn.execute("create schema public")
    os.environ["QUIZZ_DATABASE_URL"] = TEST_DB_URL
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    command.upgrade(config, "head")
    return config


def test_concepts_migration_maps_old_data():
    config = _config()
    command.downgrade(config, "0010")
    day = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)
    try:
        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            user_id = conn.execute(
                "insert into users (username, password_hash) "
                "values ('alice', 'x') returning id"
            ).fetchone()[0]
            topic_id = conn.execute(
                "insert into topics (name, slug) values ('Toán', 'toan') returning id"
            ).fetchone()[0]

            def item(kind: str, content: dict, hash_: str, prompt_key: str) -> int:
                return conn.execute(
                    "insert into items (topic_id, level, kind, content, status, "
                    "content_hash, content_key) values (%s, 'easy', %s, %s::jsonb, "
                    "'published', %s, %s) returning id",
                    (topic_id, kind, json.dumps(content), hash_, prompt_key),
                ).fetchone()[0]

            flash_id = item(
                "flashcard", {"front": "Thủ đô Pháp?", "back": "Paris"}, "h-flash", "thủ đô pháp?"
            )
            vocab_id = item(
                "vocab",
                {"word": "resilient", "part_of_speech": "adjective",
                 "meaning": "kiên cường", "ipa": "", "examples": []},
                "h-vocab",
                "resilient\x1fadjective",
            )
            mcq_content = {"type": "mcq", "prompt": "2 + 2?", "options": ["3", "4"],
                           "answer": "4", "explanation": "Bốn"}
            mcq_id = item("question", mcq_content, "h-mcq", "2 + 2?")
            tf_content = {"type": "true_false", "prompt": "Trời xanh?", "options": ["Đúng", "Sai"],
                          "answer": "Đúng", "explanation": ""}
            tf_id = item("question", tf_content, "h-tf", "trời xanh?")

            conn.execute(
                "insert into review_states (user_id, item_id, due_at, state, step, "
                "stability, difficulty, last_review, reps, lapses) values "
                "(%s, %s, %s, 2, null, 2.5, 4.0, %s, 2, 0)",
                (user_id, mcq_id, day, day),
            )
            for at, grade, correct, confidence in (
                (day, "good", True, 3), (day, "again", False, 4)
            ):
                conn.execute(
                    "insert into review_logs (user_id, item_id, grade, correct, "
                    "context, confidence, at) values (%s, %s, %s, %s, 'study', %s, %s)",
                    (user_id, mcq_id, grade, correct, confidence, at),
                )
            exam_id = conn.execute(
                "insert into exams (title, status, build_config, created_by) "
                "values ('Đề', 'published', '[]'::jsonb, %s) returning id",
                (user_id,),
            ).fetchone()[0]
            conn.execute(
                "insert into exam_items (exam_id, item_id, position) values (%s, %s, 1)",
                (exam_id, mcq_id),
            )
            exam_attempt_id = conn.execute(
                "insert into exam_attempts (user_id, exam_id, submitted_at, score) "
                "values (%s, %s, %s, 100) returning id",
                (user_id, exam_id, day),
            ).fetchone()[0]
            conn.execute(
                "insert into attempt_answers (attempt_id, item_id, answer, correct, "
                "answer_text, explanation_text, answered_at) values "
                "(%s, %s, '\"4\"'::jsonb, true, '4', 'Bốn', %s)",
                (exam_attempt_id, mcq_id, day),
            )

        command.upgrade(config, "head")

        with psycopg.connect(_libpq_url()) as conn:
            concepts = {
                row[0]: row[1]
                for row in conn.execute("select id, title from concepts order by id")
            }
            questions = {
                row[0]: row[1:]
                for row in conn.execute(
                    "select id, concept_id, format, mastery_level, content, "
                    "content_key, content_hash from questions"
                )
            }
            states = conn.execute(
                "select question_id, due_at, reps from review_states"
            ).fetchall()
            attempts = conn.execute(
                "select question_id, grade, correct, confidence, answer, score, "
                "exam_attempt_id from attempts order by id"
            ).fetchall()
            exam_items = conn.execute(
                "select question_id from exam_items"
            ).fetchall()
            answers = conn.execute(
                "select question_id from attempt_answers"
            ).fetchall()
            user_limits = conn.execute(
                "select daily_minutes, daily_new_concepts, busy_minutes from users "
                "where id = %s",
                (user_id,),
            ).fetchone()
            tables = {
                row[0]
                for row in conn.execute(
                    "select tablename from pg_tables where schemaname = 'public'"
                )
            }
            user_columns = {
                row[0]
                for row in conn.execute(
                    "select column_name from information_schema.columns "
                    "where table_name = 'users'"
                )
            }
    finally:
        command.upgrade(config, "head")

    assert tables >= {"concepts", "questions", "attempts", "ai_evaluations"}
    assert not {"items", "review_logs"} & tables
    assert "daily_new_limit" not in user_columns and user_limits == (15, 5, 5)

    # One concept per old item, titled from its content.
    assert len(concepts) == 4
    titles = set(concepts.values())
    assert titles == {"Thủ đô Pháp?", "resilient (adjective)", "2 + 2?", "Trời xanh?"}
    for concept_id, concept_title in concepts.items():
        assert concept_title in titles

    by_id = {qid: values for qid, values in questions.items()}
    for qid, expected_format, expected_mastery in (
        (flash_id, "flashcard", 1),
        (vocab_id, "vocab", 1),
        (mcq_id, "mcq", 2),
        (tf_id, "true_false", 2),
    ):
        concept_id, format_, mastery, content, key, digest = by_id[qid]
        assert (format_, mastery) == (expected_format, expected_mastery)
        assert concept_id in concepts
        if format_ in ("mcq", "true_false"):
            assert "type" not in content
            expected_key = _fold(content["prompt"])
        elif format_ == "flashcard":
            expected_key = _fold(content["front"])
        else:
            expected_key = f"{_fold(content['word'])}\x1f{_fold(content['part_of_speech'])}"
        assert key == expected_key
        assert digest == hashlib.sha256(
            f"{format_}\n{expected_key}".encode()
        ).hexdigest()

    assert states == [(mcq_id, day, 2)]
    assert attempts == [
        (mcq_id, "good", True, 3, None, None, None),
        (mcq_id, "again", False, 4, None, None, None),
    ]
    assert exam_items == [(mcq_id,)] and answers == [(mcq_id,)]
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_migration_concepts.py --noconftest -q`
Expected: FAIL, `alembic.util.exc.CommandError: Can't locate revision identified by '0011'` (hoặc bảng `questions` không tồn tại).

- [ ] **Step 3: Viết models** — tạo `backend/app/models/concept.py`:

```python
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Concept(Base):
    """Một kiến thức; nhiều câu hỏi ở các định dạng/mức làm chủ kiểm tra nó."""

    __tablename__ = "concepts"
    __table_args__ = (
        UniqueConstraint("id", "topic_id"),
        Index("ix_concepts_topic_id", "topic_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    topic_id: Mapped[int] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE")
    )
    title: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(
        Text, default="", server_default="", nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
```

tạo `backend/app/models/question.py`:

```python
from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Question(Base):
    __tablename__ = "questions"
    __table_args__ = (
        CheckConstraint(
            "format in ('flashcard', 'vocab', 'mcq', 'true_false', "
            "'short_answer', 'scenario')",
            name="format",
        ),
        CheckConstraint("mastery_level between 1 and 5", name="mastery_level"),
        CheckConstraint("level in ('easy', 'medium', 'hard', 'expert')", name="level"),
        CheckConstraint("status in ('draft', 'published', 'archived')", name="status"),
        ForeignKeyConstraint(
            ["concept_id", "topic_id"],
            ["concepts.id", "concepts.topic_id"],
            name="fk_questions_concept_id_concepts",
            ondelete="RESTRICT",
            onupdate="CASCADE",
        ),
        UniqueConstraint("topic_id", "content_hash"),
        Index("ix_questions_topic_status_format", "topic_id", "status", "format"),
        Index("ix_questions_concept_id", "concept_id"),
        Index("ix_questions_concept_mastery", "concept_id", "mastery_level"),
        Index("ix_questions_source_id", "source_id"),
        Index(
            "ix_questions_content_key_trgm",
            "content_key",
            postgresql_using="gin",
            postgresql_ops={"content_key": "gin_trgm_ops"},
        ),
        Index(
            "ix_questions_embedding_hnsw",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    topic_id: Mapped[int] = mapped_column(
        ForeignKey("topics.id", ondelete="CASCADE")
    )
    concept_id: Mapped[int] = mapped_column()
    format: Mapped[str] = mapped_column(String(16))
    mastery_level: Mapped[int] = mapped_column(SmallInteger)
    level: Mapped[str] = mapped_column(String(16))
    content: Mapped[dict[str, Any]] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(
        String(16), default="draft", server_default="draft"
    )
    content_hash: Mapped[str] = mapped_column(String(64))
    content_key: Mapped[str] = mapped_column(
        Text, default="", server_default="", nullable=False
    )
    embedding: Mapped[list[float] | None] = mapped_column(Vector(1536))
    source_id: Mapped[int | None] = mapped_column(ForeignKey("sources.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
```

viết lại `backend/app/models/review.py`:

```python
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Double,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ReviewState(Base):
    __tablename__ = "review_states"
    __table_args__ = (
        CheckConstraint("state in (1, 2, 3)", name="state"),
        Index("ix_review_states_user_due", "user_id", "due_at"),
    )

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    question_id: Mapped[int] = mapped_column(
        ForeignKey("questions.id", ondelete="CASCADE"), primary_key=True
    )
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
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


class Attempt(Base):
    """Một lượt làm câu hỏi: study, wrong_queue hoặc exam."""

    __tablename__ = "attempts"
    __table_args__ = (
        CheckConstraint("grade in ('again', 'hard', 'good', 'easy')", name="grade"),
        CheckConstraint(
            "context in ('study', 'exam', 'wrong_queue')", name="context"
        ),
        CheckConstraint("confidence between 1 and 4", name="confidence"),
        CheckConstraint("score is null or score between 0 and 10", name="score"),
        Index("ix_attempts_user_at", "user_id", "at"),
        Index("ix_attempts_question_at", "question_id", "at"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    question_id: Mapped[int] = mapped_column(
        ForeignKey("questions.id", ondelete="CASCADE")
    )
    context: Mapped[str] = mapped_column(String(16))
    # String option for choice questions, {"text": ...} for open answers, NULL for cards.
    answer: Mapped[Any] = mapped_column(JSONB, nullable=True)
    confidence: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    correct: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    score: Mapped[float | None] = mapped_column(Double, nullable=True)
    grade: Mapped[str | None] = mapped_column(String(8), nullable=True)
    exam_attempt_id: Mapped[int | None] = mapped_column(
        ForeignKey("exam_attempts.id", ondelete="SET NULL"), nullable=True
    )
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AiEvaluation(Base):
    """Kết quả chấm rubric (AI hoặc người học xác nhận); bản mới nhất là kết quả hiện tại."""

    __tablename__ = "ai_evaluations"
    __table_args__ = (
        CheckConstraint("source in ('ai', 'human')", name="source"),
        CheckConstraint(
            "suggested_grade is null or suggested_grade in ('again', 'hard', 'good', 'easy')",
            name="suggested_grade",
        ),
        Index("ix_ai_evaluations_attempt_id", "attempt_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    attempt_id: Mapped[int] = mapped_column(
        ForeignKey("attempts.id", ondelete="CASCADE")
    )
    source: Mapped[str] = mapped_column(String(8))
    model: Mapped[str | None] = mapped_column(String(64), nullable=True)
    criteria: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, server_default="[]"
    )
    total_score: Mapped[float] = mapped_column(Double)
    suggested_grade: Mapped[str | None] = mapped_column(String(8), nullable=True)
    feedback: Mapped[str] = mapped_column(Text, default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
```

- [ ] **Step 4: Sửa các model còn lại**
  - `backend/app/models/exam.py`: `ExamItem.item_id` → `question_id` (FK `questions.id`), `AttemptAnswer.item_id` → `question_id` (FK `questions.id`).
  - `backend/app/models/user.py`: thay `daily_new_limit` bằng:

```python
    daily_minutes: Mapped[int] = mapped_column(default=15, server_default="15")
    daily_new_concepts: Mapped[int] = mapped_column(default=5, server_default="5")
    busy_minutes: Mapped[int] = mapped_column(default=5, server_default="5")
```

  - `backend/app/models/__init__.py`: bỏ `Item`, `ReviewLog`; thêm `Concept`, `Question`, `Attempt`, `AiEvaluation` (`from app.models.concept import Concept`, `question import Question`, `review import AiEvaluation, Attempt, ReviewState`) và `__all__` cập nhật.
  - Xoá `backend/app/models/item.py`.

- [ ] **Step 5: Viết migration 0011** — tạo `backend/alembic/versions/0011_concepts_questions.py`:

```python
"""concepts, questions, attempts and ai evaluations

Revision ID: 0011
Revises: 0010
Create Date: 2026-12-23

Mỗi item cũ thành một concept riêng; content của câu trắc nghiệm bỏ `type`;
`review_logs` thành `attempts`; `ai_evaluations` tạo sẵn cho bước 5.
Logic fold/hash được chép vào file này (không import app.*). Backup trước khi
upgrade; downgrade chỉ khôi phục schema, không bảo toàn concept/attempt/evaluation.
"""

import hashlib
import json
import re
import unicodedata
from typing import Any, Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0011"
down_revision: Union[str, Sequence[str], None] = "0010"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_WS = re.compile(r"\s+")


def _fold(value: str) -> str:
    return _WS.sub(" ", unicodedata.normalize("NFC", value).casefold()).strip()


def _format(kind: str, content: dict[str, Any]) -> str:
    if kind == "flashcard" or kind == "vocab":
        return kind
    return "true_false" if content.get("type") == "true_false" else "mcq"


def _key(format_: str, content: dict[str, Any]) -> str:
    if format_ == "flashcard":
        return _fold(str(content.get("front", "")))
    if format_ == "vocab":
        return (
            f"{_fold(str(content.get('word', '')))}\x1f"
            f"{_fold(str(content.get('part_of_speech', '')))}"
        )
    if format_ == "scenario":
        return (
            f"{_fold(str(content.get('situation', '')))}\x1f"
            f"{_fold(str(content.get('prompt', '')))}"
        )
    return _fold(str(content.get("prompt", "")))


def _hash(format_: str, key: str) -> str:
    return hashlib.sha256(f"{format_}\n{key}".encode()).hexdigest()


def _title(format_: str, content: dict[str, Any]) -> str:
    if format_ == "flashcard":
        raw = str(content.get("front", ""))
    elif format_ == "vocab":
        raw = f"{content.get('word', '')} ({content.get('part_of_speech', '')})"
    else:
        raw = str(content.get("prompt", ""))
    return _WS.sub(" ", unicodedata.normalize("NFC", raw)).strip()[:200]


def _rename_constraint(table: str, old: str, new: str) -> None:
    op.execute(sa.text(f'ALTER TABLE "{table}" RENAME CONSTRAINT "{old}" TO "{new}"'))


def _rename_index(old: str, new: str) -> None:
    op.execute(sa.text(f'ALTER INDEX "{old}" RENAME TO "{new}"'))


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("daily_minutes", sa.Integer(), nullable=False, server_default="15"),
    )
    op.add_column(
        "users",
        sa.Column(
            "daily_new_concepts", sa.Integer(), nullable=False, server_default="5"
        ),
    )
    op.add_column(
        "users",
        sa.Column("busy_minutes", sa.Integer(), nullable=False, server_default="5"),
    )
    op.drop_column("users", "daily_new_limit")

    op.create_table(
        "concepts",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("topic_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.ForeignKeyConstraint(
            ["topic_id"], ["topics.id"], name=op.f("fk_concepts_topic_id_topics"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_concepts")),
        sa.UniqueConstraint("id", "topic_id", name=op.f("uq_concepts_id")),
    )
    op.create_index("ix_concepts_topic_id", "concepts", ["topic_id"])

    # Rename items -> questions and align every constraint/index name with the
    # naming convention so `alembic check` compares equal to the models.
    op.rename_table("items", "questions")
    op.execute(sa.text("ALTER SEQUENCE items_id_seq RENAME TO questions_id_seq"))
    for old, new in (
        ("pk_items", "pk_questions"),
        ("uq_items_topic_id", "uq_questions_topic_id"),
        ("ck_items_level", "ck_questions_level"),
        ("ck_items_status", "ck_questions_status"),
        ("fk_items_topic_id_topics", "fk_questions_topic_id_topics"),
        ("fk_items_source_id_sources", "fk_questions_source_id_sources"),
    ):
        _rename_constraint("questions", old, new)
    for old, new in (
        ("ix_items_source_id", "ix_questions_source_id"),
        ("ix_items_content_key_trgm", "ix_questions_content_key_trgm"),
        ("ix_items_embedding_hnsw", "ix_questions_embedding_hnsw"),
    ):
        _rename_index(old, new)

    op.add_column("questions", sa.Column("concept_id", sa.Integer(), nullable=True))
    op.add_column("questions", sa.Column("format", sa.String(length=16), nullable=True))
    op.add_column(
        "questions", sa.Column("mastery_level", sa.SmallInteger(), nullable=True)
    )

    bind = op.get_bind()
    rows = bind.execute(
        sa.text("select id, topic_id, kind, content from questions order by id")
    ).mappings().all()
    for row in rows:
        content = dict(row["content"])
        format_ = _format(row["kind"], content)
        if row["kind"] == "question":
            content.pop("type", None)
        concept_id = bind.execute(
            sa.text(
                "insert into concepts (topic_id, title, summary) "
                "values (:topic_id, :title, '') returning id"
            ),
            {"topic_id": row["topic_id"], "title": _title(format_, content)},
        ).scalar_one()
        key = _key(format_, content)
        bind.execute(
            sa.text(
                "update questions set concept_id = :concept_id, format = :format, "
                "mastery_level = :mastery, content = cast(:content as jsonb), "
                "content_key = :key, content_hash = :hash where id = :id"
            ),
            {
                "concept_id": concept_id,
                "format": format_,
                "mastery": 1 if format_ in ("flashcard", "vocab") else 2,
                "content": json.dumps(content, ensure_ascii=False),
                "key": key,
                "hash": _hash(format_, key),
                "id": row["id"],
            },
        )

    op.alter_column("questions", "concept_id", nullable=False)
    op.alter_column("questions", "format", nullable=False)
    op.alter_column("questions", "mastery_level", nullable=False)
    op.create_check_constraint(
        op.f("ck_questions_format"),
        "questions",
        "format in ('flashcard', 'vocab', 'mcq', 'true_false', "
        "'short_answer', 'scenario')",
    )
    op.create_check_constraint(
        op.f("ck_questions_mastery_level"),
        "questions",
        "mastery_level between 1 and 5",
    )
    op.create_foreign_key(
        op.f("fk_questions_concept_id_concepts"),
        "questions",
        "concepts",
        ["concept_id", "topic_id"],
        ["id", "topic_id"],
        ondelete="RESTRICT",
        onupdate="CASCADE",
    )
    op.drop_index("ix_items_topic_status_level", table_name="questions")
    op.create_index(
        "ix_questions_topic_status_format",
        "questions",
        ["topic_id", "status", "format"],
    )
    op.create_index("ix_questions_concept_id", "questions", ["concept_id"])
    op.create_index(
        "ix_questions_concept_mastery", "questions", ["concept_id", "mastery_level"]
    )
    op.drop_constraint("ck_questions_kind", "questions", type_="check")
    op.drop_column("questions", "kind")

    # review_states
    op.alter_column("review_states", "item_id", new_column_name="question_id")
    _rename_constraint(
        "review_states", "fk_review_states_item_id_items",
        "fk_review_states_question_id_questions",
    )
    # exam_items
    op.alter_column("exam_items", "item_id", new_column_name="question_id")
    _rename_constraint(
        "exam_items", "fk_exam_items_item_id_items",
        "fk_exam_items_question_id_questions",
    )
    # attempt_answers
    op.alter_column("attempt_answers", "item_id", new_column_name="question_id")
    _rename_constraint(
        "attempt_answers", "fk_attempt_answers_item_id_items",
        "fk_attempt_answers_question_id_questions",
    )

    # review_logs -> attempts
    op.rename_table("review_logs", "attempts")
    op.execute(sa.text("ALTER SEQUENCE review_logs_id_seq RENAME TO attempts_id_seq"))
    op.alter_column("attempts", "item_id", new_column_name="question_id")
    for old, new in (
        ("pk_review_logs", "pk_attempts"),
        ("fk_review_logs_item_id_items", "fk_attempts_question_id_questions"),
        ("fk_review_logs_user_id_users", "fk_attempts_user_id_users"),
        ("ck_review_logs_grade", "ck_attempts_grade"),
        ("ck_review_logs_context", "ck_attempts_context"),
        ("ck_review_logs_confidence", "ck_attempts_confidence"),
    ):
        _rename_constraint("attempts", old, new)
    _rename_index("ix_review_logs_user_at", "ix_attempts_user_at")
    _rename_index("ix_review_logs_item_at", "ix_attempts_question_at")
    op.alter_column("attempts", "grade", nullable=True)
    op.alter_column("attempts", "correct", nullable=True)
    op.add_column(
        "attempts",
        sa.Column("answer", postgresql.JSONB(), nullable=True),
    )
    op.add_column("attempts", sa.Column("score", sa.Double(), nullable=True))
    op.add_column(
        "attempts", sa.Column("exam_attempt_id", sa.Integer(), nullable=True)
    )
    op.create_check_constraint(
        op.f("ck_attempts_score"),
        "attempts",
        "score is null or score between 0 and 10",
    )
    op.create_foreign_key(
        op.f("fk_attempts_exam_attempt_id_exam_attempts"),
        "attempts",
        "exam_attempts",
        ["exam_attempt_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_table(
        "ai_evaluations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("attempt_id", sa.Integer(), nullable=False),
        sa.Column("source", sa.String(length=8), nullable=False),
        sa.Column("model", sa.String(length=64), nullable=True),
        sa.Column(
            "criteria",
            postgresql.JSONB(),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),
        sa.Column("total_score", sa.Double(), nullable=False),
        sa.Column("suggested_grade", sa.String(length=8), nullable=True),
        sa.Column("feedback", sa.Text(), nullable=False, server_default=""),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "source in ('ai', 'human')", name=op.f("ck_ai_evaluations_source")
        ),
        sa.CheckConstraint(
            "suggested_grade is null or suggested_grade in "
            "('again', 'hard', 'good', 'easy')",
            name=op.f("ck_ai_evaluations_suggested_grade"),
        ),
        sa.ForeignKeyConstraint(
            ["attempt_id"],
            ["attempts.id"],
            name=op.f("fk_ai_evaluations_attempt_id_attempts"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ai_evaluations")),
    )
    op.create_index("ix_ai_evaluations_attempt_id", "ai_evaluations", ["attempt_id"])


def downgrade() -> None:
    """Lossy: open-format questions, pending attempts and all new tables are dropped."""
    op.execute("delete from questions where format in ('short_answer', 'scenario')")
    op.execute("delete from attempts where grade is null")

    op.drop_index("ix_ai_evaluations_attempt_id", table_name="ai_evaluations")
    op.drop_table("ai_evaluations")
    op.drop_constraint(
        op.f("ck_attempts_score"), "attempts", type_="check"
    )
    op.drop_constraint(
        op.f("fk_attempts_exam_attempt_id_exam_attempts"),
        "attempts",
        type_="foreignkey",
    )
    for column in ("exam_attempt_id", "score", "answer"):
        op.drop_column("attempts", column)
    op.alter_column("attempts", "grade", nullable=False)
    op.alter_column("attempts", "correct", nullable=False)
    _rename_index("ix_attempts_question_at", "ix_review_logs_item_at")
    _rename_index("ix_attempts_user_at", "ix_review_logs_user_at")
    for old, new in (
        ("pk_attempts", "pk_review_logs"),
        ("fk_attempts_question_id_questions", "fk_review_logs_item_id_items"),
        ("fk_attempts_user_id_users", "fk_review_logs_user_id_users"),
        ("ck_attempts_grade", "ck_review_logs_grade"),
        ("ck_attempts_context", "ck_review_logs_context"),
        ("ck_attempts_confidence", "ck_review_logs_confidence"),
    ):
        _rename_constraint("attempts", old, new)
    op.alter_column("attempts", "question_id", new_column_name="item_id")
    op.rename_table("attempts", "review_logs")
    op.execute(sa.text("ALTER SEQUENCE attempts_id_seq RENAME TO review_logs_id_seq"))

    _rename_constraint(
        "attempt_answers", "fk_attempt_answers_question_id_questions",
        "fk_attempt_answers_item_id_items",
    )
    op.alter_column("attempt_answers", "question_id", new_column_name="item_id")
    _rename_constraint(
        "exam_items", "fk_exam_items_question_id_questions",
        "fk_exam_items_item_id_items",
    )
    op.alter_column("exam_items", "question_id", new_column_name="item_id")
    _rename_constraint(
        "review_states", "fk_review_states_question_id_questions",
        "fk_review_states_item_id_items",
    )
    op.alter_column("review_states", "question_id", new_column_name="item_id")

    op.add_column(
        "questions", sa.Column("kind", sa.String(length=16), nullable=True)
    )
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "select id, format, content_key, content from questions order by id"
        )
    ).mappings().all()
    for row in rows:
        format_ = row["format"]
        kind = "question" if format_ in ("mcq", "true_false") else format_
        content = dict(row["content"])
        if kind == "question":
            content["type"] = format_
        key = _key(format_, content)
        bind.execute(
            sa.text(
                "update questions set kind = :kind, content = cast(:content as jsonb), "
                "content_key = :key, content_hash = :hash where id = :id"
            ),
            {
                "kind": kind,
                "content": json.dumps(content, ensure_ascii=False),
                "key": key,
                "hash": hashlib.sha256(f"{kind}\n{key}".encode()).hexdigest(),
                "id": row["id"],
            },
        )
    op.alter_column("questions", "kind", nullable=False)
    op.create_check_constraint(
        op.f("ck_questions_kind"),
        "questions",
        "kind in ('flashcard', 'vocab', 'question')",
    )

    op.drop_index("ix_questions_concept_mastery", table_name="questions")
    op.drop_index("ix_questions_concept_id", table_name="questions")
    op.drop_index("ix_questions_topic_status_format", table_name="questions")
    op.create_index(
        "ix_items_topic_status_level", "questions", ["topic_id", "status", "level"]
    )
    op.drop_constraint(
        op.f("fk_questions_concept_id_concepts"), "questions", type_="foreignkey"
    )
    op.drop_constraint(
        op.f("ck_questions_mastery_level"), "questions", type_="check"
    )
    op.drop_constraint(op.f("ck_questions_format"), "questions", type_="check")
    for column in ("mastery_level", "format", "concept_id"):
        op.drop_column("questions", column)

    for old, new in (
        ("ix_questions_embedding_hnsw", "ix_items_embedding_hnsw"),
        ("ix_questions_content_key_trgm", "ix_items_content_key_trgm"),
        ("ix_questions_source_id", "ix_items_source_id"),
    ):
        _rename_index(old, new)
    for old, new in (
        ("pk_questions", "pk_items"),
        ("uq_questions_topic_id", "uq_items_topic_id"),
        ("ck_questions_level", "ck_items_level"),
        ("ck_questions_status", "ck_items_status"),
        ("fk_questions_topic_id_topics", "fk_items_topic_id_topics"),
        ("fk_questions_source_id_sources", "fk_items_source_id_sources"),
    ):
        _rename_constraint("questions", old, new)
    op.execute(sa.text("ALTER SEQUENCE questions_id_seq RENAME TO items_id_seq"))
    op.rename_table("questions", "items")

    op.drop_index("ix_concepts_topic_id", table_name="concepts")
    op.drop_table("concepts")
    op.add_column(
        "users",
        sa.Column("daily_new_limit", sa.Integer(), nullable=False, server_default="10"),
    )
    for column in ("busy_minutes", "daily_new_concepts", "daily_minutes"):
        op.drop_column("users", column)
```

- [ ] **Step 6: Cập nhật `backend/app/main.py` tạm thời** — chỉ giữ auth + admin users + admin sources; bỏ runner cho tới Task 11:

```python
def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    engine = make_engine(settings.database_url)
    sessionmaker = make_sessionmaker(engine)

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        yield
        await engine.dispose()

    dev = settings.environment == "dev"
    app = FastAPI(
        title="Quizzes and Flashcards",
        docs_url="/api/docs" if dev else None,
        openapi_url="/api/openapi.json" if dev else None,
        redoc_url=None,
        dependencies=[Depends(require_origin)],
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker

    @app.get("/api/health", tags=["ops"])
    async def health(db: AsyncSession = Depends(get_db)) -> dict[str, str]:
        await db.execute(text("select 1"))
        return {"status": "ok"}

    app.include_router(auth_router)
    app.include_router(admin_users_router)
    app.include_router(admin_sources_router)
    return app
```

(xoá các import router chưa dùng; Task 4, 5, 6, 7, 8, 9, 10, 11 gắn lại từng router; Task 11 khôi phục `GenerationRunner` + embedder + llm như file hiện tại.)

- [ ] **Step 7: Cập nhật conftest** — `backend/tests/conftest.py`:
  - Bỏ `from app.main import create_app` ở đầu file; trong fixture `app` thêm `from app.main import create_app` và tạo app. Thêm fixtures:

```python
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.db import make_engine, make_sessionmaker
from app.content import (
    content_hash, content_key, default_mastery, parse_content, question_title,
)
from app.models import (
    Concept, Exam, ExamItem, GenerationJob, Question, Source, Topic, User,
)
```

```python
@pytest_asyncio.fixture
async def sessionmaker(settings: Settings) -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = make_engine(settings.database_url)
    yield make_sessionmaker(engine)
    await engine.dispose()


@pytest_asyncio.fixture
async def db(sessionmaker: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    async with sessionmaker() as session:
        yield session


@pytest.fixture
def settings() -> Settings: ...  # giữ nguyên, đặt trước sessionmaker
```

  - `make_user`, `make_topic`, `make_source`, `make_job`, `make_exam`, `make_question`, `make_concept` dùng `sessionmaker` thay `app.state.sessionmaker`; `make_user` vẫn trả `User`.
  - Xoá `make_item`; thêm:

```python
@pytest_asyncio.fixture
async def make_concept(sessionmaker) -> Callable[..., Awaitable[Concept]]:
    async def _make(topic_id: int, *, title: str | None = None, summary: str = "") -> Concept:
        async with sessionmaker() as session:
            concept = Concept(
                topic_id=topic_id,
                title=title or f"Khái niệm {uuid4().hex[:8]}",
                summary=summary,
            )
            session.add(concept)
            await session.commit()
            return concept

    return _make


@pytest_asyncio.fixture
async def make_question(sessionmaker) -> Callable[..., Awaitable[Question]]:
    async def _make(
        topic_id: int,
        *,
        concept_id: int | None = None,
        format: str = "flashcard",
        mastery_level: int | None = None,
        level: str = "easy",
        content: dict | None = None,
        status: str = "draft",
    ) -> Question:
        token = uuid4().hex[:8]
        if content is None:
            content = {
                "flashcard": {"front": f"Front {token}", "back": "Back"},
                "vocab": {
                    "word": f"word-{token}", "part_of_speech": "noun",
                    "meaning": "nghĩa", "ipa": "", "examples": [],
                },
                "mcq": {
                    "prompt": f"2 + 2? ({token})", "options": ["3", "4"],
                    "answer": "4", "explanation": "Bốn",
                },
                "true_false": {
                    "prompt": f"2 + 2 = 4? ({token})", "options": ["Đúng", "Sai"],
                    "answer": "Đúng", "explanation": "",
                },
                "short_answer": {
                    "prompt": f"Vì sao? ({token})",
                    "reference_answer": "Vì lãi kép.",
                    "key_points": ["Lãi trên gốc", "Lãi trên lãi"],
                    "explanation": "",
                },
                "scenario": {
                    "situation": f"Bạn vay tiền ({token}).",
                    "prompt": "Số tiền phải trả?",
                    "reference_answer": "121 triệu.",
                    "key_points": ["Lãi kép"],
                    "tradeoffs": ["Lãi đơn"],
                    "explanation": "",
                },
            }[format]
        parsed = parse_content(format, content)
        async with sessionmaker() as session:
            if concept_id is None:
                concept = Concept(
                    topic_id=topic_id,
                    title=question_title(format, parsed.model_dump()),
                    summary="",
                )
                session.add(concept)
                await session.flush()
                concept_id = concept.id
            question = Question(
                topic_id=topic_id,
                concept_id=concept_id,
                format=format,
                mastery_level=mastery_level or default_mastery(format),
                level=level,
                content=parsed.model_dump(),
                content_hash=content_hash(format, parsed),
                content_key=content_key(format, parsed),
                status=status,
            )
            session.add(question)
            await session.commit()
            return question

    return _make
```

  - `make_exam` nhận `questions: list[int]` và tạo `ExamItem(exam_id=exam.id, question_id=question_id, position=position)`.
  - `app` fixture:

```python
@pytest_asyncio.fixture
async def app(settings: Settings, clean_db: None) -> AsyncIterator[FastAPI]:
    from app.main import create_app

    application = create_app(settings)
    yield application
    await application.state.engine.dispose()
```

- [ ] **Step 8: Cập nhật `backend/tests/test_migrations.py`** — đổi tên test/cột bảng `items` → `questions`:

```python
def test_questions_have_content_key_and_embedding_columns():
    import psycopg

    from tests.conftest import _libpq_url

    with psycopg.connect(_libpq_url()) as conn:
        columns = {
            row[0]
            for row in conn.execute(
                "select column_name from information_schema.columns "
                "where table_name = 'questions'"
            )
        }
    assert {"content_key", "embedding", "concept_id", "format", "mastery_level"} <= columns
```

- [ ] **Step 9: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_migrations.py tests/test_migration_concepts.py -q`
Expected: PASS (`test_migrations_match_the_models` chứng minh migration 0011 khớp models; `test_concepts_migration_maps_old_data` pass). Các test API cũ sẽ đỏ cho tới khi các task dưới viết lại; chưa chạy cả bộ.

- [ ] **Step 10: Commit**

```bash
git add backend/app/models backend/alembic/versions/0011_concepts_questions.py \
  backend/app/main.py backend/tests/conftest.py backend/tests/test_migrations.py \
  backend/tests/test_migration_concepts.py
git commit -m "feat(models): concepts, questions, attempts and migration 0011"
```

---

### Task 3: Dịch vụ `attempts.py`, `reviews.update_review_state`, `planner.build_queue` tối giản

**Files:**
- Create: `backend/app/attempts.py`, `backend/app/planner.py`
- Modify: `backend/app/reviews.py` (viết lại)
- Test: `backend/tests/test_attempts.py`, `backend/tests/test_planner.py` (mới)

**Interfaces:**
- Consumes: `Concept`, `Question`, `Attempt`, `AiEvaluation`, `ReviewState`, `User`, `SrsState`/`new_state`/`schedule`/`Grade`, `parse_content`, `OPEN_FORMATS`, `CHOICE_FORMATS`, `clock.day_start`, `clock.utcnow`.
- Produces (Task 4–11 dùng):
  - `reviews.update_review_state(db, *, user_id: int, question_id: int, grade: Grade, now: datetime) -> ReviewState`; `reviews.Stats`; `reviews.stats(db, *, user, now, tz) -> Stats`.
  - `attempts.InvalidAttempt(ValueError)`, `attempts.AttemptNotFound(LookupError)`, `attempts.AttemptAlreadyGraded(Exception)`; `grade_choice(content: ChoiceContent, answer: str) -> bool`; `@dataclass class AttemptResult(attempt: Attempt, question: Question, evaluation: AiEvaluation | None)`; `record_attempt(db, *, user_id, question, context, confidence, answer, now, grade=None) -> AttemptResult`; `confirm_grade(db, *, user_id, attempt_id, grade, score, now) -> AttemptResult`; `latest_evaluation(db, attempt_id) -> AiEvaluation | None`.
  - `planner.QueueCard(question, concept_title, topic_name, due_at, is_new, reason)`; `introduced_concepts_today(db, user_id, now, tz) -> int`; `build_queue(db, *, user, now, tz, limit, topic_id=None, level=None) -> list[QueueCard]`; `wrong_cards(db, *, user_id, now, limit) -> list[QueueCard]`.

- [ ] **Step 1: Viết test dịch vụ attempts thất bại** — tạo `backend/tests/test_attempts.py`:

```python
import asyncio
from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.attempts import (
    AttemptAlreadyGraded,
    AttemptNotFound,
    InvalidAttempt,
    confirm_grade,
    latest_evaluation,
    record_attempt,
)
from app.models import Attempt, ReviewState
from app.srs import SrsState, new_state, schedule

NOW = datetime(2026, 12, 23, 9, 0, tzinfo=UTC)


async def _question(db, make_topic, make_question, *, format="flashcard", **kwargs):
    topic = await make_topic("Toán")
    return await make_question(topic.id, format=format, status="published", **kwargs)


async def test_choice_is_graded_by_the_server_and_schedules(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="mcq")

    result = await record_attempt(
        db, user_id=user.id, question=question, context="study",
        confidence=3, answer="4", now=NOW,
    )
    await db.commit()

    assert result.attempt.grade == "good" and result.attempt.correct is True
    assert result.attempt.answer == "4" and result.attempt.score is None
    assert result.attempt.exam_attempt_id is None
    state = await db.get(ReviewState, (user.id, question.id))
    assert state is not None and state.reps == 1 and state.lapses == 0
    assert state.due_at == schedule(new_state(NOW), "good", NOW).due_at


async def test_wrong_choice_is_again_and_counts_a_lapse(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="true_false")

    result = await record_attempt(
        db, user_id=user.id, question=question, context="study",
        confidence=4, answer="Sai", now=NOW,
    )
    await db.commit()

    assert result.attempt.grade == "again" and result.attempt.correct is False
    state = await db.get(ReviewState, (user.id, question.id))
    assert state.lapses == 1 and state.reps == 1


async def test_choice_rejects_an_answer_outside_the_options(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="mcq")

    with pytest.raises(InvalidAttempt):
        await record_attempt(
            db, user_id=user.id, question=question, context="study",
            confidence=3, answer="99", now=NOW,
        )


async def test_flashcard_requires_a_grade_and_uses_it(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="flashcard")

    with pytest.raises(InvalidAttempt):
        await record_attempt(
            db, user_id=user.id, question=question, context="study",
            confidence=3, answer=None, now=NOW,
        )

    result = await record_attempt(
        db, user_id=user.id, question=question, context="wrong_queue",
        confidence=2, answer=None, now=NOW, grade="hard",
    )
    await db.commit()

    assert result.attempt.grade == "hard" and result.attempt.correct is True
    assert result.attempt.answer is None and result.attempt.context == "wrong_queue"
    assert (await db.get(ReviewState, (user.id, question.id))).reps == 1


async def test_open_answer_is_pending_without_schedule(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="short_answer")

    result = await record_attempt(
        db, user_id=user.id, question=question, context="study",
        confidence=3, answer="  Lãi tính trên gốc và lãi cũ.  ", now=NOW,
    )
    await db.commit()

    assert result.attempt.grade is None and result.attempt.correct is None
    assert result.attempt.answer == {"text": "Lãi tính trên gốc và lãi cũ."}
    assert result.attempt.score is None
    assert await db.get(ReviewState, (user.id, question.id)) is None


async def test_open_answer_rejects_blank_and_too_long_text(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="scenario")

    for text in ("   ", "x" * 5001):
        with pytest.raises(InvalidAttempt):
            await record_attempt(
                db, user_id=user.id, question=question, context="study",
                confidence=3, answer=text, now=NOW,
            )


async def test_confirm_grade_sets_grade_score_and_human_evaluation(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="scenario")
    pending = await record_attempt(
        db, user_id=user.id, question=question, context="study",
        confidence=3, answer="121 triệu", now=NOW,
    )
    await db.commit()

    result = await confirm_grade(
        db, user_id=user.id, attempt_id=pending.attempt.id, grade="good",
        score=7.5, now=NOW,
    )
    await db.commit()

    assert result.attempt.grade == "good" and result.attempt.correct is True
    assert result.attempt.score == 7.5
    assert result.evaluation is not None
    assert result.evaluation.source == "human" and result.evaluation.total_score == 7.5
    assert result.evaluation.criteria == []
    state = await db.get(ReviewState, (user.id, question.id))
    assert state.reps == 1 and state.lapses == 0
    assert await latest_evaluation(db, pending.attempt.id) == result.evaluation


async def test_confirm_grade_rejects_another_users_attempt(
    db, make_user, make_topic, make_question
):
    owner = await make_user("alice")
    other = await make_user("bob")
    question = await _question(db, make_topic, make_question, format="short_answer")
    pending = await record_attempt(
        db, user_id=owner.id, question=question, context="study",
        confidence=3, answer="câu trả lời", now=NOW,
    )
    await db.commit()

    with pytest.raises(AttemptNotFound):
        await confirm_grade(
            db, user_id=other.id, attempt_id=pending.attempt.id,
            grade="good", score=None, now=NOW,
        )


async def test_confirm_grade_a_second_time_raises(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    question = await _question(db, make_topic, make_question, format="short_answer")
    pending = await record_attempt(
        db, user_id=user.id, question=question, context="study",
        confidence=3, answer="câu trả lời", now=NOW,
    )
    await db.commit()
    await confirm_grade(
        db, user_id=user.id, attempt_id=pending.attempt.id, grade="good",
        score=None, now=NOW,
    )
    await db.commit()

    with pytest.raises(AttemptAlreadyGraded):
        await confirm_grade(
            db, user_id=user.id, attempt_id=pending.attempt.id, grade="again",
            score=2.0, now=NOW,
        )


async def test_confirm_grade_is_applied_once_under_concurrency(
    sessionmaker, make_user, make_topic, make_question
):
    async with sessionmaker() as s:
        user = await make_user("alice")
        topic = await make_topic("Toán")
        question = await make_question(
            topic.id, format="short_answer", status="published"
        )
        pending = await record_attempt(
            s, user_id=user.id, question=question, context="study",
            confidence=3, answer="câu trả lời", now=NOW,
        )
        await s.commit()
        attempt_id = pending.attempt.id

    async def _confirm(grade):
        async with sessionmaker() as s:
            try:
                await confirm_grade(
                    s, user_id=user.id, attempt_id=attempt_id, grade=grade,
                    score=None, now=NOW,
                )
                await s.commit()
                return "ok"
            except AttemptAlreadyGraded:
                await s.rollback()
                return "conflict"

    outcomes = await asyncio.gather(_confirm("good"), _confirm("again"))
    assert sorted(outcomes) == ["conflict", "ok"]
    async with sessionmaker() as s:
        state = await s.get(ReviewState, (user.id, question.id))
        attempt = await s.get(Attempt, attempt_id)
    assert state is not None and state.reps == 1
    assert attempt.grade in ("good", "again")
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_attempts.py -q`
Expected: FAIL, `ModuleNotFoundError: No module named 'app.attempts'`.

- [ ] **Step 3: Viết `backend/app/reviews.py`** (thay toàn bộ):

```python
from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.clock import day_start
from app.models import Attempt, Question, ReviewState, User
from app.planner import introduced_concepts_today
from app.srs import Grade, SrsState, new_state, schedule


async def update_review_state(
    db: AsyncSession,
    *,
    user_id: int,
    question_id: int,
    grade: Grade,
    now: datetime,
) -> ReviewState:
    """Advance one question's FSRS state. The caller writes the attempt and commits."""
    await db.execute(select(func.pg_advisory_xact_lock(user_id, question_id)))
    row = await db.get(ReviewState, (user_id, question_id))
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
        row = ReviewState(
            user_id=user_id,
            question_id=question_id,
            due_at=updated.due_at,
            state=updated.state,
            step=updated.step,
            stability=updated.stability,
            difficulty=updated.difficulty,
            last_review=updated.last_review,
            reps=updated.reps,
            lapses=updated.lapses,
        )
        db.add(row)
    else:
        row.due_at = updated.due_at
        row.state = updated.state
        row.step = updated.step
        row.stability = updated.stability
        row.difficulty = updated.difficulty
        row.last_review = updated.last_review
        row.reps = updated.reps
        row.lapses = updated.lapses
    return row


@dataclass(frozen=True)
class Stats:
    due_today: int
    new_remaining: int
    reviews_today: int
    accuracy_7d: float
    streak_days: int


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
            .join(Question, Question.id == ReviewState.question_id)
            .where(
                ReviewState.user_id == user.id,
                ReviewState.due_at <= now,
                Question.status == "published",
            )
        )
    ).scalar_one()
    # A pending open answer only counts as a review once the learner confirms a grade.
    graded = Attempt.grade.is_not(None)
    reviews_today = (
        await db.execute(
            select(func.count())
            .select_from(Attempt)
            .where(Attempt.user_id == user.id, Attempt.at >= start, graded)
        )
    ).scalar_one()
    week_ago = now - timedelta(days=7)
    week_total, week_correct = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(Attempt.correct.is_(True)),
            ).where(Attempt.user_id == user.id, Attempt.at >= week_ago, graded)
        )
    ).one()
    local_day = func.date(func.timezone(tz.key, Attempt.at))
    logged_days = set(
        (
            await db.execute(
                select(local_day)
                .where(Attempt.user_id == user.id, graded)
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
    introduced = await introduced_concepts_today(db, user.id, now, tz)
    return Stats(
        due_today=due_today,
        new_remaining=max(0, user.daily_new_concepts - introduced),
        reviews_today=reviews_today,
        accuracy_7d=(week_correct / week_total) if week_total else 0.0,
        streak_days=streak,
    )
```

- [ ] **Step 4: Viết `backend/app/planner.py`**:

```python
from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.clock import day_start
from app.models import Attempt, Concept, Question, ReviewState, Topic, User

_FORMAT_ORDER = {
    "flashcard": 0,
    "vocab": 1,
    "mcq": 2,
    "true_false": 3,
    "short_answer": 4,
    "scenario": 5,
}
_FORMAT_RANK = case(_FORMAT_ORDER, value=Question.format, else_=99)


@dataclass(frozen=True)
class QueueCard:
    question: Question
    concept_title: str
    topic_name: str
    due_at: datetime | None
    is_new: bool
    reason: str


async def introduced_concepts_today(
    db: AsyncSession, user_id: int, now: datetime, tz: ZoneInfo
) -> int:
    """Concepts whose very first attempt happened today (local day, any context)."""
    start = day_start(now, tz)
    first = (
        select(func.min(Attempt.at).label("first_at"))
        .join(Question, Question.id == Attempt.question_id)
        .where(Attempt.user_id == user_id)
        .group_by(Question.concept_id)
        .subquery()
    )
    stmt = select(func.count()).select_from(first).where(first.c.first_at >= start)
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
        select(Question, Concept.title, Topic.name, ReviewState.due_at)
        .join(Concept, Concept.id == Question.concept_id)
        .join(Topic, Topic.id == Question.topic_id)
        .join(
            ReviewState,
            (ReviewState.question_id == Question.id)
            & (ReviewState.user_id == user_id),
        )
        .where(ReviewState.due_at <= now, Question.status == "published")
        .order_by(ReviewState.due_at, Question.id)
        .limit(limit)
    )
    if topic_id is not None:
        stmt = stmt.where(Question.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(Question.level == level)
    if lapses_only:
        stmt = stmt.where(ReviewState.lapses > 0)
    return [
        QueueCard(question, concept_title, topic_name, due_at, False, "due")
        for question, concept_title, topic_name, due_at in (await db.execute(stmt)).all()
    ]


async def _new_concept_cards(
    db: AsyncSession,
    *,
    user_id: int,
    limit: int,
    topic_id: int | None,
    level: str | None,
) -> list[QueueCard]:
    if limit <= 0:
        return []
    attempted_q = aliased(Question)
    attempted = (
        select(attempted_q.concept_id)
        .join(Attempt, Attempt.question_id == attempted_q.id)
        .where(Attempt.user_id == user_id)
        .subquery()
    )
    stmt = (
        select(Question, Concept.title, Topic.name)
        .join(Concept, Concept.id == Question.concept_id)
        .join(Topic, Topic.id == Question.topic_id)
        .where(
            Question.status == "published",
            Question.concept_id.not_in(select(attempted.c.concept_id)),
        )
        .order_by(Question.concept_id, Question.mastery_level, _FORMAT_RANK, Question.id)
    )
    if topic_id is not None:
        stmt = stmt.where(Question.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(Question.level == level)
    picked: list[QueueCard] = []
    seen: set[int] = set()
    for question, concept_title, topic_name in (await db.execute(stmt)).all():
        if question.concept_id in seen:
            continue
        seen.add(question.concept_id)
        picked.append(
            QueueCard(question, concept_title, topic_name, None, True, "new_concept")
        )
        if len(picked) >= limit:
            break
    return picked


async def _next_level_cards(
    db: AsyncSession,
    *,
    user_id: int,
    limit: int,
    topic_id: int | None,
    level: str | None,
) -> list[QueueCard]:
    if limit <= 0:
        return []
    attempted_q = aliased(Question)
    attempted = (
        select(attempted_q.concept_id)
        .join(Attempt, Attempt.question_id == attempted_q.id)
        .where(Attempt.user_id == user_id)
        .subquery()
    )
    touched = select(Attempt.question_id).where(Attempt.user_id == user_id)
    reviewed = select(ReviewState.question_id).where(ReviewState.user_id == user_id)
    stmt = (
        select(Question, Concept.title, Topic.name)
        .join(Concept, Concept.id == Question.concept_id)
        .join(Topic, Topic.id == Question.topic_id)
        .where(
            Question.status == "published",
            Question.concept_id.in_(select(attempted.c.concept_id)),
            Question.id.not_in(touched),
            Question.id.not_in(reviewed),
        )
        .order_by(Question.mastery_level, _FORMAT_RANK, Question.id)
        .limit(limit)
    )
    if topic_id is not None:
        stmt = stmt.where(Question.topic_id == topic_id)
    if level is not None:
        stmt = stmt.where(Question.level == level)
    return [
        QueueCard(question, concept_title, topic_name, None, True, "next_level")
        for question, concept_title, topic_name in (await db.execute(stmt)).all()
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
    remaining = max(0, limit - len(due))
    introduced = await introduced_concepts_today(db, user.id, now, tz)
    quota = max(0, min(remaining, user.daily_new_concepts - introduced))
    new = await _new_concept_cards(
        db, user_id=user.id, limit=quota, topic_id=topic_id, level=level
    )
    next_level = await _next_level_cards(
        db,
        user_id=user.id,
        limit=max(0, remaining - len(new)),
        topic_id=topic_id,
        level=level,
    )
    return due + new + next_level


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
```

- [ ] **Step 5: Viết `backend/app/attempts.py`**:

```python
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import (
    CHOICE_FORMATS,
    OPEN_FORMATS,
    ChoiceContent,
    parse_content,
)
from app.models import AiEvaluation, Attempt, Question
from app.reviews import update_review_state
from app.srs import Grade

MAX_OPEN_ANSWER = 5000


class InvalidAttempt(ValueError):
    """The payload does not fit the question's format (→ 422)."""


class AttemptNotFound(LookupError):
    """No such attempt for this user (→ 404)."""


class AttemptAlreadyGraded(Exception):
    """The attempt already has a grade; /grade is one-shot (→ 409)."""


@dataclass
class AttemptResult:
    attempt: Attempt
    question: Question
    evaluation: AiEvaluation | None = None


def grade_choice(content: ChoiceContent, answer: str) -> bool:
    return answer == content.answer


async def record_attempt(
    db: AsyncSession,
    *,
    user_id: int,
    question: Question,
    context: str,
    confidence: int,
    answer: str | None,
    now: datetime,
    grade: Grade | None = None,
) -> AttemptResult:
    """Store one attempt and advance FSRS exactly when a grade already exists."""
    content = parse_content(question.format, question.content)
    stored_answer: object | None
    correct: bool | None
    final_grade: Grade | None

    if question.format in CHOICE_FORMATS:
        assert isinstance(content, ChoiceContent)
        if answer is None or answer not in content.options:
            raise InvalidAttempt("Answer must be one of the options")
        stored_answer = answer
        correct = grade_choice(content, answer)
        final_grade = "good" if correct else "again"
    elif question.format in OPEN_FORMATS:
        text = (answer or "").strip()
        if not 1 <= len(text) <= MAX_OPEN_ANSWER:
            raise InvalidAttempt("Answer text must be 1..5000 characters")
        stored_answer = {"text": text}
        correct = None
        final_grade = None
    else:
        if grade is None:
            raise InvalidAttempt("Flashcards and vocabulary need a grade")
        stored_answer = None
        correct = grade != "again"
        final_grade = grade

    attempt = Attempt(
        user_id=user_id,
        question_id=question.id,
        context=context,
        answer=stored_answer,
        confidence=confidence,
        correct=correct,
        grade=final_grade,
        score=None,
        exam_attempt_id=None,
        at=now,
    )
    db.add(attempt)
    await db.flush()
    if final_grade is not None:
        await update_review_state(
            db, user_id=user_id, question_id=question.id, grade=final_grade, now=now
        )
    return AttemptResult(attempt=attempt, question=question, evaluation=None)


async def confirm_grade(
    db: AsyncSession,
    *,
    user_id: int,
    attempt_id: int,
    grade: Grade,
    score: float | None,
    now: datetime,
) -> AttemptResult:
    """Learner confirms (and optionally scores) an open answer; one-shot."""
    attempt = (
        await db.execute(
            select(Attempt).where(Attempt.id == attempt_id).with_for_update()
        )
    ).scalar_one_or_none()
    if attempt is None or attempt.user_id != user_id:
        raise AttemptNotFound(attempt_id)
    if attempt.grade is not None:
        raise AttemptAlreadyGraded(attempt_id)
    question = await db.get(Question, attempt.question_id)
    assert question is not None

    attempt.grade = grade
    attempt.correct = grade != "again"
    evaluation: AiEvaluation | None = None
    if score is not None:
        attempt.score = score
        evaluation = AiEvaluation(
            attempt_id=attempt.id,
            source="human",
            model=None,
            criteria=[],
            total_score=score,
            suggested_grade=None,
            feedback="",
        )
        db.add(evaluation)
        await db.flush()
    await update_review_state(
        db, user_id=user_id, question_id=attempt.question_id, grade=grade, now=now
    )
    return AttemptResult(attempt=attempt, question=question, evaluation=evaluation)


async def latest_evaluation(
    db: AsyncSession, attempt_id: int
) -> AiEvaluation | None:
    stmt = (
        select(AiEvaluation)
        .where(AiEvaluation.attempt_id == attempt_id)
        .order_by(AiEvaluation.id.desc())
        .limit(1)
    )
    return (await db.execute(stmt)).scalar_one_or_none()
```

- [ ] **Step 6: Viết test planner thất bại** — tạo `backend/tests/test_planner.py`:

```python
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from app.attempts import confirm_grade, record_attempt
from app.models import Attempt, ReviewState, User
from app.planner import build_queue, introduced_concepts_today, wrong_cards
from app.reviews import stats

TZ = ZoneInfo("Asia/Ho_Chi_Minh")
NOW = datetime(2026, 12, 23, 3, 0, tzinfo=UTC)  # 10:00 sáng 23/12 giờ VN


async def _queue(db, user, **kwargs):
    return await build_queue(
        db, user=user, now=kwargs.pop("now", NOW), tz=TZ, limit=kwargs.pop("limit", 30),
        **kwargs,
    )


async def test_due_cards_come_first_ordered_by_due_at_and_hide_draft_archived(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    later = await make_question(topic.id, status="published")
    earlier = await make_question(topic.id, status="published")
    draft = await make_question(topic.id, status="draft")
    archived = await make_question(topic.id, status="archived")
    for question, due in ((later, NOW - timedelta(hours=1)), (earlier, NOW - timedelta(days=1))):
        db.add(ReviewState(user_id=user.id, question_id=question.id, due_at=due))
    await db.commit()

    cards = await _queue(db, user)

    assert [c.question.id for c in cards] == [earlier.id, later.id]
    assert [c.reason for c in cards] == ["due", "due"]
    assert all(not c.is_new for c in cards)
    assert draft.id not in [c.question.id for c in cards]
    assert archived.id not in [c.question.id for c in cards]


async def test_one_lowest_mastery_question_per_new_concept_with_format_preference(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    concept = await make_question(topic.id, status="published", format="vocab")
    await make_question(
        topic.id, concept_id=concept.concept_id, status="published",
        format="flashcard", mastery_level=1,
    )
    await make_question(
        topic.id, concept_id=concept.concept_id, status="published",
        format="short_answer", mastery_level=3,
    )

    cards = await _queue(db, user)

    assert len(cards) == 1
    card = cards[0]
    assert card.reason == "new_concept" and card.is_new
    assert card.question.concept_id == concept.concept_id
    assert card.question.mastery_level == 1
    assert card.question.format == "flashcard"
    assert card.concept_title


async def test_daily_new_concepts_limits_new_concepts_per_day(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    first = await make_question(topic.id, status="published", format="flashcard")
    second = await make_question(topic.id, status="published", format="flashcard")
    user = await db.get(User, user.id)
    user.daily_new_concepts = 1
    await db.commit()

    today_attempt = await record_attempt(
        db, user_id=user.id, question=first, context="study",
        confidence=3, answer=None, now=NOW, grade="good",
    )
    await db.commit()

    cards = await _queue(db, user)

    # Only one new concept is allowed today, and the concept just introduced
    # has no other question; the second concept must wait for tomorrow.
    assert cards == []


async def test_an_unseen_question_of_an_introduced_concept_is_next_level(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    flash = await make_question(topic.id, status="published", format="flashcard")
    other = await make_question(
        topic.id, concept_id=flash.concept_id, status="published",
        format="short_answer", mastery_level=3,
    )
    unrelated = await make_question(topic.id, status="published", format="vocab")
    await record_attempt(
        db, user_id=user.id, question=flash, context="study",
        confidence=3, answer=None, now=NOW, grade="good",
    )
    await db.commit()
    user = await db.get(User, user.id)
    user.daily_new_concepts = 0
    await db.commit()

    cards = await _queue(db, user)

    assert [c.question.id for c in cards] == [other.id]
    assert [c.reason for c in cards] == ["next_level"]
    assert unrelated.id not in [c.question.id for c in cards]


async def test_introduced_concepts_today_counts_first_attempts_only(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    yesterday_q = await make_question(topic.id, status="published")
    today_q = await make_question(topic.id, status="published")
    # 23:30 UTC on 22/12 is 06:30 on 23/12 in HCM: still today locally.
    await record_attempt(
        db, user_id=user.id, question=yesterday_q, context="study",
        confidence=3, answer=None, now=NOW - timedelta(days=1), grade="good",
    )
    await record_attempt(
        db, user_id=user.id, question=today_q, context="study",
        confidence=3, answer=None, now=datetime(2026, 12, 22, 23, 30, tzinfo=UTC),
        grade="good",
    )
    await record_attempt(
        db, user_id=user.id, question=today_q, context="study",
        confidence=3, answer=None, now=NOW, grade="good",
    )
    await db.commit()

    assert await introduced_concepts_today(db, user.id, NOW, TZ) == 1
    assert await introduced_concepts_today(
        db, user.id, NOW + timedelta(days=1), TZ
    ) == 0


async def test_an_exam_attempt_introduces_a_concept_today(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    exam_q = await make_question(topic.id, status="published", format="mcq")
    db.add(
        Attempt(
            user_id=user.id, question_id=exam_q.id, context="exam",
            answer="4", confidence=None, correct=True, grade="good", at=NOW,
        )
    )
    await db.commit()

    assert await introduced_concepts_today(db, user.id, NOW, TZ) == 1
    assert await _queue(db, user) == []


async def test_a_pending_open_attempt_introduces_the_concept_without_scheduling(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    open_q = await make_question(topic.id, status="published", format="short_answer")
    other = await make_question(
        topic.id, concept_id=open_q.concept_id, status="published", format="scenario",
        mastery_level=4,
    )
    pending = await record_attempt(
        db, user_id=user.id, question=open_q, context="study",
        confidence=3, answer="câu trả lời", now=NOW,
    )
    await db.commit()

    assert pending.attempt.grade is None
    assert await db.get(ReviewState, (user.id, open_q.id)) is None
    assert await introduced_concepts_today(db, user.id, NOW, TZ) == 1
    cards = await _queue(db, user)
    assert [c.question.id for c in cards] == [other.id]
    assert cards[0].reason == "next_level"


async def test_queue_filters_by_topic_and_level(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    easy = await make_question(math.id, status="published", level="easy")
    hard = await make_question(english.id, status="published", level="hard")

    assert [c.question.id for c in await _queue(db, user, topic_id=english.id)] == [hard.id]
    assert [c.question.id for c in await _queue(db, user, level="easy")] == [easy.id]


async def test_wrong_cards_lists_only_due_lapsed_questions(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    wrong = await make_question(topic.id, status="published")
    clean = await make_question(topic.id, status="published")
    db.add(ReviewState(user_id=user.id, question_id=wrong.id, due_at=NOW - timedelta(minutes=1), lapses=2))
    db.add(ReviewState(user_id=user.id, question_id=clean.id, due_at=NOW - timedelta(minutes=1), lapses=0))
    await db.commit()

    cards = await wrong_cards(db, user_id=user.id, now=NOW, limit=30)

    assert [c.question.id for c in cards] == [wrong.id]
    assert cards[0].reason == "due"


async def test_stats_counts_new_remaining_by_concept(
    db, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    first = await make_question(topic.id, status="published")
    await record_attempt(
        db, user_id=user.id, question=first, context="study",
        confidence=3, answer=None, now=NOW, grade="good",
    )
    await db.commit()
    user = await db.get(User, user.id)
    user.daily_new_concepts = 2
    await db.commit()

    result = await stats(db, user=user, now=NOW, tz=TZ)

    assert result.new_remaining == 1
    assert result.reviews_today == 1 and result.accuracy_7d == 1.0
```

- [ ] **Step 7: Chạy test, xác nhận pass (trước khi viết code phải fail như Step 2)**

Run: `cd backend && uv run pytest tests/test_attempts.py tests/test_planner.py -q`
Expected lần đầu (trước Step 3): FAIL `ModuleNotFoundError`; sau Step 3–5: PASS. Lưu ý `test_stats_counts_new_remaining_by_concept` import `app.planner`, nên phải tạo cả hai file.

- [ ] **Step 8: Commit**

```bash
git add backend/app/attempts.py backend/app/planner.py backend/app/reviews.py \
  backend/tests/test_attempts.py backend/tests/test_planner.py
git commit -m "feat(attempts): record attempts and a minimal concept-aware queue"
```

---

### Task 4: Study API mới — queue, reveal, attempts, `/grade`

**Files:**
- Modify: `backend/app/user/study.py` (viết lại), `backend/app/main.py` (gắn `user_study_router`)
- Test: `backend/tests/test_study.py` (viết lại)

**Interfaces:**
- Consumes: Task 3 (`build_queue`, `wrong_cards`, `stats`, `record_attempt`, `confirm_grade`, `InvalidAttempt`, `AttemptNotFound`, `AttemptAlreadyGraded`, `QueueCard`, `Stats`), `public_content`, `parse_content`, `Format`, `Confidence` (từ bước 2 trong `app.srs`).
- Produces:
  - `GET /api/study/queue?limit=&topic_id=&level=` → `list[QueueCardOut]` (`{question_id, concept_id, concept_title, topic_id, topic_name, format, mastery_level, level, content, is_new, due_at, reason}`).
  - `POST /api/study/questions/{question_id}/reveal` → `RevealOut {question_id, back?, meaning?, ipa?, examples?}`.
  - `POST /api/study/attempts` body `AttemptIn {question_id, context: "study"|"wrong_queue" = "study", confidence: 1..4, answer?, text?, grade?}` → `AttemptOut` (HTTP 200).
  - `POST /api/study/attempts/{attempt_id}/grade` body `{grade, score?}` → `AttemptOut`.
  - `GET /api/review/wrong` → `list[QueueCardOut]`; `GET /api/stats` → `StatsOut` (giữ field cũ, `new_remaining` theo concept).
  - `AttemptOut {id, question_id, confidence, answer, correct, grade, score, explanation, evaluation, needs_self_grade, reference_answer, key_points, tradeoffs}`; `EvaluationOut {criteria: [CriterionOut{name, score, max, rationale}], total_score, suggested_grade, feedback, source}`. `evaluation` **luôn `null`** từ `POST /attempts` ở bước 3 (bước 5 điền); `grade` returns `evaluation` khi có `score` (bản `source="human"`).
  - `POST /api/review/answer` bị xoá.
  - `app.srs.Confidence` được import lại từ `app.srs` (bước 2 tạo `Confidence`).

- [ ] **Step 1: Viết lại `backend/tests/test_study.py`** (thay toàn bộ):

```python
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import update

from app.models import Attempt, Question, ReviewState, User
from app.reviews import stats
from tests.conftest import login

TZ = ZoneInfo("Asia/Ho_Chi_Minh")
NOW = datetime(2026, 11, 3, 3, 0, tzinfo=UTC)


async def _login(client, make_user, username="alice"):
    user = await make_user(username, "correct-horse")
    await login(client, username, "correct-horse")
    return user


async def test_queue_returns_cards_without_answers_for_every_format(
    client, make_user, make_topic, make_question, app
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    formats = ("flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario")
    for format_ in formats:
        await make_question(topic.id, format=format_, status="published")
    # Cho phép 6 concept mới trong ngày.
    async with app.state.sessionmaker() as s:
        await s.execute(update(User).values(daily_new_concepts=10))
        await s.commit()

    resp = await client.get("/api/study/queue", params={"topic_id": topic.id})

    assert resp.status_code == 200
    cards = resp.json()
    assert len(cards) == 6
    assert {card["format"] for card in cards} == set(formats)
    assert {card["reason"] for card in cards} == {"new_concept"}
    forbidden = {"back", "answer", "explanation", "reference_answer", "key_points", "tradeoffs", "meaning"}
    for card in cards:
        assert not forbidden & set(card["content"])
        assert card["concept_id"] and card["concept_title"]
    assert {
        (card["format"], tuple(sorted(card["content"])))
        for card in cards
    } == {
        ("flashcard", ("front",)),
        ("vocab", ("part_of_speech", "word")),
        ("mcq", ("options", "prompt")),
        ("true_false", ("options", "prompt")),
        ("short_answer", ("prompt",)),
        ("scenario", ("prompt", "situation")),
    }
    # "4" cũng là một option hợp lệ nên chỉ kiểm các chuỗi chỉ có trong đáp án.
    assert "Giải thích" not in resp.text and "reference" not in resp.text


async def test_queue_honours_topic_level_and_due_first(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    due_math = await make_question(math.id, status="published", level="easy")
    new_english = await make_question(english.id, status="published", level="hard")
    async with app.state.sessionmaker() as s:
        s.add(
            ReviewState(
                user_id=user.id, question_id=due_math.id,
                due_at=datetime.now(UTC) - timedelta(hours=1),
            )
        )
        await s.commit()

    everything = (await client.get("/api/study/queue")).json()
    assert [card["question_id"] for card in everything] == [due_math.id, new_english.id]
    assert [card["reason"] for card in everything] == ["due", "new_concept"]
    filtered = (await client.get("/api/study/queue", params={"topic_id": english.id})).json()
    assert [card["question_id"] for card in filtered] == [new_english.id]
    by_level = (await client.get("/api/study/queue", params={"level": "easy"})).json()
    assert [card["question_id"] for card in by_level] == [due_math.id]


async def test_reveal_returns_only_for_published_flashcard_and_vocab(
    client, make_user, make_topic, make_question
):
    await _login(client, make_user)
    topic = await make_topic("Anh")
    flash = await make_question(topic.id, status="published", format="flashcard")
    vocab = await make_question(topic.id, status="published", format="vocab")
    mcq = await make_question(topic.id, status="published", format="mcq")
    draft = await make_question(topic.id, status="draft", format="flashcard")

    flash_body = (
        await client.post(f"/api/study/questions/{flash.id}/reveal")
    ).json()
    assert flash_body == {"question_id": flash.id, "back": "Back", "meaning": None, "ipa": None, "examples": None}

    vocab_body = (await client.post(f"/api/study/questions/{vocab.id}/reveal")).json()
    assert vocab_body["meaning"] == "nghĩa" and vocab_body["examples"] == []

    assert (await client.post(f"/api/study/questions/{mcq.id}/reveal")).status_code == 404
    assert (await client.post(f"/api/study/questions/{draft.id}/reveal")).status_code == 404
    assert (await client.post("/api/study/questions/9999/reveal")).status_code == 404


async def test_choice_attempt_is_graded_by_server_and_ignores_client_grade(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published", format="mcq")

    right = await client.post(
        "/api/study/attempts",
        json={
            "question_id": question.id, "confidence": 3, "answer": "4",
            "grade": "again",  # client cannot grade a choice question
        },
    )
    assert right.status_code == 200
    body = right.json()
    assert body["correct"] is True and body["grade"] == "good"
    assert body["score"] is None and body["needs_self_grade"] is False
    assert body["explanation"] == "Bốn" and body["evaluation"] is None
    assert body["reference_answer"] is None and body["key_points"] is None

    wrong = await client.post(
        "/api/study/attempts",
        json={"question_id": question.id, "confidence": 4, "answer": "3"},
    )
    assert wrong.json()["correct"] is False and wrong.json()["grade"] == "again"

    async with app.state.sessionmaker() as s:
        rows = list((await s.execute(Attempt.__table__.select())).all())
        state = await s.get(ReviewState, (user.id, question.id))
    assert len(rows) == 2 and state.reps == 2


async def test_attempt_validation_requires_confidence_and_matching_payload(
    client, make_user, make_topic, make_question
):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    mcq = await make_question(topic.id, status="published", format="mcq")
    flash = await make_question(topic.id, status="published", format="flashcard")
    open_q = await make_question(topic.id, status="published", format="short_answer")

    assert (await client.post("/api/study/attempts", json={"question_id": mcq.id, "answer": "4"})).status_code == 422
    assert (await client.post(
        "/api/study/attempts", json={"question_id": mcq.id, "confidence": 3, "answer": "99"}
    )).status_code == 422
    assert (await client.post(
        "/api/study/attempts", json={"question_id": flash.id, "confidence": 3}
    )).status_code == 422
    assert (await client.post(
        "/api/study/attempts", json={"question_id": open_q.id, "confidence": 3, "text": "   "}
    )).status_code == 422
    assert (await client.post(
        "/api/study/attempts", json={"question_id": open_q.id, "confidence": 3, "text": "x" * 5001}
    )).status_code == 422
    assert (await client.post(
        "/api/study/attempts", json={"question_id": 9999, "confidence": 3, "answer": "4"}
    )).status_code == 404
    draft = await make_question(topic.id, status="draft", format="mcq")
    assert (await client.post(
        "/api/study/attempts", json={"question_id": draft.id, "confidence": 3, "answer": "4"}
    )).status_code == 404
    assert (await client.post(
        "/api/study/attempts", json={"question_id": mcq.id, "confidence": 3, "answer": "4", "context": "exam"}
    )).status_code == 422


async def test_flashcard_attempt_requires_grade_and_stores_confidence(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    flash = await make_question(topic.id, status="published", format="flashcard")

    resp = await client.post(
        "/api/study/attempts",
        json={"question_id": flash.id, "confidence": 2, "grade": "hard", "context": "wrong_queue"},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["grade"] == "hard" and body["correct"] is True and body["answer"] is None
    assert body["confidence"] == 2
    async with app.state.sessionmaker() as s:
        attempt = (await s.execute(Attempt.__table__.select())).one()
    assert attempt.context == "wrong_queue" and attempt.confidence == 2


async def test_open_attempt_waits_for_self_grade_and_reference_answer(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published", format="short_answer")

    posted = await client.post(
        "/api/study/attempts",
        json={"question_id": question.id, "confidence": 3, "text": "Lãi kép"},
    )
    assert posted.status_code == 200
    body = posted.json()
    assert body["grade"] is None and body["correct"] is None
    assert body["needs_self_grade"] is True
    assert body["answer"] == {"text": "Lãi kép"}
    assert body["reference_answer"] == "Vì lãi kép."
    assert body["key_points"] == ["Lãi trên gốc", "Lãi trên lãi"]
    assert body["score"] is None and body["evaluation"] is None

    graded = await client.post(
        f"/api/study/attempts/{body['id']}/grade",
        json={"grade": "good", "score": 6.5},
    )
    assert graded.status_code == 200
    final = graded.json()
    assert final["grade"] == "good" and final["correct"] is True
    assert final["score"] == 6.5 and final["needs_self_grade"] is False
    assert final["evaluation"]["source"] == "human"
    assert final["evaluation"]["total_score"] == 6.5

    again = await client.post(
        f"/api/study/attempts/{body['id']}/grade", json={"grade": "again"}
    )
    assert again.status_code == 409
    async with app.state.sessionmaker() as s:
        state = await s.get(ReviewState, (user.id, question.id))
    assert state is not None and state.reps == 1


async def test_grade_other_users_attempt_is_404(client, other_client, make_user, make_topic, make_question):
    owner = await _login(client, make_user, "alice")
    await _login(other_client, make_user, "bob")
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published", format="scenario")
    posted = (
        await client.post(
            "/api/study/attempts",
            json={"question_id": question.id, "confidence": 2, "text": "121 triệu"},
        )
    ).json()

    assert (
        await other_client.post(
            f"/api/study/attempts/{posted['id']}/grade", json={"grade": "good"}
        )
    ).status_code == 404
    assert (
        await client.post("/api/study/attempts/9999/grade", json={"grade": "good"})
    ).status_code == 404


async def test_grade_validates_score_bounds(client, make_user, make_topic, make_question):
    await _login(client, make_user)
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published", format="scenario")
    posted = (
        await client.post(
            "/api/study/attempts",
            json={"question_id": question.id, "confidence": 2, "text": "121 triệu"},
        )
    ).json()
    for score in (-0.1, 10.1):
        resp = await client.post(
            f"/api/study/attempts/{posted['id']}/grade",
            json={"grade": "good", "score": score},
        )
        assert resp.status_code == 422


async def test_wrong_queue_lists_due_lapsed_and_stats_use_attempts(
    client, make_user, make_topic, make_question, app
):
    user = await _login(client, make_user)
    topic = await make_topic("Toán")
    wrong = await make_question(topic.id, status="published")
    clean = await make_question(topic.id, status="published")
    boundary = datetime(2026, 11, 2, 17, 30, tzinfo=UTC)
    async with app.state.sessionmaker() as s:
        s.add(ReviewState(user_id=user.id, question_id=wrong.id, due_at=NOW - timedelta(minutes=1), lapses=2))
        s.add(ReviewState(user_id=user.id, question_id=clean.id, due_at=NOW - timedelta(minutes=1), lapses=0))
        s.add(Attempt(user_id=user.id, question_id=wrong.id, context="study", answer=None, confidence=3, correct=True, grade="good", at=boundary))
        s.add(Attempt(user_id=user.id, question_id=wrong.id, context="study", answer=None, confidence=3, correct=False, grade="again", at=datetime(2026, 11, 2, 2, 0, tzinfo=UTC)))
        await s.commit()

    cards = (await client.get("/api/review/wrong")).json()
    assert [card["question_id"] for card in cards] == [wrong.id]
    assert cards[0]["reason"] == "due"

    async with app.state.sessionmaker() as s:
        result = await stats(s, user=user, now=datetime(2026, 11, 3, 4, 0, tzinfo=UTC), tz=TZ)
    assert result.due_today == 2
    assert result.reviews_today == 1
    assert result.accuracy_7d == 0.5
    assert result.streak_days == 2


async def test_study_endpoints_require_login(client):
    for path in ("/api/study/queue", "/api/review/wrong", "/api/stats"):
        assert (await client.get(path)).status_code == 401
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_study.py -q`
Expected: FAIL (route `/api/study/attempts` chưa có; `user_study_router` chưa gắn).

- [ ] **Step 3: Viết `backend/app/user/study.py`** (thay toàn bộ):

```python
from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.attempts import (
    AttemptAlreadyGraded,
    AttemptNotFound,
    AttemptResult,
    InvalidAttempt,
    confirm_grade,
    record_attempt,
)
from app.auth.deps import get_current_user
from app.clock import utcnow
from app.content import (
    CHOICE_FORMATS,
    OPEN_FORMATS,
    Format,
    Level,
    public_content,
)
from app.db import get_db
from app.models import Attempt, AiEvaluation, Question, User
from app.planner import QueueCard, build_queue, wrong_cards
from app.reviews import stats
from app.srs import Confidence, Grade

router = APIRouter(prefix="/api", tags=["study"])


class QueueCardOut(BaseModel):
    question_id: int
    concept_id: int
    concept_title: str
    topic_id: int
    topic_name: str
    format: Format
    mastery_level: int
    level: str
    content: dict[str, Any]
    is_new: bool
    due_at: datetime | None
    reason: str


class RevealOut(BaseModel):
    question_id: int
    back: str | None = None
    meaning: str | None = None
    ipa: str | None = None
    examples: list[str] | None = None


class AttemptIn(BaseModel):
    question_id: int
    context: Literal["study", "wrong_queue"] = "study"
    confidence: Confidence
    answer: str | None = None
    text: str | None = None
    grade: Grade | None = None


class GradeIn(BaseModel):
    grade: Grade
    score: float | None = Field(default=None, ge=0, le=10)


class CriterionOut(BaseModel):
    name: str
    score: float
    max: float
    rationale: str


class EvaluationOut(BaseModel):
    criteria: list[CriterionOut]
    total_score: float
    suggested_grade: Grade | None
    feedback: str
    source: str


class AttemptOut(BaseModel):
    id: int
    question_id: int
    confidence: int | None
    answer: Any
    correct: bool | None
    grade: Grade | None
    score: float | None
    explanation: str | None = None
    evaluation: EvaluationOut | None = None
    needs_self_grade: bool
    reference_answer: str | None = None
    key_points: list[str] | None = None
    tradeoffs: list[str] | None = None


class StatsOut(BaseModel):
    due_today: int
    new_remaining: int
    reviews_today: int
    accuracy_7d: float
    streak_days: int


def _card_out(card: QueueCard) -> QueueCardOut:
    question = card.question
    return QueueCardOut(
        question_id=question.id,
        concept_id=question.concept_id,
        concept_title=card.concept_title,
        topic_id=question.topic_id,
        topic_name=card.topic_name,
        format=question.format,  # type: ignore[arg-type]
        mastery_level=question.mastery_level,
        level=question.level,
        content=public_content(question.format, question.content),
        is_new=card.is_new,
        due_at=card.due_at,
        reason=card.reason,
    )


def _evaluation_out(row: AiEvaluation) -> EvaluationOut:
    return EvaluationOut(
        criteria=[CriterionOut.model_validate(item) for item in row.criteria],
        total_score=row.total_score,
        suggested_grade=row.suggested_grade,  # type: ignore[arg-type]
        feedback=row.feedback,
        source=row.source,
    )


def _attempt_out(result: AttemptResult) -> AttemptOut:
    attempt = result.attempt
    question = result.question
    content = question.content
    is_open = question.format in OPEN_FORMATS
    is_choice = question.format in CHOICE_FORMATS
    return AttemptOut(
        id=attempt.id,
        question_id=attempt.question_id,
        confidence=attempt.confidence,
        answer=attempt.answer,
        correct=attempt.correct,
        grade=attempt.grade,  # type: ignore[arg-type]
        score=attempt.score,
        explanation=content.get("explanation") if is_choice else None,
        evaluation=_evaluation_out(result.evaluation) if result.evaluation else None,
        needs_self_grade=is_open and attempt.grade is None,
        reference_answer=content.get("reference_answer") if is_open else None,
        key_points=content.get("key_points") if is_open else None,
        tradeoffs=content.get("tradeoffs") if is_open else None,
    )


async def _published_question(db: AsyncSession, question_id: int) -> Question:
    question = await db.get(Question, question_id)
    if question is None or question.status != "published":
        raise HTTPException(status_code=404, detail="Question not found")
    return question


@router.post("/study/questions/{question_id}/reveal", response_model=RevealOut)
async def reveal(
    question_id: int,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> RevealOut:
    question = await _published_question(db, question_id)
    content = question.content
    if question.format == "flashcard":
        return RevealOut(question_id=question.id, back=content["back"])
    if question.format == "vocab":
        return RevealOut(
            question_id=question.id,
            meaning=content["meaning"],
            ipa=content.get("ipa", ""),
            examples=content.get("examples", []),
        )
    raise HTTPException(status_code=404, detail="Question has no card back")



@router.post("/study/attempts", response_model=AttemptOut)
async def create_attempt(
    request: Request,
    body: AttemptIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    question = await _published_question(db, body.question_id)
    if question.format in CHOICE_FORMATS:
        answer = body.answer
    elif question.format in OPEN_FORMATS:
        answer = body.text
    else:
        answer = None
    try:
        result = await record_attempt(
            db,
            user_id=user.id,
            question=question,
            context=body.context,
            confidence=body.confidence,
            answer=answer,
            now=utcnow(),
            grade=body.grade if question.format not in CHOICE_FORMATS and question.format not in OPEN_FORMATS else None,
        )
    except InvalidAttempt as exc:
        await db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    await db.commit()
    return _attempt_out(result)


@router.post("/study/attempts/{attempt_id}/grade", response_model=AttemptOut)
async def grade_attempt(
    attempt_id: int,
    body: GradeIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AttemptOut:
    try:
        result = await confirm_grade(
            db,
            user_id=user.id,
            attempt_id=attempt_id,
            grade=body.grade,
            score=body.score,
            now=utcnow(),
        )
    except AttemptNotFound as exc:
        raise HTTPException(status_code=404, detail="Attempt not found") from exc
    except AttemptAlreadyGraded as exc:
        raise HTTPException(status_code=409, detail="Attempt already graded") from exc
    await db.commit()
    return _attempt_out(result)


@router.get("/study/queue", response_model=list[QueueCardOut])
async def queue(
    request: Request,
    limit: int = Query(default=30, ge=1, le=100),
    topic_id: int | None = None,
    level: Level | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[QueueCardOut]:
    from zoneinfo import ZoneInfo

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
    from zoneinfo import ZoneInfo

    tz = ZoneInfo(request.app.state.settings.app_timezone)
    result = await stats(db, user=user, now=utcnow(), tz=tz)
    return StatsOut(**result.__dict__)
```

- [ ] **Step 4: Gắn router vào `backend/app/main.py`** — thêm import và include (bên cạnh auth/admin users/sources):

```python
from app.user.study import router as user_study_router
...
    app.include_router(user_study_router)
```

- [ ] **Step 5: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_study.py tests/test_attempts.py tests/test_planner.py -q`
Expected: PASS. `client`/`user_client` trong test dùng `create_app` (hiện chỉ auth/users/sources/study) nên gọi được.

- [ ] **Step 6: Commit**

```bash
git add backend/app/user/study.py backend/app/main.py backend/tests/test_study.py
git commit -m "feat(study): concept queue, reveal, attempts and self-grade endpoints"
```

---

### Task 5: Admin questions thay items + dedupe theo `format`

**Files:**
- Create: `backend/app/admin/questions.py`, `backend/tests/test_questions.py`
- Delete: `backend/app/admin/items.py`, `backend/tests/test_items.py`
- Modify: `backend/app/dedupe.py` (viết lại), `backend/app/main.py` (gắn `admin_questions_router`)
- Test: `backend/tests/test_questions.py`, `backend/tests/test_dedupe.py` (viết lại)

**Interfaces:**
- Consumes: `content.Format`, `MasteryLevel`, `Level`, `QuestionStatus`, `parse_content`, `content_key`, `content_hash`, `question_title`; `Concept`, `Question`, `Topic`, `Exam`, `ExamItem`.
- Produces (Task 7, 11 và web dùng):
  - `dedupe.find_matches(db, *, format, topic_id, key, content_hash_value, embedding, exclude_question_id=None, settings) -> list[Match]`; `Match` có `question_id`, `format` thay cho `item_id`, `kind`.
  - `admin.questions.question_out(question: Question, concept_title: str) -> QuestionOut`; `QuestionOut` gồm `{id, topic_id, concept_id, concept_title, format, mastery_level, level, content, status, content_hash, source_id, created_at, updated_at}`.
  - `GET/POST /api/admin/questions`, `GET/PATCH /api/admin/questions/{question_id}`, `POST /api/admin/questions/{question_id}/publish|archive`, `POST /api/admin/questions/check-duplicate`.
  - Body `QuestionIn {topic_id, concept_id?, concept?: {title, summary}, format, mastery_level, level, content, force?}` (đúng một trong `concept_id`/`concept`); `QuestionPatch {level?, mastery_level?, concept_id?, content?, force?}`; `DuplicateIn {topic_id, format, content, exclude_question_id?}`.

- [ ] **Step 1: Viết test dedupe thất bại** — viết lại `backend/tests/test_dedupe.py` (giữ các case cũ, đổi sang `format`/`question_id`):

```python
from app.content import content_hash, parse_content
from app.dedupe import find_matches
from tests.fake_embeddings import FakeEmbeddings


async def _question(app, make_topic, *, front: str, embedding=None, status="published"):
    topic = await make_topic("Tài chính")
    parsed = parse_content("flashcard", {"front": front, "back": "b"})
    async with app.state.sessionmaker() as session:
        from app.models import Concept, Question

        concept = Concept(topic_id=topic.id, title=front[:200], summary="")
        session.add(concept)
        await session.flush()
        question = Question(
            topic_id=topic.id, concept_id=concept.id, format="flashcard",
            mastery_level=1, level="easy", content=parsed.model_dump(),
            status=status, content_hash=content_hash("flashcard", parsed),
            content_key=front, embedding=embedding,
        )
        session.add(question)
        await session.commit()
        return question


async def test_exact_hash_in_same_topic_blocks(app, settings, make_topic):
    question = await _question(app, make_topic, front="lãi kép")
    parsed = parse_content("flashcard", {"front": "lãi kép", "back": "b"})
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session, format="flashcard", topic_id=question.topic_id,
            key="lãi kép", content_hash_value=content_hash("flashcard", parsed),
            embedding=None, settings=settings,
        )
    assert matches[0].question_id == question.id
    assert matches[0].format == "flashcard" and matches[0].source == "exact"
    assert matches[0].blocking is True


async def test_exact_hash_in_other_topic_only_warns(app, settings, make_topic):
    question = await _question(app, make_topic, front="lãi kép")
    other = await make_topic("Đầu tư")
    parsed = parse_content("flashcard", {"front": "lãi kép", "back": "b"})
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session, format="flashcard", topic_id=other.id, key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None, settings=settings,
        )
    assert matches[0].question_id == question.id
    assert matches[0].blocking is False and matches[0].same_topic is False


async def test_semantic_match_uses_embedding_before_trigram(app, settings, make_topic):
    fake = FakeEmbeddings()
    vector = (await fake.embed(["lãi kép"]))[0]
    question = await _question(app, make_topic, front="lãi kép", embedding=vector)
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session, format="flashcard", topic_id=question.topic_id, key="lai kep",
            content_hash_value="different", embedding=vector, settings=settings,
        )
    assert matches[0].source == "embedding" and matches[0].similarity > 0.99


async def test_trigram_fallback_when_embedding_is_none(app, settings, make_topic):
    question = await _question(app, make_topic, front="compound interest")
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session, format="flashcard", topic_id=question.topic_id,
            key="compound interest", content_hash_value="different",
            embedding=None, settings=settings,
        )
    assert matches[0].question_id == question.id
    assert matches[0].source == "trigram" and matches[0].blocking is False


async def test_other_formats_and_excluded_question_are_not_matched(app, settings, make_topic):
    flash = await _question(app, make_topic, front="lãi kép")
    parsed = parse_content("flashcard", {"front": "lãi kép", "back": "b"})
    async with app.state.sessionmaker() as session:
        other_format = await find_matches(
            session, format="vocab", topic_id=flash.topic_id, key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None, settings=settings,
        )
        excluded = await find_matches(
            session, format="flashcard", topic_id=flash.topic_id, key="lãi kép",
            content_hash_value=content_hash("flashcard", parsed),
            embedding=None, exclude_question_id=flash.id, settings=settings,
        )
    assert other_format == [] and excluded == []


async def test_unrelated_content_returns_no_matches(app, settings, make_topic):
    await _question(app, make_topic, front="compound interest")
    async with app.state.sessionmaker() as session:
        matches = await find_matches(
            session, format="flashcard", topic_id=1, key="đạo hàm riêng",
            content_hash_value="different", embedding=None, settings=settings,
        )
    assert matches == []
```

- [ ] **Step 2: Viết test admin questions thất bại** — tạo `backend/tests/test_questions.py`:

```python
from sqlalchemy import select

from app.models import Concept, Question
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def _payload(topic_id: int, format_: str, content: dict, **extra):
    return {
        "topic_id": topic_id,
        "concept": {"title": "Khái niệm", "summary": ""},
        "format": format_,
        "mastery_level": 2,
        "level": "easy",
        "content": content,
        **extra,
    }


async def test_question_content_is_validated_per_format(client, make_user, make_topic):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    bad = [
        ("flashcard", {"front": "", "back": "b"}),
        ("mcq", {"prompt": "2+2", "options": ["4"], "answer": "4"}),
        ("true_false", {"prompt": "p", "options": ["Đúng", "Sai", "Khác"], "answer": "Đúng"}),
        ("short_answer", {"prompt": "p", "reference_answer": "a", "key_points": []}),
        ("scenario", {"situation": "", "prompt": "p", "reference_answer": "a", "key_points": ["k"]}),
    ]
    for format_, content in bad:
        resp = await client.post(
            "/api/admin/questions", json=await _payload(topic.id, format_, content)
        )
        assert resp.status_code == 422, format_

    ok = await client.post(
        "/api/admin/questions",
        json=await _payload(topic.id, "true_false", {
            "prompt": "2 + 2 = 4?", "options": ["Đúng", "Sai"],
            "answer": "Đúng", "explanation": "",
        }),
    )
    assert ok.status_code == 201
    body = ok.json()
    assert body["status"] == "draft" and body["format"] == "true_false"
    assert body["concept_title"] == "Khái niệm" and body["mastery_level"] == 2
    assert body["concept_id"] > 0


async def test_inline_concept_and_existing_concept_are_both_accepted(
    client, make_user, make_topic, make_concept
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    concept = await make_concept(topic.id, title="Có sẵn")
    created = await client.post(
        "/api/admin/questions",
        json={
            "topic_id": topic.id, "concept_id": concept.id, "format": "short_answer",
            "mastery_level": 3, "level": "medium",
            "content": {
                "prompt": "Vì sao?", "reference_answer": "Vì lãi kép.",
                "key_points": ["Lãi trên gốc"], "explanation": "",
            },
        },
    )
    assert created.status_code == 201
    assert created.json()["concept_id"] == concept.id and created.json()["concept_title"] == "Có sẵn"

    # Either both or none of concept_id / concept is invalid.
    assert (
        await client.post(
            "/api/admin/questions",
            json={**await _payload(topic.id, "flashcard", {"front": "a", "back": "b"}),
                  "concept_id": concept.id},
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/admin/questions",
            json={k: v for k, v in (await _payload(topic.id, "flashcard", {"front": "a", "back": "b"})).items() if k != "concept"},
        )
    ).status_code == 422


async def test_duplicate_content_is_rejected_and_cross_topic_needs_force(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Anh")
    other = await make_topic("Khác")
    payload = await _payload(topic.id, "flashcard", {"front": "Hello   World", "back": "nghĩa"})
    first = await client.post("/api/admin/questions", json=payload)
    assert first.status_code == 201
    assert (
        await client.post(
            "/api/admin/questions",
            json=await _payload(topic.id, "flashcard", {"front": "hello world", "back": "b"}),
        )
    ).status_code == 409
    warned = await client.post(
        "/api/admin/questions",
        json=await _payload(other.id, "flashcard", {"front": "hello world", "back": "b"}),
    )
    assert warned.status_code == 422
    match = warned.json()["detail"]["matches"][0]
    assert match["question_id"] == first.json()["id"] and match["format"] == "flashcard"
    forced = await client.post(
        "/api/admin/questions",
        json=await _payload(other.id, "flashcard", {"front": "hello world", "back": "b"}, force=True),
    )
    assert forced.status_code == 201
    # Same content in the same format but a different format kind is not a duplicate.
    mcq = await client.post(
        "/api/admin/questions",
        json=await _payload(topic.id, "mcq", {"prompt": "khác?", "options": ["a", "b"], "answer": "a"}),
    )
    assert mcq.status_code == 201
    archived = await client.post(f"/api/admin/questions/{first.json()['id']}/archive")
    assert archived.status_code == 200
    assert (
        await client.post(
            "/api/admin/questions",
            json=await _payload(topic.id, "flashcard", {"front": "HELLO WORLD", "back": "b"}),
        )
    ).status_code == 409


async def test_check_duplicate_and_filters(client, make_user, make_topic, app):
    await _admin(client, make_user)
    topic = await make_topic("Anh")
    first = await client.post(
        "/api/admin/questions",
        json=await _payload(topic.id, "flashcard", {"front": "lãi kép", "back": "a"}),
    )
    question_id = first.json()["id"]
    check = await client.post(
        "/api/admin/questions/check-duplicate",
        json={
            "topic_id": topic.id, "format": "flashcard",
            "content": {"front": "LÃI KÉP", "back": "b"},
        },
    )
    assert check.status_code == 200
    assert check.json()["blocking"] is True
    assert check.json()["matches"][0]["question_id"] == question_id

    assert (await client.post(f"/api/admin/questions/{question_id}/publish")).status_code == 200
    listed = (await client.get(
        "/api/admin/questions",
        params={"topic_id": topic.id, "format": "flashcard", "mastery_level": 2, "status": "published"},
    )).json()
    assert [q["id"] for q in listed] == [question_id]
    assert (
        await client.get("/api/admin/questions", params={"format": "mcq"})
    ).json() == []
    assert (await client.patch(f"/api/admin/questions/{question_id}", json={"mastery_level": 3})).json()["mastery_level"] == 3
    assert (await client.get("/api/admin/questions/9999")).status_code == 404
    assert (await client.patch("/api/admin/questions/9999", json={"level": "hard"})).status_code == 404


async def test_choice_answer_is_locked_by_a_published_exam_but_reference_is_editable(
    client, make_user, make_topic, make_question, make_exam, app
):
    admin = await make_user("root", "admin-password", role="admin")
    await login(client, "root", "admin-password")
    topic = await make_topic("Toán")
    mcq = await make_question(topic.id, format="mcq", status="published")
    open_q = await make_question(topic.id, format="short_answer", status="published")
    exam = await make_exam(title="Đề", user_id=admin.id, questions=[mcq.id])
    async with app.state.sessionmaker() as s:
        from app.models import Exam

        row = await s.get(Exam, exam.id)
        row.status = "published"
        await s.commit()

    locked = await client.patch(
        f"/api/admin/questions/{mcq.id}",
        json={"content": {"prompt": "2 + 2?", "options": ["3", "4"], "answer": "3", "explanation": "Bốn"}},
    )
    assert locked.status_code == 409
    editable = await client.patch(
        f"/api/admin/questions/{mcq.id}",
        json={"content": {"prompt": "2 + 2?", "options": ["3", "4"], "answer": "4", "explanation": "mới"}},
    )
    assert editable.status_code == 200 and editable.json()["content"]["explanation"] == "mới"

    # Open-format reference answers are never locked by an exam.
    changed = await client.patch(
        f"/api/admin/questions/{open_q.id}",
        json={"content": {
            "prompt": open_q.content["prompt"], "reference_answer": "đáp án mới",
            "key_points": ["điểm mới"], "explanation": "",
        }},
    )
    assert changed.status_code == 200 and changed.json()["content"]["reference_answer"] == "đáp án mới"

    # Archiving the exam releases the choice answer.
    async with app.state.sessionmaker() as s:
        from app.models import Exam

        row = await s.get(Exam, exam.id)
        row.status = "archived"
        await s.commit()
    released = await client.patch(
        f"/api/admin/questions/{mcq.id}",
        json={"content": {"prompt": "2 + 2?", "options": ["3", "4"], "answer": "3", "explanation": "mới"}},
    )
    assert released.status_code == 200


async def test_admin_questions_are_admin_only(client, make_user):
    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/questions")).status_code == 403
    assert (await client.post("/api/admin/questions", json={})).status_code == 403
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_questions.py tests/test_dedupe.py -q`
Expected: FAIL, `404` cho `/api/admin/questions` và `TypeError` cho `find_matches(kind=...)`.

- [ ] **Step 4: Viết `backend/app/dedupe.py`** (thay toàn bộ):

```python
"""So khớp trùng: hash chính xác, cosine embedding, fallback trigram."""

from dataclasses import asdict, dataclass
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings
from app.content import question_title
from app.models import Question, Topic

Source = Literal["exact", "embedding", "trigram"]


@dataclass(frozen=True)
class Match:
    question_id: int
    topic_id: int
    topic_name: str
    level: str
    format: str
    title: str
    status: str
    similarity: float
    source: Source
    same_topic: bool
    blocking: bool

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)


def _exact_match(row: Any, *, topic_id: int) -> Match:
    same_topic = row.topic_id == topic_id
    return Match(
        question_id=row.id,
        topic_id=row.topic_id,
        topic_name=row.topic_name,
        level=row.level,
        format=row.format,
        title=question_title(row.format, row.content),
        status=row.status,
        similarity=1.0,
        source="exact",
        same_topic=same_topic,
        blocking=same_topic,
    )


def _row_to_match(
    row: Any, *, topic_id: int, settings: Settings, source: Source
) -> Match:
    similarity = float(row.similarity)
    same_topic = row.topic_id == topic_id
    blocking = source == "exact" and same_topic
    if source == "embedding" and same_topic and similarity >= settings.dup_block:
        blocking = True
    return Match(
        question_id=row.id,
        topic_id=row.topic_id,
        topic_name=row.topic_name,
        level=row.level,
        format=row.format,
        title=question_title(row.format, row.content),
        status=row.status,
        similarity=round(similarity, 4),
        source=source,
        same_topic=same_topic,
        blocking=blocking,
    )


async def find_matches(
    db: AsyncSession,
    *,
    format: str,
    topic_id: int,
    key: str,
    content_hash_value: str,
    embedding: list[float] | None,
    exclude_question_id: int | None = None,
    settings: Settings,
) -> list[Match]:
    """Top 3 câu gần nhất cùng `format`; exact hash luôn được xét trước."""
    columns = (
        Question.id,
        Question.topic_id,
        Topic.name.label("topic_name"),
        Question.level,
        Question.format,
        Question.content,
        Question.status,
    )
    base = (
        select(*columns)
        .join(Topic, Topic.id == Question.topic_id)
        .where(Question.format == format)
    )
    if exclude_question_id is not None:
        base = base.where(Question.id != exclude_question_id)

    matches: dict[int, Match] = {}

    exact = await db.execute(
        base.where(Question.content_hash == content_hash_value).limit(3)
    )
    for row in exact:
        matches[row.id] = _exact_match(row, topic_id=topic_id)

    if embedding is not None:
        similarity = (
            1 - Question.embedding.cosine_distance(embedding)
        ).label("similarity")
        rows = await db.execute(
            base.add_columns(similarity)
            .where(Question.embedding.is_not(None))
            .order_by(Question.embedding.cosine_distance(embedding))
            .limit(3)
        )
        for row in rows:
            if row.similarity < settings.dup_warn:
                continue
            matches.setdefault(
                row.id,
                _row_to_match(
                    row, topic_id=topic_id, settings=settings, source="embedding"
                ),
            )
    elif not matches:
        rows = await db.execute(
            base.add_columns(
                func.similarity(Question.content_key, key).label("similarity")
            )
            .where(Question.content_key.op("%")(key))
            .where(func.similarity(Question.content_key, key) >= settings.dup_trgm)
            .order_by(func.similarity(Question.content_key, key).desc())
            .limit(3)
        )
        for row in rows:
            matches[row.id] = _row_to_match(
                row, topic_id=topic_id, settings=settings, source="trigram"
            )

    return sorted(
        matches.values(),
        key=lambda match: (match.blocking, match.similarity),
        reverse=True,
    )
```

- [ ] **Step 5: Viết `backend/app/admin/questions.py`** (thay `admin/items.py`; xoá `admin/items.py`):

```python
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.config import Settings
from app.content import (
    CHOICE_FORMATS,
    Content,
    Format,
    Level,
    MasteryLevel,
    QuestionStatus,
    content_hash,
    content_key,
    parse_content,
)
from app.db import get_db
from app.dedupe import find_matches
from app.embeddings import EmbeddingError
from app.models import Concept, Exam, ExamItem, Question, Topic

router = APIRouter(
    prefix="/api/admin/questions",
    tags=["admin"],
    dependencies=[Depends(require_admin)],
)


class ConceptDraft(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(default="", max_length=2000)


class QuestionIn(BaseModel):
    topic_id: int
    concept_id: int | None = None
    concept: ConceptDraft | None = None
    format: Format
    mastery_level: MasteryLevel
    level: Level
    content: dict[str, Any]
    force: bool = False

    @model_validator(mode="after")
    def _one_concept(self) -> "QuestionIn":
        if (self.concept_id is None) == (self.concept is None):
            raise ValueError("Provide exactly one of concept_id or concept")
        return self


class QuestionPatch(BaseModel):
    level: Level | None = None
    mastery_level: MasteryLevel | None = None
    concept_id: int | None = None
    content: dict[str, Any] | None = None
    force: bool = False


class DuplicateIn(BaseModel):
    topic_id: int
    format: Format
    content: dict[str, Any]
    exclude_question_id: int | None = None


class DuplicateOut(BaseModel):
    matches: list[dict[str, Any]]
    blocking: bool


class QuestionOut(BaseModel):
    id: int
    topic_id: int
    concept_id: int
    concept_title: str
    format: str
    mastery_level: int
    level: str
    content: dict[str, Any]
    status: str
    content_hash: str
    source_id: int | None
    created_at: datetime
    updated_at: datetime


def question_out(question: Question, concept_title: str) -> QuestionOut:
    return QuestionOut(
        id=question.id,
        topic_id=question.topic_id,
        concept_id=question.concept_id,
        concept_title=concept_title,
        format=question.format,
        mastery_level=question.mastery_level,
        level=question.level,
        content=question.content,
        status=question.status,
        content_hash=question.content_hash,
        source_id=question.source_id,
        created_at=question.created_at,
        updated_at=question.updated_at,
    )


def _validated(format: str, raw: dict[str, Any]) -> Content:
    try:
        return parse_content(format, raw)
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


async def _question_or_404(db: AsyncSession, question_id: int) -> Question:
    question = await db.get(Question, question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    return question


async def _concept_or_404(
    db: AsyncSession, concept_id: int, topic_id: int
) -> Concept:
    concept = await db.get(Concept, concept_id)
    if concept is None:
        raise HTTPException(status_code=404, detail="Concept not found")
    if concept.topic_id != topic_id:
        raise HTTPException(
            status_code=422, detail="Concept belongs to another topic"
        )
    return concept


async def _answer_is_locked(db: AsyncSession, question: Question) -> bool:
    if question.format not in CHOICE_FORMATS:
        return False
    stmt = (
        select(func.count())
        .select_from(ExamItem)
        .join(Exam, Exam.id == ExamItem.exam_id)
        .where(
            ExamItem.question_id == question.id, Exam.status == "published"
        )
    )
    return (await db.execute(stmt)).scalar_one() > 0


async def _embedding_or_none(request: Request, key: str) -> list[float] | None:
    embedder = getattr(request.app.state, "embedder", None)
    if embedder is None:
        return None
    try:
        return (await embedder.embed([key]))[0]
    except EmbeddingError:
        return None


async def _duplicate_state(
    request: Request,
    db: AsyncSession,
    *,
    topic_id: int,
    format: str,
    key: str,
    digest: str,
    exclude_question_id: int | None = None,
) -> tuple[list[float] | None, list[Any]]:
    settings: Settings = request.app.state.settings
    embedding = await _embedding_or_none(request, key)
    matches = await find_matches(
        db,
        format=format,
        topic_id=topic_id,
        key=key,
        content_hash_value=digest,
        embedding=embedding,
        exclude_question_id=exclude_question_id,
        settings=settings,
    )
    return embedding, matches


@router.get("", response_model=list[QuestionOut])
async def list_questions(
    status: QuestionStatus | None = None,
    topic_id: int | None = None,
    concept_id: int | None = None,
    format: Format | None = None,
    mastery_level: MasteryLevel | None = None,
    level: Level | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[QuestionOut]:
    stmt = (
        select(Question, Concept.title)
        .join(Concept, Concept.id == Question.concept_id)
        .order_by(Question.id.desc())
        .limit(limit)
        .offset(offset)
    )
    if status is not None:
        stmt = stmt.where(Question.status == status)
    if topic_id is not None:
        stmt = stmt.where(Question.topic_id == topic_id)
    if concept_id is not None:
        stmt = stmt.where(Question.concept_id == concept_id)
    if format is not None:
        stmt = stmt.where(Question.format == format)
    if mastery_level is not None:
        stmt = stmt.where(Question.mastery_level == mastery_level)
    if level is not None:
        stmt = stmt.where(Question.level == level)
    return [
        question_out(question, concept_title)
        for question, concept_title in (await db.execute(stmt)).all()
    ]


@router.post("/check-duplicate", response_model=DuplicateOut)
async def check_duplicate(
    body: DuplicateIn, request: Request, db: AsyncSession = Depends(get_db)
) -> DuplicateOut:
    parsed = _validated(body.format, body.content)
    key = content_key(body.format, parsed)
    digest = content_hash(body.format, parsed)
    _, matches = await _duplicate_state(
        request, db, topic_id=body.topic_id, format=body.format, key=key,
        digest=digest, exclude_question_id=body.exclude_question_id,
    )
    return DuplicateOut(
        matches=[match.as_dict() for match in matches],
        blocking=any(match.blocking for match in matches),
    )


@router.get("/{question_id}", response_model=QuestionOut)
async def get_question(
    question_id: int, db: AsyncSession = Depends(get_db)
) -> QuestionOut:
    question = await _question_or_404(db, question_id)
    concept = await db.get(Concept, question.concept_id)
    assert concept is not None
    return question_out(question, concept.title)


@router.post("", response_model=QuestionOut, status_code=201)
async def add_question(
    body: QuestionIn, request: Request, db: AsyncSession = Depends(get_db)
) -> QuestionOut:
    if await db.get(Topic, body.topic_id) is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    if body.concept_id is not None:
        concept = await _concept_or_404(db, body.concept_id, body.topic_id)
    else:
        concept = None
    parsed = _validated(body.format, body.content)
    key = content_key(body.format, parsed)
    digest = content_hash(body.format, parsed)
    embedding, matches = await _duplicate_state(
        request, db, topic_id=body.topic_id, format=body.format, key=key,
        digest=digest,
    )
    if any(match.blocking for match in matches):
        raise HTTPException(status_code=409, detail="This content already exists in the topic")
    warnings = [match for match in matches if not match.blocking]
    if warnings and not body.force:
        raise HTTPException(
            status_code=422,
            detail={"message": "Similar questions found", "matches": [m.as_dict() for m in warnings]},
        )
    if concept is None:
        assert body.concept is not None
        concept = Concept(
            topic_id=body.topic_id,
            title=body.concept.title.strip(),
            summary=body.concept.summary,
        )
        db.add(concept)
        await db.flush()
    question = Question(
        topic_id=body.topic_id,
        concept_id=concept.id,
        format=body.format,
        mastery_level=body.mastery_level,
        level=body.level,
        content=parsed.model_dump(),
        content_hash=digest,
        content_key=key,
        embedding=embedding,
    )
    db.add(question)
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="This content already exists in the topic") from exc
    await db.commit()
    await db.refresh(question)
    return question_out(question, concept.title)


@router.patch("/{question_id}", response_model=QuestionOut)
async def patch_question(
    question_id: int,
    body: QuestionPatch,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> QuestionOut:
    question = await _question_or_404(db, question_id)
    concept = await db.get(Concept, question.concept_id)
    assert concept is not None
    if body.level is not None:
        question.level = body.level
    if body.mastery_level is not None:
        question.mastery_level = body.mastery_level
    if body.concept_id is not None:
        concept = await _concept_or_404(db, body.concept_id, question.topic_id)
        question.concept_id = concept.id
    if body.content is not None:
        parsed = _validated(question.format, body.content)
        new_content = parsed.model_dump()
        if question.format in CHOICE_FORMATS:
            old_answer = question.content.get("answer")
            if new_content.get("answer") != old_answer and await _answer_is_locked(db, question):
                raise HTTPException(
                    status_code=409, detail="The answer is locked by a published exam"
                )
        key = content_key(question.format, parsed)
        digest = content_hash(question.format, parsed)
        embedding, matches = await _duplicate_state(
            request, db, topic_id=question.topic_id, format=question.format,
            key=key, digest=digest, exclude_question_id=question.id,
        )
        if any(match.blocking for match in matches):
            raise HTTPException(status_code=409, detail="This content already exists in the topic")
        warnings = [match for match in matches if not match.blocking]
        if warnings and not body.force:
            raise HTTPException(
                status_code=422,
                detail={"message": "Similar questions found", "matches": [m.as_dict() for m in warnings]},
            )
        question.content = new_content
        question.content_hash = digest
        question.content_key = key
        question.embedding = embedding
    try:
        await db.flush()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="This content already exists in the topic") from exc
    await db.commit()
    await db.refresh(question)
    return question_out(question, concept.title)


@router.post("/{question_id}/publish", response_model=QuestionOut)
async def publish_question(
    question_id: int, db: AsyncSession = Depends(get_db)
) -> QuestionOut:
    question = await _question_or_404(db, question_id)
    question.status = "published"
    await db.commit()
    await db.refresh(question)
    concept = await db.get(Concept, question.concept_id)
    assert concept is not None
    return question_out(question, concept.title)


@router.post("/{question_id}/archive", response_model=QuestionOut)
async def archive_question(
    question_id: int, db: AsyncSession = Depends(get_db)
) -> QuestionOut:
    question = await _question_or_404(db, question_id)
    question.status = "archived"
    await db.commit()
    await db.refresh(question)
    concept = await db.get(Concept, question.concept_id)
    assert concept is not None
    return question_out(question, concept.title)
```

- [ ] **Step 6: Gắn router** — `backend/app/main.py`: `from app.admin.questions import router as admin_questions_router` và `app.include_router(admin_questions_router)`.

- [ ] **Step 7: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_questions.py tests/test_dedupe.py -q`
Expected: PASS.

- [ ] **Step 8: Sinh lại OpenAPI**

Run: `make openapi && pnpm --dir web run gen:api`
Expected: `openapi.json`/`schema.d.ts` có `/api/admin/questions...`; `check:contract` sẽ đỏ tạm thời tới Task 12 (chưa cập nhật REQUIRED và web).

- [ ] **Step 9: Commit**

```bash
git add backend/app/admin/questions.py backend/app/dedupe.py backend/app/main.py \
  backend/tests/test_questions.py backend/tests/test_dedupe.py \
  docs/architecture/openapi.json web/src/api/schema.d.ts
git rm backend/app/admin/items.py backend/tests/test_items.py
git commit -m "feat(admin): questions endpoints for six formats with format-aware dedupe"
```

---

### Task 6: Admin concepts (CRUD + gộp) và chặn xoá topic còn concept

**Files:**
- Create: `backend/app/admin/concepts.py`, `backend/tests/test_admin_concepts.py`
- Modify: `backend/app/admin/topics.py` (`Item` → `Question`, thêm check `Concept`), `backend/app/main.py` (gắn `admin_concepts_router`, `admin_topics_router`)
- Test: `backend/tests/test_admin_concepts.py` (mới), `backend/tests/test_admin_topics.py` (viết lại)

**Interfaces:**
- Consumes: `Concept`, `Question`, `Topic`.
- Produces (Task 13 web, Task 11 commit dùng):
  - `GET /api/admin/concepts?topic_id=&q=&limit=&offset=` → `list[ConceptOut {id, topic_id, topic_name, title, summary, question_count, created_at, updated_at}]`
  - `POST /api/admin/concepts` body `{topic_id, title, summary=""}` → 201 `ConceptOut`; `GET/PATCH/DELETE /api/admin/concepts/{concept_id}` (DELETE 204 nếu không còn câu, 409 nếu còn).
  - `POST /api/admin/concepts/merge` body `{target_id, source_ids[]}` → `MergeOut {id, moved, removed}`; khác topic / `target_id ∈ source_ids` → 422 và không đổi gì.
  - `DELETE /api/admin/topics/{topic_id}` → 409 "Topic still has concepts" khi còn concept.

- [ ] **Step 1: Viết test concepts thất bại** — tạo `backend/tests/test_admin_concepts.py`:

```python
from sqlalchemy import func, select

from app.models import Concept, Question, ReviewState
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def test_concept_crud_lists_counts_and_filters(admin_client, make_topic, make_concept, make_question):
    topic = await make_topic("Toán")
    other = await make_topic("Anh")
    concept = await make_concept(topic.id, title="Lãi kép", summary="Gốc + lãi")
    await make_question(topic.id, concept_id=concept.id, status="published", format="flashcard")
    await make_question(topic.id, concept_id=concept.id, status="draft", format="short_answer")
    await make_concept(other.id, title="Thì hiện tại")

    listed = (await admin_client.get("/api/admin/concepts", params={"topic_id": topic.id})).json()
    assert [c["title"] for c in listed] == ["Lãi kép"]
    row = listed[0]
    assert row["topic_name"] == "Toán" and row["question_count"] == 2
    assert row["summary"] == "Gốc + lãi"
    found = (await admin_client.get("/api/admin/concepts", params={"q": "lãi"})).json()
    assert [c["id"] for c in found] == [concept.id]

    created = await admin_client.post(
        "/api/admin/concepts", json={"topic_id": topic.id, "title": "  Đạo hàm ", "summary": "s"}
    )
    assert created.status_code == 201
    new_id = created.json()["id"]
    patched = await admin_client.patch(
        f"/api/admin/concepts/{new_id}", json={"title": "Đạo hàm riêng", "summary": "mới"}
    )
    assert patched.status_code == 200
    assert patched.json()["title"] == "Đạo hàm riêng" and patched.json()["question_count"] == 0

    assert (await admin_client.post("/api/admin/concepts", json={"topic_id": 9999, "title": "x"})).status_code == 404
    assert (await admin_client.get("/api/admin/concepts/9999")).status_code == 404
    assert (await admin_client.patch("/api/admin/concepts/9999", json={"title": "x"})).status_code == 404
    assert (await admin_client.delete("/api/admin/concepts/9999")).status_code == 404

    deleted = await admin_client.delete(f"/api/admin/concepts/{new_id}")
    assert deleted.status_code == 204
    assert (await admin_client.get(f"/api/admin/concepts/{new_id}")).status_code == 404


async def test_deleting_a_concept_with_questions_is_409(
    admin_client, make_topic, make_concept, make_question
):
    topic = await make_topic("Toán")
    concept = await make_concept(topic.id, title="Còn câu")
    await make_question(topic.id, concept_id=concept.id)

    resp = await admin_client.delete(f"/api/admin/concepts/{concept.id}")

    assert resp.status_code == 409
    assert (await admin_client.get(f"/api/admin/concepts/{concept.id}")).status_code == 200


async def test_duplicate_titles_are_allowed_so_ui_can_warn(
    admin_client, make_topic
):
    topic = await make_topic("Toán")
    first = await admin_client.post("/api/admin/concepts", json={"topic_id": topic.id, "title": "Lãi"})
    second = await admin_client.post("/api/admin/concepts", json={"topic_id": topic.id, "title": "lãi"})
    assert first.status_code == second.status_code == 201


async def test_merge_moves_questions_and_keeps_history(
    admin_client, make_topic, make_user, make_concept, make_question, app
):
    topic = await make_topic("Toán")
    target = await make_concept(topic.id, title="Đích")
    source = await make_concept(topic.id, title="Nguồn")
    moved = await make_question(topic.id, concept_id=source.id, status="published")
    kept = await make_question(topic.id, concept_id=target.id, status="published")
    user = await make_user("alice")
    async with app.state.sessionmaker() as s:
        s.add(ReviewState(user_id=user.id, question_id=moved.id, due_at=moved.created_at, reps=2, lapses=1))
        await s.commit()

    resp = await admin_client.post(
        "/api/admin/concepts/merge", json={"target_id": target.id, "source_ids": [source.id]}
    )

    assert resp.status_code == 200
    assert resp.json() == {"id": target.id, "moved": 1, "removed": 1}
    async with app.state.sessionmaker() as s:
        assert (await s.get(Question, moved.id)).concept_id == target.id
        assert (await s.get(Question, kept.id)).concept_id == target.id
        assert await s.get(Concept, source.id) is None
        state = await s.get(ReviewState, (user.id, moved.id))
    assert state is not None and state.reps == 2 and state.lapses == 1
    listed = (await admin_client.get("/api/admin/concepts", params={"topic_id": topic.id})).json()
    assert [(c["id"], c["question_count"]) for c in listed] == [(target.id, 2)]


async def test_merge_rejects_concepts_from_another_topic_and_changes_nothing(
    admin_client, make_topic, make_concept, make_question
):
    math = await make_topic("Toán")
    english = await make_topic("Anh")
    target = await make_concept(math.id, title="Đích")
    same = await make_concept(math.id, title="Cùng chủ đề")
    foreign = await make_concept(english.id, title="Khác chủ đề")
    q_same = await make_question(math.id, concept_id=same.id)
    q_foreign = await make_question(english.id, concept_id=foreign.id)

    cross = await admin_client.post(
        "/api/admin/concepts/merge",
        json={"target_id": target.id, "source_ids": [same.id, foreign.id]},
    )
    assert cross.status_code == 422
    self_target = await admin_client.post(
        "/api/admin/concepts/merge", json={"target_id": target.id, "source_ids": [target.id]}
    )
    assert self_target.status_code == 422
    missing = await admin_client.post(
        "/api/admin/concepts/merge", json={"target_id": target.id, "source_ids": [9999]}
    )
    assert missing.status_code == 404

    assert (await admin_client.get(f"/api/admin/concepts/{same.id}")).json()["question_count"] == 1
    assert (await admin_client.get(f"/api/admin/concepts/{foreign.id}")).json()["question_count"] == 1
    listed = (await admin_client.get("/api/admin/concepts", params={"topic_id": math.id})).json()
    assert {c["id"] for c in listed} == {target.id, same.id}
    assert listed[0]["question_count"] + listed[1]["question_count"] == 1


async def test_concepts_are_admin_only(client, make_user):
    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/concepts")).status_code == 403
    assert (await client.post("/api/admin/concepts", json={"topic_id": 1, "title": "x"})).status_code == 403
```

- [ ] **Step 2: Viết lại `backend/tests/test_admin_topics.py`** (dùng `make_question`; thêm case topic còn concept):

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
    assert (await client.post("/api/admin/topics", json={"name": "Toán"})).status_code == 403


async def test_slugs_are_ascii_and_unique(client, make_user):
    await _admin(client, make_user)
    first = await client.post("/api/admin/topics", json={"name": "Lập trình"})
    second = await client.post("/api/admin/topics", json={"name": "  lập   TRÌNH "})
    assert first.status_code == second.status_code == 201
    assert first.json()["slug"] == "lap-trinh" and second.json()["slug"] == "lap-trinh-2"


async def test_rename_keeps_the_stable_slug(client, make_user):
    await _admin(client, make_user)
    topic_id = (await client.post("/api/admin/topics", json={"name": "Toán"})).json()["id"]
    renamed = await client.patch(f"/api/admin/topics/{topic_id}", json={"name": "Toán học"})
    assert renamed.json()["name"] == "Toán học" and renamed.json()["slug"] == "toan"
    assert (await client.patch("/api/admin/topics/9999", json={"name": "X"})).status_code == 404


async def test_blank_or_oversized_names_are_422(client, make_user):
    await _admin(client, make_user)
    for payload in ({"name": ""}, {"name": "   "}, {"name": "x" * 121}):
        assert (await client.post("/api/admin/topics", json=payload)).status_code == 422


async def test_topic_counts_by_status(admin_client, make_topic, make_question):
    topic = await make_topic("Toán")
    other = await make_topic("Văn")
    await make_question(topic.id, status="draft")
    await make_question(topic.id, status="published")
    await make_question(topic.id, status="published")
    await make_question(other.id, status="archived")
    listed = (await admin_client.get("/api/admin/topics")).json()
    by_id = {entry["id"]: entry for entry in listed}
    assert by_id[topic.id]["counts"] == {"draft": 1, "published": 2, "archived": 0}
    assert by_id[other.id]["counts"] == {"draft": 0, "published": 0, "archived": 1}


async def test_deleting_a_topic_requires_no_concepts(client, make_user):
    await _admin(client, make_user)
    empty = (await client.post("/api/admin/topics", json={"name": "Rỗng"})).json()["id"]
    used = (await client.post("/api/admin/topics", json={"name": "Có concept"})).json()["id"]
    # Creating a question auto-creates a concept, so the topic now has both.
    await client.post(
        "/api/admin/questions",
        json={
            "topic_id": used, "concept": {"title": "K", "summary": ""},
            "format": "flashcard", "mastery_level": 1, "level": "easy",
            "content": {"front": "a", "back": "b"},
        },
    )
    assert (await client.delete(f"/api/admin/topics/{used}")).status_code == 409
    assert (await client.delete(f"/api/admin/topics/{empty}")).status_code == 204
    assert (await client.delete("/api/admin/topics/9999")).status_code == 404
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_admin_concepts.py tests/test_admin_topics.py -q`
Expected: FAIL, `/api/admin/concepts` 404.

- [ ] **Step 4: Viết `backend/app/admin/concepts.py`**:

```python
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.db import get_db
from app.models import Concept, Question, Topic
from app.text import normalize_ws

router = APIRouter(
    prefix="/api/admin/concepts",
    tags=["admin"],
    dependencies=[Depends(require_admin)],
)


class ConceptIn(BaseModel):
    topic_id: int
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(default="", max_length=2000)


class ConceptPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    summary: str | None = Field(default=None, max_length=2000)


class ConceptOut(BaseModel):
    id: int
    topic_id: int
    topic_name: str
    title: str
    summary: str
    question_count: int
    created_at: datetime
    updated_at: datetime


class MergeIn(BaseModel):
    target_id: int
    source_ids: list[int] = Field(min_length=1)


class MergeOut(BaseModel):
    id: int
    moved: int
    removed: int


def _out(concept: Concept, topic_name: str, question_count: int) -> ConceptOut:
    return ConceptOut(
        id=concept.id,
        topic_id=concept.topic_id,
        topic_name=topic_name,
        title=concept.title,
        summary=concept.summary,
        question_count=question_count,
        created_at=concept.created_at,
        updated_at=concept.updated_at,
    )


async def _count_questions(db: AsyncSession, concept_ids: list[int]) -> dict[int, int]:
    if not concept_ids:
        return {}
    rows = await db.execute(
        select(Question.concept_id, func.count())
        .where(Question.concept_id.in_(concept_ids))
        .group_by(Question.concept_id)
    )
    return {concept_id: total for concept_id, total in rows.all()}


async def _get(db: AsyncSession, concept_id: int) -> Concept:
    concept = await db.get(Concept, concept_id)
    if concept is None:
        raise HTTPException(status_code=404, detail="Concept not found")
    return concept


async def _out_one(db: AsyncSession, concept: Concept) -> ConceptOut:
    topic = await db.get(Topic, concept.topic_id)
    assert topic is not None
    counts = await _count_questions(db, [concept.id])
    return _out(concept, topic.name, counts.get(concept.id, 0))


@router.get("", response_model=list[ConceptOut])
async def list_concepts(
    topic_id: int | None = None,
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: AsyncSession = Depends(get_db),
) -> list[ConceptOut]:
    stmt = (
        select(Concept, Topic.name)
        .join(Topic, Topic.id == Concept.topic_id)
        .order_by(Concept.topic_id, Concept.id)
        .limit(limit)
        .offset(offset)
    )
    if topic_id is not None:
        stmt = stmt.where(Concept.topic_id == topic_id)
    if q and q.strip():
        stmt = stmt.where(Concept.title.ilike(f"%{q.strip()}%"))
    rows = (await db.execute(stmt)).all()
    counts = await _count_questions(db, [concept.id for concept, _ in rows])
    return [
        _out(concept, topic_name, counts.get(concept.id, 0))
        for concept, topic_name in rows
    ]


@router.post("/merge", response_model=MergeOut)
async def merge_concepts(
    body: MergeIn, db: AsyncSession = Depends(get_db)
) -> MergeOut:
    target = await _get(db, body.target_id)
    source_ids = {source_id for source_id in body.source_ids}
    if target.id in source_ids:
        raise HTTPException(
            status_code=422, detail="target_id cannot also be a source"
        )
    if len(source_ids) != len(set(body.source_ids)):
        raise HTTPException(status_code=422, detail="Duplicate source_ids")
    sources = list(
        (
            await db.execute(
                select(Concept).where(Concept.id.in_(source_ids)).with_for_update()
            )
        ).scalars()
    )
    if len(sources) != len(source_ids):
        raise HTTPException(status_code=404, detail="Concept not found")
    if any(source.topic_id != target.topic_id for source in sources):
        raise HTTPException(
            status_code=422, detail="Concepts must be in the same topic"
        )
    moved = (
        await db.execute(
            update(Question)
            .where(Question.concept_id.in_(source_ids))
            .values(concept_id=target.id)
        )
    ).rowcount or 0
    for source in sources:
        await db.delete(source)
    await db.commit()
    return MergeOut(id=target.id, moved=moved, removed=len(sources))


@router.get("/{concept_id}", response_model=ConceptOut)
async def get_concept(
    concept_id: int, db: AsyncSession = Depends(get_db)
) -> ConceptOut:
    return await _out_one(db, await _get(db, concept_id))


@router.post("", response_model=ConceptOut, status_code=201)
async def add_concept(body: ConceptIn, db: AsyncSession = Depends(get_db)) -> ConceptOut:
    topic = await db.get(Topic, body.topic_id)
    if topic is None:
        raise HTTPException(status_code=404, detail="Topic not found")
    concept = Concept(
        topic_id=body.topic_id,
        title=normalize_ws(body.title),
        summary=normalize_ws(body.summary) if body.summary else "",
    )
    if not concept.title:
        raise HTTPException(status_code=422, detail="Title must not be blank")
    db.add(concept)
    await db.commit()
    await db.refresh(concept)
    return _out(concept, topic.name, 0)


@router.patch("/{concept_id}", response_model=ConceptOut)
async def patch_concept(
    concept_id: int, body: ConceptPatch, db: AsyncSession = Depends(get_db)
) -> ConceptOut:
    concept = await _get(db, concept_id)
    if body.title is not None:
        title = normalize_ws(body.title)
        if not title:
            raise HTTPException(status_code=422, detail="Title must not be blank")
        concept.title = title
    if body.summary is not None:
        concept.summary = normalize_ws(body.summary) if body.summary else ""
    await db.commit()
    await db.refresh(concept)
    return await _out_one(db, concept)


@router.delete("/{concept_id}", status_code=204)
async def delete_concept(
    concept_id: int, db: AsyncSession = Depends(get_db)
) -> Response:
    concept = await _get(db, concept_id)
    counts = await _count_questions(db, [concept.id])
    if counts.get(concept.id, 0):
        raise HTTPException(status_code=409, detail="Concept still has questions")
    await db.delete(concept)
    await db.commit()
    return Response(status_code=204)
```

- [ ] **Step 5: Sửa `backend/app/admin/topics.py`** — đổi import/thân:
  - Thay `from app.models import Item, Topic` bằng `from app.models import Concept, Question, Topic`.
  - Trong `list_topics`, đổi truy vấn đếm:

```python
    rows = await db.execute(
        select(Question.topic_id, Question.status, func.count()).group_by(
            Question.topic_id, Question.status
        )
    )
```

  - Trong `delete_topic`:

```python
    count = (
        await db.execute(
            select(func.count()).select_from(Concept).where(Concept.topic_id == topic_id)
        )
    ).scalar_one()
    if count:
        raise HTTPException(status_code=409, detail="Topic still has concepts")
```

- [ ] **Step 6: Gắn router** — `backend/app/main.py` thêm `from app.admin.concepts import router as admin_concepts_router`, `from app.admin.topics import router as admin_topics_router` và `app.include_router(admin_concepts_router)`, `app.include_router(admin_topics_router)`.

- [ ] **Step 7: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_admin_concepts.py tests/test_admin_topics.py tests/test_questions.py -q`
Expected: PASS.

- [ ] **Step 8: Sinh lại OpenAPI**

Run: `make openapi && pnpm --dir web run gen:api`

- [ ] **Step 9: Commit**

```bash
git add backend/app/admin/concepts.py backend/app/admin/topics.py backend/app/main.py \
  backend/tests/test_admin_concepts.py backend/tests/test_admin_topics.py \
  docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(admin): concept CRUD, merge and block deleting topics with concepts"
```

---

### Task 7: Exam chỉ `mcq`/`true_false`, FK `question_id`, submit ghi `Attempt`

**Files:**
- Modify: `backend/app/exams.py`, `backend/app/admin/exams.py`, `backend/app/user/exams.py`, `backend/app/main.py` (gắn `admin_exams_router`, `user_exams_router`)
- Test: `backend/tests/test_admin_exams.py`, `backend/tests/test_exam_attempts.py`, `backend/tests/test_user_exams.py` (viết lại)

**Interfaces:**
- Consumes: `Question`, `Exam`, `ExamItem`, `ExamAttempt`, `AttemptAnswer`, `Attempt`, `CHOICE_FORMATS`, `update_review_state`, `admin.questions.QuestionOut`/`question_out`.
- Produces:
  - `exams.select_for_config` chỉ lấy `Question.format in CHOICE_FORMATS`; tỷ lệ sai tính trên `Attempt`.
  - `admin /api/admin/exams`: `ExamPatch.question_ids` (thay `item_ids`), `ExamDetail.items: list[QuestionOut]`, preview cùng kiểu; `question_ids` không phải `mcq`/`true_false` → 422.
  - User exams: `PublicItem.question_id`, `AttemptItem.question_id`; route `PUT /api/attempts/{attempt_id}/answers/{question_id}`; submit tạo `Attempt(context="exam", confidence=None, exam_attempt_id=…, grade=good/again)` và cập nhật `review_states` trong cùng transaction.

- [ ] **Step 1: Viết lại `backend/tests/test_admin_exams.py`**:

```python
from datetime import UTC, datetime

from app.clock import utcnow
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def _question(
    client, topic_id, *, prompt="2 + 2?", answer="4", level="easy", format_="mcq"
):
    if format_ == "mcq":
        content = {
            "prompt": prompt, "options": ["3", "4"], "answer": answer,
            "explanation": "vì 2 + 2 = 4",
        }
    elif format_ == "true_false":
        content = {
            "prompt": prompt, "options": ["Đúng", "Sai"], "answer": "Đúng",
            "explanation": "",
        }
    else:
        content = {"prompt": prompt, "reference_answer": "vì lãi kép",
                   "key_points": ["lãi trên lãi"], "explanation": ""}
    created = await client.post(
        "/api/admin/questions",
        json={
            "topic_id": topic_id, "concept": {"title": prompt, "summary": ""},
            "format": format_, "mastery_level": 2, "level": level,
            "content": content,
        },
    )
    assert created.status_code == 201, created.text
    question_id = created.json()["id"]
    assert (
        await client.post(f"/api/admin/questions/{question_id}/publish")
    ).status_code == 200
    return question_id


def _config(topic_id, count, level="easy"):
    return {"build_config": [{"topic_id": topic_id, "level": level, "count": count}]}


async def test_preview_reports_each_line_shortage_and_only_picks_choice_formats(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    for prompt in ("a?", "b?"):
        await _question(client, topic.id, prompt=prompt)
    await _question(client, topic.id, prompt="tự luận?", format_="short_answer")
    await _question(client, topic.id, prompt="flash?", format_="flashcard")

    resp = await client.post("/api/admin/exams/preview", json=_config(topic.id, 3))

    body = resp.json()
    line = body["lines"][0]
    assert (line["requested"], line["available"]) == (3, 2)
    assert len(body["items"]) == 2 and body["total"] == 2
    assert {item["format"] for item in body["items"]} == {"mcq"}


async def test_create_refuses_to_fill_the_gap_from_elsewhere(client, make_user, make_topic):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    await _question(client, topic.id)
    await _question(client, topic.id, level="hard", prompt="khó?")

    resp = await client.post("/api/admin/exams", json={"title": "Thiếu", **_config(topic.id, 3)})

    assert resp.status_code == 409
    assert resp.json()["detail"]["shortages"][0] == {
        "topic_id": topic.id, "level": "easy", "requested": 3, "available": 1, "missing": 2,
    }


async def test_created_exam_is_a_draft_with_ordered_questions(client, make_user, make_topic):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    first = await _question(client, topic.id, prompt="a?")
    second = await _question(client, topic.id, prompt="b?")
    resp = await client.post("/api/admin/exams", json={"title": "Đề 1", **_config(topic.id, 2)})
    assert resp.status_code == 201
    body = resp.json()
    assert body["status"] == "draft"
    assert [item["id"] for item in body["items"]] == [first, second]
    listed = (await client.get("/api/admin/exams")).json()
    assert listed == [{"id": body["id"], "title": "Đề 1", "status": "draft", "item_count": 2}]


async def test_prefer_weak_puts_most_failed_first_and_untried_last(
    client, make_user, make_topic, app
):
    user = await make_user("alice", "correct-horse")
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    worst = await _question(client, topic.id, prompt="worst?")
    middle = await _question(client, topic.id, prompt="middle?")
    untried = await _question(client, topic.id, prompt="untried?")
    async with app.state.sessionmaker() as s:
        from app.models import Attempt

        for question_id, correct in ((worst, False), (worst, False), (middle, False),
                                     (middle, True), (middle, True)):
            s.add(Attempt(
                user_id=user.id, question_id=question_id, context="study",
                answer=None, confidence=3, correct=correct,
                grade="good" if correct else "again", at=datetime.now(UTC),
            ))
        await s.commit()

    weak = await client.post(
        "/api/admin/exams/preview", json={**_config(topic.id, 3), "prefer_weak": True}
    )
    assert weak.json()["lines"][0]["selected_ids"] == [worst, middle, untried]
    random = await client.post("/api/admin/exams/preview", json=_config(topic.id, 3))
    assert set(random.json()["lines"][0]["selected_ids"]) == {worst, middle, untried}


async def test_draft_exam_questions_can_be_replaced_but_published_list_is_frozen(
    client, make_user, make_topic, make_question
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    first = await _question(client, topic.id, prompt="a?")
    second = await _question(client, topic.id, prompt="b?")
    flashcard = await make_question(topic.id, format="flashcard", status="published")
    exam_id = (await client.post("/api/admin/exams", json={"title": "Đề", **_config(topic.id, 1)})).json()["id"]

    assert (await client.patch(f"/api/admin/exams/{exam_id}", json={"question_ids": [flashcard.id]})).status_code == 422
    assert (await client.patch(f"/api/admin/exams/{exam_id}", json={"question_ids": [9999]})).status_code == 404
    assert (await client.patch(f"/api/admin/exams/{exam_id}", json={"question_ids": [first, first]})).status_code == 422
    swapped = await client.patch(f"/api/admin/exams/{exam_id}", json={"question_ids": [second, first]})
    assert swapped.status_code == 200
    assert [item["id"] for item in swapped.json()["items"]] == [second, first]

    assert (await client.post(f"/api/admin/exams/{exam_id}/publish")).status_code == 200
    assert (await client.patch(f"/api/admin/exams/{exam_id}", json={"question_ids": [first]})).status_code == 409
    assert (await client.post(f"/api/admin/exams/{exam_id}/publish")).status_code == 409
    assert (await client.delete(f"/api/admin/exams/{exam_id}")).status_code == 409


async def test_publish_refuses_a_question_archived_after_it_was_picked(
    client, make_user, make_topic
):
    await _admin(client, make_user)
    topic = await make_topic("Toán")
    question_id = await _question(client, topic.id)
    exam_id = (await client.post("/api/admin/exams", json={"title": "Đề", **_config(topic.id, 1)})).json()["id"]
    assert (await client.post(f"/api/admin/questions/{question_id}/archive")).status_code == 200
    assert (await client.post(f"/api/admin/exams/{exam_id}/publish")).status_code == 409


async def test_regular_users_cannot_manage_exams(client, make_user):
    await make_user("alice", "correct-horse")
    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/exams")).status_code == 403
    assert (await client.post("/api/admin/exams", json={"title": "x", **_config(1, 1)})).status_code == 403
```

- [ ] **Step 2: Viết lại `backend/tests/test_exam_attempts.py`**:

```python
import asyncio
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select

from app.models import Attempt, Question, ReviewState
from tests.conftest import login


async def _admin(client, make_user):
    await make_user("root", "admin-password", role="admin")
    assert (await login(client, "root", "admin-password")).status_code == 200


async def _question(client, topic_id, *, prompt, answer):
    created = await client.post(
        "/api/admin/questions",
        json={
            "topic_id": topic_id, "concept": {"title": prompt, "summary": ""},
            "format": "mcq", "mastery_level": 2, "level": "easy",
            "content": {
                "prompt": prompt, "options": ["3", "4"], "answer": answer,
                "explanation": "vì 2 + 2 = 4",
            },
        },
    )
    assert created.status_code == 201, created.text
    question_id = created.json()["id"]
    assert (await client.post(f"/api/admin/questions/{question_id}/publish")).status_code == 200
    return question_id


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
        json={"title": "Đề 1", "build_config": [{"topic_id": topic.id, "level": "easy", "count": 3}]},
    )
    exam_id = created.json()["id"]
    assert (await client.post(f"/api/admin/exams/{exam_id}/publish")).status_code == 200
    return exam_id, ids


async def test_exam_detail_never_leaks_answers(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    resp = await client.get(f"/api/exams/{exam_id}")
    for item in resp.json()["items"]:
        assert set(item) == {"question_id", "position", "topic_id", "level", "question_type", "prompt", "options"}
    assert "vì 2 + 2 = 4" not in resp.text


async def test_starting_an_attempt_resumes_the_unfinished_one(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    first = await client.post(f"/api/exams/{exam_id}/attempts")
    second = await client.post(f"/api/exams/{exam_id}/attempts")
    assert first.status_code == 201 and second.status_code == 200
    assert second.json()["id"] == first.json()["id"]


async def test_answers_are_saved_without_grading(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    item = attempt["items"][0]
    saved = await client.put(
        f"/api/attempts/{attempt['id']}/answers/{item['question_id']}",
        json={"answer": "4"},
    )
    loaded = (await client.get(f"/api/attempts/{attempt['id']}")).json()
    assert saved.status_code == 204
    assert loaded["items"][0]["saved_answer"] == "4"
    assert loaded["items"][0]["correct"] is None
    assert loaded["items"][0]["answer"] is None


async def test_submit_grades_once_writes_exam_attempts_and_updates_states(
    client, make_user, make_topic, app
):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    first, second, third = attempt["items"]
    for item, answer in ((first, "4"), (second, "4")):
        await client.put(
            f"/api/attempts/{attempt['id']}/answers/{item['question_id']}",
            json={"answer": answer},
        )

    submitted = await client.post(f"/api/attempts/{attempt['id']}/submit")
    assert submitted.status_code == 200
    body = submitted.json()
    assert body["score"] == 67
    assert [item["correct"] for item in body["items"]] == [True, True, False]
    assert body["items"][0]["answer"] == "4"
    assert body["items"][0]["explanation"] == "vì 2 + 2 = 4"
    assert body["items"][2]["saved_answer"] is None
    assert (await client.post(f"/api/attempts/{attempt['id']}/submit")).status_code == 409
    assert (
        await client.put(
            f"/api/attempts/{attempt['id']}/answers/{first['question_id']}",
            json={"answer": "3"},
        )
    ).status_code == 409

    async with app.state.sessionmaker() as s:
        attempts = list((await s.execute(select(Attempt).order_by(Attempt.id))).scalars())
        states = {
            state.question_id: state
            for state in (await s.execute(select(ReviewState))).scalars()
        }
    assert len(attempts) == 3
    assert all(a.context == "exam" and a.confidence is None for a in attempts)
    assert all(a.exam_attempt_id == attempt["id"] for a in attempts)
    assert [a.correct for a in attempts] == [True, True, False]
    assert [a.grade for a in attempts] == ["good", "good", "again"]
    wrong = states[third["question_id"]]
    assert wrong.lapses == 1 and wrong.reps == 1
    assert wrong.due_at > datetime.now(UTC) + timedelta(hours=23)
    assert states[first["question_id"]].reps == 1


async def test_an_answer_must_be_one_of_the_options(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    item = attempt["items"][0]
    resp = await client.put(
        f"/api/attempts/{attempt['id']}/answers/{item['question_id']}",
        json={"answer": "42"},
    )
    assert resp.status_code == 422


async def test_attempts_belong_to_one_user(client, other_client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    await make_user("bob", "correct-horse")
    await login(other_client, "bob", "correct-horse")
    assert (await other_client.get(f"/api/attempts/{attempt['id']}")).status_code == 404
    assert (await other_client.post(f"/api/attempts/{attempt['id']}/submit")).status_code == 404


async def test_published_exams_keep_archived_questions(client, make_user, make_topic):
    exam_id, ids = await _published_exam(client, make_user, make_topic)
    assert (await client.post(f"/api/admin/questions/{ids[0]}/archive")).status_code == 200
    detail = await client.get(f"/api/exams/{exam_id}")
    assert [item["question_id"] for item in detail.json()["items"]] == ids


async def test_past_results_do_not_change_when_a_question_is_edited(
    client, make_user, make_topic
):
    exam_id, ids = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    item = attempt["items"][0]
    await client.put(
        f"/api/attempts/{attempt['id']}/answers/{item['question_id']}",
        json={"answer": "4"},
    )
    await client.post(f"/api/attempts/{attempt['id']}/submit")
    await client.post(f"/api/admin/exams/{exam_id}/archive")
    await client.patch(
        f"/api/admin/questions/{ids[0]}",
        json={"content": {
            "prompt": "đã đổi?", "options": ["3", "4"], "answer": "3",
            "explanation": "đã đổi",
        }},
    )
    loaded = (await client.get(f"/api/attempts/{attempt['id']}")).json()
    assert loaded["score"] == 33
    assert loaded["items"][0]["correct"] is True
    assert loaded["items"][0]["answer"] == "4"
    assert loaded["items"][0]["explanation"] == "vì 2 + 2 = 4"


async def test_concurrent_submit_grades_only_once(client, make_user, make_topic, app):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    attempt = (await client.post(f"/api/exams/{exam_id}/attempts")).json()
    responses = await asyncio.gather(
        client.post(f"/api/attempts/{attempt['id']}/submit"),
        client.post(f"/api/attempts/{attempt['id']}/submit"),
    )
    assert sorted(r.status_code for r in responses) == [200, 409]
    async with app.state.sessionmaker() as s:
        logs = (await s.execute(select(func.count()).select_from(Attempt))).scalar_one()
    assert logs == len(attempt["items"])


async def test_only_published_exams_are_visible(client, make_user, make_topic):
    exam_id, _ = await _published_exam(client, make_user, make_topic)
    assert [e["id"] for e in (await client.get("/api/exams")).json()] == [exam_id]
    await client.post(f"/api/admin/exams/{exam_id}/archive")
    assert (await client.get("/api/exams")).json() == []
    assert (await client.get(f"/api/exams/{exam_id}")).status_code == 404
```

- [ ] **Step 3: Viết lại `backend/tests/test_user_exams.py`**:

```python
async def test_exam_list_reports_best_score_and_attempts(
    user_client, make_user, make_topic, make_question, make_exam
):
    author = await make_user("exam-author", role="admin")
    topic = await make_topic("Toán")
    question = await make_question(topic.id, format="mcq", status="published")
    exam = await make_exam(title="Đề 1", user_id=author.id, questions=[question.id])

    before = (await user_client.get("/api/exams")).json()
    assert before[0]["best_score"] is None and before[0]["attempt_count"] == 0

    attempt = (await user_client.post(f"/api/exams/{exam.id}/attempts")).json()
    await user_client.put(
        f"/api/attempts/{attempt['id']}/answers/{question.id}", json={"answer": "4"}
    )
    await user_client.post(f"/api/attempts/{attempt['id']}/submit")

    after = (await user_client.get("/api/exams")).json()
    assert after[0]["best_score"] == 100
    assert after[0]["attempt_count"] == 1
    assert after[0]["last_attempt_id"] == attempt["id"]
```

- [ ] **Step 4: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_admin_exams.py tests/test_exam_attempts.py tests/test_user_exams.py -q`
Expected: FAIL (schema/route cũ hoặc `/api/admin/questions` chưa có lock chưa; sau Step 5–7 PASS).

- [ ] **Step 5: Sửa `backend/app/exams.py`** — thay toàn bộ:

```python
from dataclasses import dataclass

from pydantic import BaseModel, Field
from sqlalchemy import Float, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.content import CHOICE_FORMATS, Level
from app.models import Attempt, Question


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
    """Pick choice questions for every (topic, level) row, never borrowing."""
    selections: list[LineSelection] = []
    for line in lines:
        total = func.count(Attempt.id)
        wrong = func.count(Attempt.id).filter(Attempt.correct.is_(False))
        stmt = (
            select(Question.id)
            .outerjoin(Attempt, Attempt.question_id == Question.id)
            .where(
                Question.topic_id == line.topic_id,
                Question.level == line.level,
                Question.format.in_(CHOICE_FORMATS),
                Question.status == "published",
            )
            .group_by(Question.id)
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

- [ ] **Step 6: Viết lại `backend/app/admin/exams.py`** — thay các phần `Item` → `Question`, `ItemOut` → `QuestionOut`, `item_id` → `question_id`, `item_ids` → `question_ids`:

```python
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin.questions import QuestionOut, question_out
from app.auth.deps import require_admin
from app.content import CHOICE_FORMATS
from app.db import get_db
from app.exams import BuildLine, LineSelection, select_for_config
from app.models import Concept, Exam, ExamItem, Question, Topic, User

router = APIRouter(
    prefix="/api/admin/exams", tags=["admin"], dependencies=[Depends(require_admin)]
)

# ... BuildRequest, ExamIn giữ nguyên ...

class ExamPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    question_ids: list[int] | None = None

# ... ExamSummary, LineOut giữ nguyên ...

class PreviewOut(BaseModel):
    items: list[QuestionOut]
    lines: list[LineOut]
    total: int


class ExamDetail(BaseModel):
    id: int
    title: str
    status: str
    build_config: list[dict[str, Any]]
    created_at: datetime
    items: list[QuestionOut]
```

`_exam_detail`:

```python
async def _exam_detail(db: AsyncSession, exam: Exam) -> ExamDetail:
    rows = (
        await db.execute(
            select(Question, Concept.title)
            .join(Concept, Concept.id == Question.concept_id)
            .join(ExamItem, ExamItem.question_id == Question.id)
            .where(ExamItem.exam_id == exam.id)
            .order_by(ExamItem.position)
        )
    ).all()
    return ExamDetail(
        id=exam.id, title=exam.title, status=exam.status,
        build_config=exam.build_config, created_at=exam.created_at,
        items=[question_out(question, title) for question, title in rows],
    )
```

`list_exams`: `func.count(ExamItem.question_id)`.
`preview_exam`: ids; select Question, Concept.title where Question.id.in_(ids); order; `items=[question_out(q, t) for ...]`.
`create_exam`: `ExamItem(exam_id=exam.id, question_id=question_id, position=position)`.
`patch_exam`:

```python
    if body.question_ids is not None:
        if exam.status != "draft":
            raise HTTPException(status_code=409, detail="Only a draft exam can change its questions")
        ids = body.question_ids
        if not ids:
            raise HTTPException(status_code=422, detail="An exam needs a question")
        if len(set(ids)) != len(ids):
            raise HTTPException(status_code=422, detail="Duplicate question ids")
        questions = list((await db.execute(select(Question).where(Question.id.in_(ids)))).scalars())
        if len(questions) != len(ids):
            raise HTTPException(status_code=404, detail="Question not found")
        if any(question.format not in CHOICE_FORMATS for question in questions):
            raise HTTPException(status_code=422, detail="Exams accept mcq and true_false questions only")
        if any(question.status != "published" for question in questions):
            raise HTTPException(status_code=422, detail="Exams accept published questions only")
        await db.execute(delete(ExamItem).where(ExamItem.exam_id == exam.id))
        for position, question_id in enumerate(ids, start=1):
            db.add(ExamItem(exam_id=exam.id, question_id=question_id, position=position))
```

`publish_exam`:

```python
    questions = list(
        (
            await db.execute(
                select(Question)
                .join(ExamItem, ExamItem.question_id == Question.id)
                .where(ExamItem.exam_id == exam.id)
            )
        ).scalars()
    )
    if not questions:
        raise HTTPException(status_code=409, detail="Exam has no questions")
    if any(
        question.format not in CHOICE_FORMATS or question.status != "published"
        for question in questions
    ):
        raise HTTPException(
            status_code=409,
            detail="Every exam item must still be a published mcq or true_false question",
        )
```

- [ ] **Step 7: Viết lại `backend/app/user/exams.py`** — đổi `Item`→`Question`, `PublicItem.item_id`→`question_id`, `question_type=item.format`, `AttemptAnswer.item_id`→`question_id`, route `answer/{question_id}`, submit ghi `Attempt` + `update_review_state`:

```python
from app.models import Attempt, AttemptAnswer, Exam, ExamAttempt, ExamItem, Question, User
from app.reviews import update_review_state
```

```python
class PublicItem(BaseModel):
    question_id: int
    position: int
    topic_id: int
    level: str
    question_type: str
    prompt: str
    options: list[str]


def _public_item(question: Question, position: int) -> PublicItem:
    content: dict[str, Any] = question.content
    return PublicItem(
        question_id=question.id,
        position=position,
        topic_id=question.topic_id,
        level=question.level,
        question_type=question.format,
        prompt=content["prompt"],
        options=content["options"],
    )
```

Toàn bộ truy vấn trong `_attempt_out`, `get_exam`, `list_exams`, `submit_attempt` đổi join `ExamItem.question_id == Question.id`; `answers = {answer.question_id: answer ...}`; `saved = answers.get(question.id)`. `save_answer`:

```python
@router.put("/attempts/{attempt_id}/answers/{question_id}", status_code=204)
async def save_answer(
    attempt_id: int,
    question_id: int,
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
                ExamItem.question_id == question_id,
            )
        )
    ).scalar_one_or_none()
    if belongs is None:
        raise HTTPException(status_code=404, detail="Question not in this exam")
    question = await db.get(Question, question_id)
    if question is None:
        raise HTTPException(status_code=404, detail="Question not found")
    if body.answer not in question.content.get("options", []):
        raise HTTPException(status_code=422, detail="Answer must be an option")
    row = await db.get(AttemptAnswer, (attempt.id, question_id))
    now = utcnow()
    if row is None:
        db.add(AttemptAnswer(
            attempt_id=attempt.id, question_id=question_id,
            answer=body.answer, answered_at=now,
        ))
    else:
        row.answer = body.answer
        row.answered_at = now
    await db.commit()
    return Response(status_code=204)
```

`submit_attempt`:

```python
    questions = list(
        (
            await db.execute(
                select(Question)
                .join(ExamItem, ExamItem.question_id == Question.id)
                .where(ExamItem.exam_id == attempt.exam_id)
            )
        ).scalars()
    )
    answers = {
        answer.question_id: answer
        for answer in (
            await db.execute(
                select(AttemptAnswer).where(AttemptAnswer.attempt_id == attempt.id)
            )
        ).scalars()
    }
    now = utcnow()
    correct_count = 0
    for question in questions:
        row = answers.get(question.id)
        correct = row is not None and row.answer == question.content.get("answer")
        if correct:
            correct_count += 1
        answer_value = row.answer if row is not None else None
        if row is None:
            db.add(AttemptAnswer(
                attempt_id=attempt.id, question_id=question.id, answer=None,
                correct=correct, answer_text=question.content.get("answer"),
                explanation_text=question.content.get("explanation", ""), answered_at=now,
            ))
        else:
            row.correct = correct
            row.answer_text = question.content.get("answer")
            row.explanation_text = question.content.get("explanation", "")
        grade = "good" if correct else "again"
        db.add(Attempt(
            user_id=user.id, question_id=question.id, context="exam",
            answer=answer_value, confidence=None, correct=correct, score=None,
            grade=grade, exam_attempt_id=attempt.id, at=now,
        ))
        await update_review_state(
            db, user_id=user.id, question_id=question.id, grade=grade, now=now
        )
    attempt.submitted_at = now
    attempt.score = int(100 * correct_count / len(questions) + 0.5) if questions else 0
    await db.commit()
    return await _attempt_out(db, attempt)
```

`list_exams` trong `/api/exams` dùng `func.count(ExamItem.question_id)`.

- [ ] **Step 8: Gắn hai router** — `backend/app/main.py`: `from app.admin.exams import router as admin_exams_router`, `from app.user.exams import router as user_exams_router`; `app.include_router(admin_exams_router)`, `app.include_router(user_exams_router)`.

- [ ] **Step 9: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_admin_exams.py tests/test_exam_attempts.py tests/test_user_exams.py -q`
Expected: PASS.

- [ ] **Step 10: Sinh lại OpenAPI**

Run: `make openapi && pnpm --dir web run gen:api`

- [ ] **Step 11: Commit**

```bash
git add backend/app/exams.py backend/app/admin/exams.py backend/app/user/exams.py \
  backend/app/main.py backend/tests/test_admin_exams.py \
  backend/tests/test_exam_attempts.py backend/tests/test_user_exams.py \
  docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(exams): choice-only exams on question_id and attempts on submit"
```

---

### Task 8: Users limits (`daily_minutes`, `daily_new_concepts`, `busy_minutes`) + admin overview

**Files:**
- Modify: `backend/app/admin/users.py`, `backend/app/admin/overview.py`, `backend/app/main.py` (gắn `admin_overview_router`)
- Test: `backend/tests/test_admin_users.py`, `backend/tests/test_admin_overview.py` (cập nhật/viết lại)

**Interfaces:**
- Consumes: `User.daily_minutes`, `daily_new_concepts`, `busy_minutes`; `Question`, `Concept`, `Attempt`, `GenerationJob`.
- Produces:
  - `UserPatch {daily_minutes?: 1..240, daily_new_concepts?: 0..50, busy_minutes?: 1..60}`; `UserAdminOut {id, username, role, is_active, daily_minutes, daily_new_concepts, busy_minutes, created_at}`.
  - `OverviewOut {drafts, jobs_active, published_questions, published_concepts, users_active, reviews_7d, recent_jobs}`; `reviews_7d` đếm `Attempt` đã có grade.

- [ ] **Step 1: Cập nhật test thất bại** — trong `backend/tests/test_admin_users.py`, thay hai đoạn kiểm tra limit cũ:

`test_admin_creates_a_user_who_can_then_log_in`:

```python
    assert resp.status_code == 201
    body = resp.json()
    assert body["role"] == "user"
    assert (body["daily_minutes"], body["daily_new_concepts"], body["busy_minutes"]) == (
        15, 5, 5,
    )
    assert "daily_new_limit" not in body
    assert "password" not in resp.text
    assert (await login(other_client, "bob", "long-enough")).status_code == 200
```

`test_patch_validates_target_and_limits` thay thân:

```python
async def test_patch_validates_target_and_limits(client, make_user):
    await _admin(client, make_user)
    target = await make_user("alice", "correct-horse")

    assert (await client.patch("/api/admin/users/999", json={})).status_code == 404
    for payload in (
        {"daily_minutes": 0}, {"daily_minutes": 241},
        {"daily_new_concepts": 51}, {"daily_new_concepts": -1},
        {"busy_minutes": 0}, {"busy_minutes": 61},
    ):
        assert (await client.patch(f"/api/admin/users/{target.id}", json=payload)).status_code == 422, payload
    ok = await client.patch(
        f"/api/admin/users/{target.id}",
        json={"daily_minutes": 30, "daily_new_concepts": 0, "busy_minutes": 5},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert (body["daily_minutes"], body["daily_new_concepts"], body["busy_minutes"]) == (30, 0, 5)
    assert "daily_new_limit" not in body
```

- [ ] **Step 2: Viết lại `backend/tests/test_admin_overview.py`**:

```python
async def test_overview_returns_counts_and_seven_days(admin_client, make_user, make_topic, make_question):
    await make_user("bob")
    topic = await make_topic("Toán")
    draft = await make_question(topic.id, status="draft")
    published = await make_question(topic.id, status="published")
    await make_question(topic.id, concept_id=published.concept_id, status="published")
    response = await admin_client.get("/api/admin/overview")
    assert response.status_code == 200
    body = response.json()
    assert body["users_active"] == 2
    assert body["drafts"] == 1
    assert body["jobs_active"] == 0
    assert body["published_questions"] == 2
    assert body["published_concepts"] == 1
    assert "published_items" not in body
    assert len(body["reviews_7d"]) == 7
    assert len(body["recent_jobs"]) == 0
    assert draft.id != published.id


async def test_overview_is_admin_only(client, make_user):
    assert (await client.get("/api/admin/overview")).status_code == 401
    await make_user("alice", "correct-horse")
    from tests.conftest import login

    await login(client, "alice", "correct-horse")
    assert (await client.get("/api/admin/overview")).status_code == 403
```

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_admin_users.py tests/test_admin_overview.py -q`
Expected: FAIL (`daily_new_limit` còn trong schema; `/api/admin/overview` chưa gắn router).

- [ ] **Step 4: Sửa `backend/app/admin/users.py`**:

```python
class UserPatch(BaseModel):
    is_active: bool | None = None
    role: Literal["admin", "user"] | None = None
    password: str | None = Field(
        default=None, min_length=MIN_PASSWORD_LENGTH, max_length=MAX_PASSWORD_LENGTH
    )
    daily_minutes: int | None = Field(default=None, ge=1, le=240)
    daily_new_concepts: int | None = Field(default=None, ge=0, le=50)
    busy_minutes: int | None = Field(default=None, ge=1, le=60)


class UserAdminOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    role: str
    is_active: bool
    daily_minutes: int
    daily_new_concepts: int
    busy_minutes: int
    created_at: datetime
```

và trong `patch_user`:

```python
    if body.daily_minutes is not None:
        user.daily_minutes = body.daily_minutes
    if body.daily_new_concepts is not None:
        user.daily_new_concepts = body.daily_new_concepts
    if body.busy_minutes is not None:
        user.busy_minutes = body.busy_minutes
```

- [ ] **Step 5: Viết `backend/app/admin/overview.py`** (sửa imports và thân):

```python
from app.models import Attempt, Concept, GenerationJob, Question, User
from app.reviews import day_start


class OverviewOut(BaseModel):
    drafts: int
    jobs_active: int
    published_questions: int
    published_concepts: int
    users_active: int
    reviews_7d: list[DayPoint]
    recent_jobs: list[JobOut]


@router.get("", response_model=OverviewOut)
async def overview(request: Request, db: AsyncSession = Depends(get_db)) -> OverviewOut:
    settings: Settings = request.app.state.settings
    tz = ZoneInfo(settings.app_timezone)
    now = utcnow()
    start = day_start(now, tz) - timedelta(days=6)

    drafts = await db.scalar(
        select(func.count()).select_from(Question).where(Question.status == "draft")
    )
    published = await db.scalar(
        select(func.count()).select_from(Question).where(Question.status == "published")
    )
    concepts = await db.scalar(
        select(func.count(func.distinct(Question.concept_id))).where(
            Question.status == "published"
        )
    )
    active_jobs = await db.scalar(
        select(func.count())
        .select_from(GenerationJob)
        .where(GenerationJob.status.in_(("queued", "running")))
    )
    active_users = await db.scalar(
        select(func.count()).select_from(User).where(User.is_active.is_(True))
    )

    day = func.date_trunc(
        "day", func.timezone(settings.app_timezone, Attempt.at)
    ).label("day")
    rows = await db.execute(
        select(
            day,
            func.count().label("reviews"),
            func.count().filter(Attempt.correct.is_(True)).label("correct"),
        )
        .where(Attempt.at >= start, Attempt.grade.is_not(None))
        .group_by("day")
        .order_by("day")
    )
    by_day = {row.day.date().isoformat(): (row.reviews, row.correct) for row in rows}
    days: list[DayPoint] = []
    for offset in range(7):
        date = (start + timedelta(days=offset)).date().isoformat()
        reviews, correct = by_day.get(date, (0, 0))
        days.append(DayPoint(date=date, reviews=reviews, correct=correct))

    jobs = list(
        (
            await db.execute(
                select(GenerationJob).order_by(GenerationJob.id.desc()).limit(5)
            )
        ).scalars()
    )
    return OverviewOut(
        drafts=drafts or 0,
        jobs_active=active_jobs or 0,
        published_questions=published or 0,
        published_concepts=concepts or 0,
        users_active=active_users or 0,
        reviews_7d=days,
        recent_jobs=[JobOut.model_validate(job) for job in jobs],
    )
```

(import `Concept` không dùng thì bỏ khỏi import; `func.distinct` qua `select(func.count(func.distinct(Question.concept_id)))`.)

- [ ] **Step 6: Gắn router** — `backend/app/main.py`: `from app.admin.overview import router as admin_overview_router`; `app.include_router(admin_overview_router)`.

- [ ] **Step 7: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_admin_users.py tests/test_admin_overview.py -q`
Expected: PASS.

- [ ] **Step 8: Sinh lại OpenAPI**

Run: `make openapi && pnpm --dir web run gen:api`

- [ ] **Step 9: Commit**

```bash
git add backend/app/admin/users.py backend/app/admin/overview.py backend/app/main.py \
  backend/tests/test_admin_users.py backend/tests/test_admin_overview.py \
  docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(admin): per-day minutes/new-concept limits and published concept count"
```

---

### Task 9: Library, user topics, vocab, attempt history, series theo `Attempt`/`Question`

**Files:**
- Modify: `backend/app/user/library.py`, `backend/app/user/topics.py`, `backend/app/main.py` (gắn `user_library_router`, `user_topics_router`)
- Test: `backend/tests/test_user_library.py` (viết lại)

**Interfaces:**
- Consumes: `Attempt`, `AttemptAnswer`, `Exam`, `ExamAttempt`, `ExamItem`, `Question`, `ReviewState`, `Topic`, `Attempt.correct`, `Attempt.at`.
- Produces:
  - `GET /api/vocab` → `VocabPage {items: [VocabItem {question_id, topic_id, topic_name, level, content}], total}` chỉ câu `format="vocab"` published.
  - `GET /api/attempts` giữ nguyên field (`AttemptSummary`); `GET /api/stats/series` dùng `Attempt` (`correct IS NOT NULL`) và published question count.
  - `GET /api/topics` → `TopicCard {id, name, slug, published_questions}` (đổi tên từ `published_items`).

- [ ] **Step 1: Viết lại `backend/tests/test_user_library.py`**:

```python
from datetime import datetime
from zoneinfo import ZoneInfo

from app.config import Settings


async def test_vocab_search_and_filters(user_client, make_topic, make_question):
    topic = await make_topic("Tiếng Anh")
    await make_question(
        topic.id, format="vocab", status="published",
        content={
            "word": "resilient", "part_of_speech": "adjective",
            "meaning": "kiên cường", "ipa": "/r/", "examples": [],
        },
    )
    await make_question(topic.id, format="flashcard", status="published")
    body = (await user_client.get("/api/vocab", params={"q": "resil"})).json()
    assert body["total"] == 1
    assert body["items"][0]["content"]["word"] == "resilient"
    assert body["items"][0]["question_id"] > 0
    assert (await user_client.get("/api/vocab")).json()["total"] == 1


async def test_catalog_counts_published_questions(
    user_client, make_topic, make_question
):
    topic = await make_topic("Toán")
    await make_question(topic.id, format="flashcard", status="published")
    await make_question(topic.id, format="flashcard", status="draft")

    body = (await user_client.get("/api/topics")).json()

    assert body == [{"id": topic.id, "name": "Toán", "slug": topic.slug, "published_questions": 1}]


async def test_attempt_history_lists_submitted_exams(
    user_client, make_user, make_topic, make_question, make_exam
):
    author = await make_user("exam-author", role="admin")
    topic = await make_topic("Toán")
    question = await make_question(topic.id, format="mcq", status="published")
    exam = await make_exam(title="Đề 1", user_id=author.id, questions=[question.id])
    attempt = (await user_client.post(f"/api/exams/{exam.id}/attempts")).json()
    await user_client.put(
        f"/api/attempts/{attempt['id']}/answers/{question.id}", json={"answer": "4"}
    )
    await user_client.post(f"/api/attempts/{attempt['id']}/submit")
    body = (await user_client.get("/api/attempts")).json()
    assert body[0]["exam_title"] == "Đề 1"
    assert body[0]["total"] == 1 and body[0]["correct"] == 1


async def test_stats_series_fills_missing_days_and_counts_attempts(user_client, make_topic, make_question, app):
    body = (await user_client.get("/api/stats/series", params={"days": 7})).json()
    assert len(body["days"]) == 7 and len(body["heatmap"]) == 84
    today = datetime.now(ZoneInfo(Settings().app_timezone)).date().isoformat()
    assert body["days"][-1]["date"] == today
    assert body["heatmap"][-1]["date"] == today

    async with app.state.sessionmaker() as s:
        from sqlalchemy import select

        from app.models import Attempt, User

        user_id = (await s.execute(select(User.id).where(User.username == "reader"))).scalar_one()
        topic = await make_topic("Toán")
        question = await make_question(topic.id, status="published")
        s.add(Attempt(
            user_id=user_id, question_id=question.id, context="study", answer=None,
            confidence=3, correct=True, grade="good", at=datetime.now(ZoneInfo("UTC")),
        ))
        await s.commit()

    body = (await user_client.get("/api/stats/series", params={"days": 7})).json()
    assert body["days"][-1]["reviews"] == 1 and body["days"][-1]["correct"] == 1
    [stat] = [t for t in body["topics"] if t["topic_id"] == topic.id]
    assert stat["published"] == 1 and stat["seen"] == 0 and stat["accuracy"] == 1.0
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_user_library.py -q`
Expected: FAIL (`VocabItem.item_id`, `published_items` còn cũ; `Item` import lỗi).

- [ ] **Step 3: Sửa `backend/app/user/library.py`**
  - Imports bỏ `Item`, `ReviewLog`; thêm `Attempt`, `Question`.
  - `VocabItem`: `question_id: int`; query: `filters = [Question.format == "vocab", Question.status == "published"]`; search `Question.content["word"].astext.ilike(...)`; topic/level filters `Question.topic_id`, `Question.level`; `total` trên `Question`; rows `select(Question, Topic.name)...join(Topic...)`; order `Question.content["word"].astext, Question.id`; `VocabItem(question_id=question.id, ...)`.
  - `series`: `day = func.date_trunc("day", func.timezone(settings.app_timezone, Attempt.at))`; count + correct filter where `Attempt.user_id == user.id, Attempt.at >= since, Attempt.grade.is_not(None)`.
  - topics rows: `func.count(Question.id).filter(Question.status == "published")` join Question.
  - seen_rows: join `ReviewState.question_id == Question.id` … `func.count(ReviewState.question_id)` filters; group by `Question.topic_id`.
  - accuracy_rows: `select(Question.topic_id, func.count(), func.count().filter(Attempt.correct.is_(True))) .join(Attempt, Attempt.question_id == Question.id).where(Attempt.user_id == user.id, Attempt.correct.is_not(None)).group_by(Question.topic_id)`.

- [ ] **Step 4: Sửa `backend/app/user/topics.py`**: thay `Item` → `Question`; `TopicCard.published_questions`; query `func.count(Question.id).outerjoin(Question, (Question.topic_id == Topic.id) & (Question.status == "published"))`; return `published_questions=row[3]`.

- [ ] **Step 5: Gắn router** — `backend/app/main.py`: `from app.user.library import router as user_library_router`, `from app.user.topics import router as user_topics_router`; include cả hai.

- [ ] **Step 6: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_user_library.py tests/test_user_exams.py -q`
Expected: PASS.

- [ ] **Step 7: Sinh lại OpenAPI**

Run: `make openapi && pnpm --dir web run gen:api`

- [ ] **Step 8: Commit**

```bash
git add backend/app/user/library.py backend/app/user/topics.py backend/app/main.py \
  backend/tests/test_user_library.py docs/architecture/openapi.json \
  web/src/api/schema.d.ts
git commit -m "feat(library): read vocab, history and series from questions and attempts"
```

---

### Task 10: Insights — Blind Spots nhóm theo concept

**Files:**
- Modify: `backend/app/insights.py`, `backend/app/user/insights.py`, `backend/app/main.py` (gắn `user_insights_router`)
- Test: `backend/tests/test_insights.py` (viết lại)

**Interfaces:**
- Consumes (bước 2): `INSIGHTS_WINDOW_DAYS`, `BLIND_SPOT_MIN_CONFIDENCE`, `CONFIDENCE_INDEX`, `ACCURACY_SOLID`, `CONFIDENCE_SOLID`, `Assessment`, `assess`, `TopicInsight`, `KnowledgeReport`, `knowledge`.
- Produces:
  - `BlindSpot(concept_id, concept_title, topic_id, topic_name, count, last_at, avg_confidence, question_ids)`; `knowledge` vẫn trả `KnowledgeReport(window_days, topics, blind_spots)`; topic xuất hiện nếu có ít nhất một `Question` published; chỉ tính `Attempt.correct IS NOT NULL AND Attempt.confidence IS NOT NULL`; blind spot bỏ câu `archived`.
  - HTTP `GET /api/insights/knowledge` → `BlindSpotOut {concept_id, concept_title, topic_id, topic_name, count, last_at, avg_confidence, question_ids}` (thay `item_id`, `title`).

- [ ] **Step 1: Viết lại `backend/tests/test_insights.py`**:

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
from app.models import Attempt, Concept, User

NOW = datetime(2026, 12, 23, 12, 0, tzinfo=UTC)
WINDOW = timedelta(days=INSIGHTS_WINDOW_DAYS)


async def _log(app, user_id, question_id, *, confidence, correct, at=NOW - timedelta(days=1)):
    async with app.state.sessionmaker() as s:
        s.add(Attempt(
            user_id=user_id, question_id=question_id, context="study",
            answer=None, confidence=confidence, correct=correct,
            grade="good" if correct is True else ("again" if correct is False else None),
            at=at,
        ))
        await s.commit()


async def _report(app, user_id):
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
        (0.75, 70, "Tương đối vững"), (1.0, 95, "Tương đối vững"),
        (0.75, 69.9, "Thiếu tự tin"), (0.9, 0, "Thiếu tự tin"),
        (0.7499, 70, "Có dấu hiệu hiểu sai"), (0.0, 95, "Có dấu hiệu hiểu sai"),
        (0.7499, 69.9, "Cần củng cố"), (0.0, 0, "Cần củng cố"),
        (None, None, "Đang học"),
    ],
)
def test_assessment_thresholds_are_inclusive_at_75_percent_and_70(accuracy, index, expected):
    assert assess(accuracy, index) == expected


async def test_topics_list_only_topics_with_published_questions(
    app, make_user, make_topic, make_question
):
    user = await make_user("alice")
    started = await make_topic("Đã có câu")
    await make_question(started.id, status="published")
    draft_only = await make_topic("Chỉ có nháp")
    await make_question(draft_only.id, status="draft")
    archived_only = await make_topic("Chỉ có lưu trữ")
    await make_question(archived_only.id, status="archived")

    report = await _report(app, user.id)

    assert [row.topic_name for row in report.topics] == ["Đã có câu"]
    [row] = report.topics
    assert (row.attempts, row.accuracy, row.confidence_index) == (0, None, None)
    assert row.assessment == "Đang học"


async def test_topic_accuracy_ignores_attempts_without_confidence_or_result(
    app, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published")
    for confidence, correct in ((None, False), (4, None)):
        async with app.state.sessionmaker() as s:
            s.add(Attempt(
                user_id=user.id, question_id=question.id, context="study",
                answer=None, confidence=confidence, correct=correct,
                grade=None if correct is None else "again", at=NOW - timedelta(days=1),
            ))
            await s.commit()
    for _ in range(3):
        await _log(app, user.id, question.id, confidence=3, correct=True)

    report = await _report(app, user.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy, row.confidence_index) == (3, 1.0, 70.0)
    assert row.assessment == "Tương đối vững"


async def test_blind_spots_group_by_concept_and_list_question_ids(
    app, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    first = await make_question(topic.id, status="published")
    second = await make_question(
        topic.id, concept_id=first.concept_id, status="published"
    )
    for question, confidence in ((first, 3), (first, 4), (second, 4)):
        await _log(app, user.id, question.id, confidence=confidence, correct=False, at=NOW - timedelta(hours=1))
    other_concept = await make_question(topic.id, status="published")

    report = await _report(app, user.id)

    [spot] = report.blind_spots
    assert spot.concept_id == first.concept_id
    assert spot.concept_title == first.content["front"]
    assert spot.count == 3 and spot.topic_name == "Toán"
    assert spot.avg_confidence == pytest.approx(11 / 3)
    assert spot.question_ids == sorted([first.id, second.id])
    assert other_concept.id not in spot.question_ids


async def test_blind_spots_sort_by_count_then_recency_and_skip_archived(
    app, make_user, make_topic, make_question
):
    user = await make_user("alice")
    topic = await make_topic("Toán")
    once_old = await make_question(topic.id, status="published")
    once_new = await make_question(topic.id, status="published")
    twice = await make_question(topic.id, status="published")
    archived = await make_question(topic.id, status="archived")
    await _log(app, user.id, once_old.id, confidence=3, correct=False, at=NOW - timedelta(days=5))
    await _log(app, user.id, once_new.id, confidence=3, correct=False, at=NOW - timedelta(days=1))
    for days in (10, 11):
        await _log(app, user.id, twice.id, confidence=4, correct=False, at=NOW - timedelta(days=days))
    await _log(app, user.id, archived.id, confidence=4, correct=False)

    report = await _report(app, user.id)

    assert [spot.concept_id for spot in report.blind_spots] == [
        twice.concept_id, once_new.concept_id, once_old.concept_id,
    ]


async def test_the_window_is_thirty_days_and_other_users_do_not_count(
    app, make_user, make_topic, make_question
):
    alice = await make_user("alice")
    bob = await make_user("bob")
    topic = await make_topic("Toán")
    old = await make_question(topic.id, status="published")
    recent = await make_question(topic.id, status="published")
    await _log(app, alice.id, old.id, confidence=4, correct=False, at=NOW - WINDOW - timedelta(minutes=1))
    await _log(app, alice.id, recent.id, confidence=4, correct=False, at=NOW - WINDOW + timedelta(minutes=1))
    await _log(app, bob.id, recent.id, confidence=4, correct=False, at=NOW - timedelta(days=1))

    report = await _report(app, alice.id)

    [row] = report.topics
    assert (row.attempts, row.accuracy) == (1, 0.0)
    assert [spot.concept_id for spot in report.blind_spots] == [recent.concept_id]
    assert report.window_days == 30


async def test_the_endpoint_returns_the_report_and_requires_login(
    user_client, app, make_topic, make_question
):
    async with app.state.sessionmaker() as s:
        user_id = (await s.execute(select(User.id).where(User.username == "reader"))).scalar_one()
    topic = await make_topic("Toán")
    question = await make_question(topic.id, status="published")
    await _log(app, user_id, question.id, confidence=4, correct=False, at=datetime.now(UTC))

    body = (await user_client.get("/api/insights/knowledge")).json()

    assert body["window_days"] == 30
    [row] = body["topics"]
    assert row["topic_name"] == "Toán" and row["attempts"] == 1
    assert row["accuracy"] == 0.0 and row["confidence_index"] == 95.0
    assert row["assessment"] == "Có dấu hiệu hiểu sai"
    [spot] = body["blind_spots"]
    assert spot["concept_id"] == question.concept_id
    assert spot["question_ids"] == [question.id]
    assert spot["count"] == 1 and spot["avg_confidence"] == 4.0
    assert "item_id" not in spot and "title" not in spot

    assert (await user_client.get("/api/insights/knowledge")).status_code == 200
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_insights.py -q`
Expected: FAIL (`BlindSpot` còn `item_id/title`, `ReviewLog` cũ).

- [ ] **Step 3: Viết `backend/app/insights.py`** — giữ hằng số, `Assessment`, `assess`, `TopicInsight`, `KnowledgeReport` của bước 2; đổi `BlindSpot` và hai truy vấn:

```python
from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Attempt, Concept, Question, Topic
...  # hằng số + Assessment + assess + TopicInsight giữ nguyên bước 2


@dataclass(frozen=True)
class BlindSpot:
    concept_id: int
    concept_title: str
    topic_id: int
    topic_name: str
    count: int
    last_at: datetime
    avg_confidence: float
    question_ids: list[int]


@dataclass(frozen=True)
class KnowledgeReport:
    window_days: int
    topics: list[TopicInsight]
    blind_spots: list[BlindSpot]


async def _topic_insights(db: AsyncSession, user_id: int, since: datetime) -> list[TopicInsight]:
    topics = (
        await db.execute(
            select(Topic.id, Topic.name)
            .where(Topic.id.in_(select(Question.topic_id).where(Question.status == "published")))
            .order_by(Topic.name, Topic.id)
        )
    ).all()
    grouped = await db.execute(
        select(Question.topic_id, Attempt.confidence, Attempt.correct, func.count())
        .select_from(Attempt)
        .join(Question, Question.id == Attempt.question_id)
        .where(
            Attempt.user_id == user_id,
            Attempt.at >= since,
            Attempt.confidence.is_not(None),
            Attempt.correct.is_not(None),
        )
        .group_by(Question.topic_id, Attempt.confidence, Attempt.correct)
    )
    counts: dict[int, dict[tuple[int, bool], int]] = defaultdict(dict)
    for topic_id, confidence, correct, total in grouped:
        counts[topic_id][(confidence, correct)] = total

    insights: list[TopicInsight] = []
    for topic_id, topic_name in topics:
        cells = counts.get(topic_id, {})
        attempts = sum(cells.values())
        accuracy: float | None = None
        index: float | None = None
        if attempts:
            accuracy = sum(n for (_, ok), n in cells.items() if ok) / attempts
            index = sum(CONFIDENCE_INDEX[c] * n for (c, _), n in cells.items()) / attempts
        insights.append(
            TopicInsight(
                topic_id=topic_id, topic_name=topic_name, attempts=attempts,
                accuracy=accuracy, confidence_index=index,
                assessment=assess(accuracy, index),
            )
        )
    return insights


async def _blind_spots(db: AsyncSession, user_id: int, since: datetime) -> list[BlindSpot]:
    count = func.count()
    last_at = func.max(Attempt.at)
    question_ids = func.array_agg(func.distinct(Attempt.question_id))
    rows = await db.execute(
        select(
            Concept.id, Concept.title, Concept.topic_id, Topic.name,
            count, last_at, func.avg(Attempt.confidence), question_ids,
        )
        .select_from(Attempt)
        .join(Question, Question.id == Attempt.question_id)
        .join(Concept, Concept.id == Question.concept_id)
        .join(Topic, Topic.id == Concept.topic_id)
        .where(
            Attempt.user_id == user_id,
            Attempt.at >= since,
            Attempt.confidence >= BLIND_SPOT_MIN_CONFIDENCE,
            Attempt.correct.is_(False),
            Question.status == "published",
        )
        .group_by(Concept.id, Concept.title, Concept.topic_id, Topic.name)
        .order_by(count.desc(), last_at.desc(), Concept.id)
    )
    return [
        BlindSpot(
            concept_id=concept_id,
            concept_title=concept_title,
            topic_id=topic_id,
            topic_name=topic_name,
            count=total,
            last_at=last,
            avg_confidence=float(average),
            question_ids=sorted(ids),
        )
        for concept_id, concept_title, topic_id, topic_name, total, last, average, ids in rows
    ]


async def knowledge(db: AsyncSession, *, user_id: int, now: datetime) -> KnowledgeReport:
    since = now - timedelta(days=INSIGHTS_WINDOW_DAYS)
    return KnowledgeReport(
        window_days=INSIGHTS_WINDOW_DAYS,
        topics=await _topic_insights(db, user_id, since),
        blind_spots=await _blind_spots(db, user_id, since),
    )
```

- [ ] **Step 4: Sửa `backend/app/user/insights.py`** — `BlindSpotOut`:

```python
class BlindSpotOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    concept_id: int
    concept_title: str
    topic_id: int
    topic_name: str
    count: int
    last_at: datetime
    avg_confidence: float
    question_ids: list[int]
```

- [ ] **Step 5: Gắn router** — `backend/app/main.py`: `from app.user.insights import router as user_insights_router`; include.

- [ ] **Step 6: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_insights.py -q`
Expected: PASS.

- [ ] **Step 7: Sinh lại OpenAPI**

Run: `make openapi && pnpm --dir web run gen:api`

- [ ] **Step 8: Commit**

```bash
git add backend/app/insights.py backend/app/user/insights.py backend/app/main.py \
  backend/tests/test_insights.py docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(insights): group blind spots by concept"
```

---

### Task 11: Candidate/pipeline tạm, commit tạo concept, CLI, gắn lại runner và đủ router

**Files:**
- Modify: `backend/app/admin/candidates.py`, `backend/app/generation.py`, `backend/app/llm.py`, `backend/app/cli.py`, `backend/app/main.py` (đủ router + `GenerationRunner`/embedder/llm như cũ)
- Test: `backend/tests/test_candidates_api.py`, `test_candidate_model.py`, `test_generation.py`, `test_generation_runner.py`, `test_pipeline_models.py`, `test_jobs_api.py`, `test_llm.py`, `test_cli.py` (cập nhật)

**Interfaces:**
- Consumes: `legacy_format`, `parse_content`, `content_key`, `content_hash`, `question_title`, `default_mastery`; `Question`, `Concept`, `QuestionOut`/`question_out`; `find_matches(format=…)`.
- Produces:
  - `generation_candidates.kind` giữ nguyên; content câu `question` vẫn chứa `"type"`.
  - Commit cũ (`items[]`): mỗi candidate được commit tạo **một concept** (`title = question_title(format, content)`, `summary=""`), `Question.format = legacy_format(kind, content)`, `mastery_level = default_mastery(format)`; content câu lưu đã bỏ `type`; trùng hash (topic, content_hash) thì không để lại concept rỗng; idempotent.
  - `CommitOut {saved, skipped, items: list[QuestionOut]}`; `SkippedOut {candidate_id, reason, question_id?}`; `SimilarOut {question_id, … format}`.
  - `app/main.py`: đủ router (auth, admin users/sources/jobs/candidates/overview/topics/questions/concepts/exams, user topics/study/exams/library/insights) và runner sinh nội dung như trước bước 3 (`app.state.embedder`, `GenerationRunner(...)`).
  - `cli backfill-embeddings` chạy trên `Question`.

- [ ] **Step 1: Viết lại `backend/tests/test_candidates_api.py`** (cập nhật theo `Question`/`Concept`):

```python
from sqlalchemy import select

from app.clock import utcnow
from app.models import Concept, GenerationCandidate, GenerationJob, Question
from tests.conftest import login

QUESTION = {
    "type": "mcq",
    "prompt": "2 + 2 bằng mấy?",
    "options": ["3", "4", "5"],
    "answer": "4",
    "explanation": "Số học cơ bản.",
}


async def _seed_job(app, make_topic, make_source, make_job, *, status="succeeded"):
    topic = await make_topic("Tài chính")
    source = await make_source()
    job = await make_job(
        source_id=source.id, topic_id=topic.id,
        params={"kind": "question", "levels": [{"level": "easy", "count": 1}]},
    )
    async with app.state.sessionmaker() as session:
        stored = await session.get(GenerationJob, job.id)
        assert stored is not None
        stored.status = status
        stored.finished_at = utcnow() if status == "succeeded" else None
        session.add(
            GenerationCandidate(
                job_id=stored.id, level="easy", kind="question", content=QUESTION,
                content_key="2 + 2 bằng mấy?", content_hash="seed-hash",
            )
        )
        await session.commit()
    return job, topic


async def _candidate(client, job_id):
    response = await client.get(f"/api/admin/jobs/{job_id}/candidates")
    assert response.status_code == 200
    return response.json()[0]


async def _questions(app):
    async with app.state.sessionmaker() as session:
        return list((await session.execute(select(Question))).scalars())


async def _concepts(app):
    async with app.state.sessionmaker() as session:
        return list((await session.execute(select(Concept))).scalars())


async def test_list_candidates_and_job_fields(admin_client, app, make_topic, make_source, make_job):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidates = (await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")).json()
    assert candidates[0]["similar"] is not None and candidates[0]["kind"] == "question"
    detail = (await admin_client.get(f"/api/admin/jobs/{job.id}")).json()
    assert detail["candidate_count"] == 1 and detail["finished_at"] is not None


async def test_patch_candidate_recomputes_key_and_hash_by_format(
    admin_client, app, make_topic, make_source, make_job
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    edited = {**QUESTION, "prompt": "  2   +  2  bằng mấy?"}
    patched = await admin_client.patch(
        f"/api/admin/jobs/{job.id}/candidates/{candidate['id']}",
        json={"content": edited, "level": "hard"},
    )
    assert patched.status_code == 200
    body = patched.json()
    assert body["level"] == "hard"
    assert body["content"]["type"] == "mcq"
    from app.content import content_hash, parse_content

    parsed = parse_content("mcq", edited)
    assert body["content_hash"] == content_hash("mcq", parsed)
    assert body["similar"] == [] or isinstance(body["similar"], list)


async def test_commit_creates_one_concept_per_candidate_and_is_idempotent(
    admin_client, app, make_topic, make_source, make_job
):
    job, topic = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    payload = {"publish": False, "items": [{"candidate_id": candidate["id"], "include": True}]}
    first = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert first.status_code == 200 and first.json()["saved"] == 1
    created = first.json()["items"][0]
    assert created["format"] == "mcq" and created["mastery_level"] == 2
    assert created["concept_title"] == "2 + 2 bằng mấy?"
    assert "type" not in created["content"] and created["status"] == "draft"
    second = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert second.status_code == 200 and second.json()["saved"] == 0
    questions = await _questions(app)
    concepts = await _concepts(app)
    assert len(questions) == 1 and len(concepts) == 1
    assert questions[0].concept_id == concepts[0].id and concepts[0].topic_id == topic.id


async def test_commit_can_publish_directly(admin_client, app, make_topic, make_source, make_job):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={"publish": True, "items": [{"candidate_id": candidate["id"], "include": True}]},
    )
    assert response.status_code == 200
    assert response.json()["items"][0]["status"] == "published"


async def test_commit_skips_exact_duplicate_without_leaving_an_empty_concept(
    admin_client, app, make_topic, make_source, make_job, make_question
):
    job, topic = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    seeded = await make_question(
        topic.id, format="mcq", status="published",
        content={k: v for k, v in QUESTION.items() if k != "type"},
    )
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={"publish": False, "items": [{"candidate_id": candidate["id"], "include": True}]},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["saved"] == 0
    assert body["skipped"][0]["reason"] == "duplicate"
    assert body["skipped"][0]["question_id"] == seeded.id
    assert len(await _questions(app)) == 1
    assert len(await _concepts(app)) == 1


async def test_cross_topic_duplicate_needs_force(
    admin_client, app, make_topic, make_source, make_job, make_question
):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    other = await make_topic("Đầu tư")
    await make_question(
        other.id, format="mcq", status="published",
        content={k: v for k, v in QUESTION.items() if k != "type"},
    )
    payload = {"publish": False, "items": [{"candidate_id": candidate["id"], "include": True}]}
    blocked = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)
    assert blocked.status_code == 422
    assert blocked.json()["detail"]["matches"][0]["format"] == "mcq"
    forced = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={"publish": False, "items": [{"candidate_id": candidate["id"], "include": True, "force": True}]},
    )
    assert forced.status_code == 200 and forced.json()["saved"] == 1


async def test_commit_requires_a_finished_job(admin_client, app, make_topic, make_source, make_job):
    job, _ = await _seed_job(app, make_topic, make_source, make_job, status="running")
    candidate = await _candidate(admin_client, job.id)
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={"publish": False, "items": [{"candidate_id": candidate["id"], "include": True}]},
    )
    assert response.status_code == 409


async def test_flashcard_candidate_commits_with_default_mastery_one(
    app, admin_client, make_topic, make_source, make_job
):
    topic = await make_topic("Từ vựng")
    source = await make_source()
    job = await make_job(
        source_id=source.id, topic_id=topic.id,
        params={"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    )
    async with app.state.sessionmaker() as session:
        stored = await session.get(GenerationJob, job.id)
        stored.status = "succeeded"
        stored.finished_at = utcnow()
        session.add(
            GenerationCandidate(
                job_id=stored.id, level="easy", kind="flashcard",
                content={"front": "lãi kép", "back": "lãi cộng dồn"},
                content_key="lãi kép", content_hash="flash-hash",
            )
        )
        await session.commit()
    candidate = (await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")).json()[0]
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={"publish": False, "items": [{"candidate_id": candidate["id"], "include": True}]},
    )
    assert response.status_code == 200 and response.json()["saved"] == 1
    item = response.json()["items"][0]
    assert item["format"] == "flashcard" and item["mastery_level"] == 1
    assert item["concept_title"] == "lãi kép"


async def test_discarding_and_missing_candidates_are_reported(admin_client, app, make_topic, make_source, make_job):
    job, _ = await _seed_job(app, make_topic, make_source, make_job)
    candidate = await _candidate(admin_client, job.id)
    discarded = await admin_client.delete(f"/api/admin/jobs/{job.id}/candidates/{candidate['id']}")
    assert discarded.status_code == 204
    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json={"publish": False, "items": [
            {"candidate_id": candidate["id"], "include": True},
            {"candidate_id": 9999, "include": True},
        ]},
    )
    body = response.json()
    assert body["saved"] == 0
    assert [s["reason"] for s in body["skipped"]] == ["missing", "missing"]
```

- [ ] **Step 2: Cập nhật các test pipeline** — đổi tên cơ học `Item`→`Question`, `make_item`→`make_question`, `items`→`questions` (giữ `make_question(..., format=...)` vì fixture mặc định flashcard):
  - `backend/tests/test_generation.py`: import `Question`; `_items` → `_questions` dùng `select(Question)`; hai `make_item(...)` → `make_question(...)`; thêm test:

```python
async def test_question_candidates_keep_type_for_step_4(app, make_topic, make_source, make_job):
    from app.llm import validate_response

    data = {"items": [{"level": "easy", "content": QUESTION}]}
    accepted = validate_response("question", data, {"easy": 1})
    assert accepted[0]["content"]["type"] == "mcq"
    assert "type" not in accepted[0]["content"]["options"]
```

  - `backend/tests/test_generation_runner.py`: import `Question` thay `Item`; `select(Question)`.
  - `backend/tests/test_pipeline_models.py`: `make_item` → `make_question`.
  - `backend/tests/test_candidate_model.py`: không đổi (candidate model giữ `kind`).
  - `backend/tests/test_llm.py`: thêm:

```python
def test_question_candidate_keeps_type_in_stored_content():
    data = batch({
        "level": "easy",
        "content": {
            "type": "true_false", "prompt": "Trời xanh?", "options": ["Đúng", "Sai"],
            "answer": "Đúng", "explanation": "",
        },
    })
    [entry] = validate_response("question", data, COUNTS)
    assert entry["content"]["type"] == "true_false"
    with pytest.raises(LlmOutputError):
        validate_response("question", batch({
            "level": "easy",
            "content": {"type": "true_false", "prompt": "p", "options": ["a"], "answer": "a"},
        }), COUNTS)
```

  - `backend/tests/test_cli.py`: giữ nguyên (các test hiện chỉ test `create-admin`; `backfill-embeddings` giữ chữ ký cũ).

- [ ] **Step 3: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_candidates_api.py tests/test_generation.py tests/test_llm.py -q`
Expected: FAIL (candidates/generation/llm còn `Item`, content_key cũ).

- [ ] **Step 4: Sửa `backend/app/llm.py`** — import `legacy_format`:

```python
from app.content import legacy_format, parse_content
```

và trong `validate_response` thay khối `try: parsed = parse_content(kind, content)`:

```python
        try:
            format_ = legacy_format(kind, content)
            parsed = parse_content(format_, content)
        except (ValidationError, ValueError) as exc:
            message = exc.errors()[0]["msg"] if isinstance(exc, ValidationError) else str(exc)
            errors.append(f"items[{index}].content sai schema: {message}")
            continue
        if seen[level] >= counts[level]:
            continue
        seen[level] += 1
        stored = parsed.model_dump()
        if kind == "question":
            stored["type"] = content.get("type", "mcq")
        accepted.append({"level": level, "content": stored})
```

(`build_messages`, `generate_chunk` giữ nguyên; bước 4 thay schema nhóm.)

- [ ] **Step 5: Sửa `backend/app/generation.py`** — import `content_hash, content_key, legacy_format, parse_content`; `_insert_candidate`:

```python
async def _insert_candidate(
    session: AsyncSession,
    *,
    job_id: int,
    kind: str,
    level: str,
    content: dict[str, object],
) -> bool:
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
            content_key=content_key(format_, parsed),
            content_hash=content_hash(format_, parsed),
        )
        .on_conflict_do_nothing(index_elements=["job_id", "content_hash"])
        .returning(GenerationCandidate.id)
    )
    return (await session.execute(statement)).scalar_one_or_none() is not None
```

và trong `annotate_candidates`:

```python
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
```

- [ ] **Step 6: Sửa `backend/app/admin/candidates.py`**:
  - Đổi import:

```python
from app.admin.questions import QuestionOut, question_out
...
from app.content import (
    Format, Level, content_hash, legacy_format, default_mastery,
    parse_content, question_title,
)
from app.content import content_key as build_content_key
from app.models import Concept, GenerationCandidate, GenerationJob, Question
```

  - `SimilarOut`: `question_id: int`, `format: str` thay `item_id`, `kind`; `SkippedOut`: `question_id: int | None = None` thay `item_id`; `CommitOut.items: list[QuestionOut]`.
  - `_annotate` đổi `kind=candidate.kind` → `format=legacy_format(candidate.kind, candidate.content)`.
  - `_validated` giữ nguyên tham số format (dùng `parse_content(format_, raw)`).
  - `patch_candidate` khối content:

```python
    if body.content is not None:
        format_ = legacy_format(candidate.kind, body.content)
        parsed = _validated(format_, body.content)
        stored = parsed.model_dump()
        if candidate.kind == "question":
            stored["type"] = body.content.get("type", "mcq")
        candidate.content = stored
        candidate.content_key = build_content_key(format_, parsed)
        candidate.content_hash = content_hash(format_, parsed)
        candidate.embedding = await _embedding_or_none(request, [candidate.content_key])
```

  - `commit`: thay thân vòng lặp từ `parsed = _validated(candidate.kind, ...)` tới hết bằng:

```python
        raw_content = entry.content or candidate.content
        format_ = legacy_format(candidate.kind, raw_content)
        parsed = _validated(format_, raw_content)
        level = entry.level or candidate.level
        key = build_content_key(format_, parsed)
        digest = content_hash(format_, parsed)
        vector = candidate.embedding
        if entry.content is not None:
            vector = await _embedding_or_none(request, [key])

        matches = await find_matches(
            db,
            format=format_,
            topic_id=job.topic_id,
            key=key,
            content_hash_value=digest,
            embedding=vector,
            settings=settings,
        )
        blocking = [match for match in matches if match.blocking]
        if blocking:
            candidate.status = "discarded"
            skipped.append(
                SkippedOut(
                    candidate_id=candidate.id,
                    reason="duplicate",
                    question_id=blocking[0].question_id,
                )
            )
            continue
        warnings = [match for match in matches if not match.blocking]
        if warnings and not entry.force:
            raise HTTPException(
                status_code=422,
                detail={
                    "message": "Similar questions found",
                    "candidate_id": candidate.id,
                    "matches": [match.as_dict() for match in warnings],
                },
            )

        concept_title = question_title(format_, parsed.model_dump())
        concept = Concept(topic_id=job.topic_id, title=concept_title, summary="")
        db.add(concept)
        await db.flush()
        statement = (
            pg_insert(Question)
            .values(
                topic_id=job.topic_id,
                concept_id=concept.id,
                format=format_,
                mastery_level=default_mastery(format_),
                level=level,
                content=parsed.model_dump(),
                status="published" if body.publish else "draft",
                source_id=job.source_id,
                content_hash=digest,
                content_key=key,
                embedding=vector,
            )
            .on_conflict_do_nothing(index_elements=["topic_id", "content_hash"])
            .returning(Question)
        )
        question = (await db.execute(statement)).scalar_one_or_none()
        if question is None:
            # Exact duplicate inside the topic: drop the concept we just made.
            await db.delete(concept)
            candidate.status = "discarded"
            skipped.append(SkippedOut(candidate_id=candidate.id, reason="duplicate"))
            continue
        candidate.status = "saved"
        saved += 1
        created.append((question, concept_title))
```

  - cuối `commit`:

```python
    job.reviewed_at = job.reviewed_at or utcnow()
    await db.commit()
    return CommitOut(
        saved=saved,
        skipped=skipped,
        items=[question_out(question, title) for question, title in created],
    )
```

  - khai báo `created: list[tuple[Question, str]] = []`.

- [ ] **Step 7: Sửa `backend/app/cli.py`** — `from app.models import Question`; `select(Question).where(Question.embedding.is_(None))`; biến `questions`, embed `[q.content_key for q in batch]`; print `Đã tính embedding cho {len(questions)} câu`.

- [ ] **Step 8: Khôi phục đủ router + runner trong `backend/app/main.py`**:

```python
from app.admin.candidates import router as admin_candidates_router
from app.admin.concepts import router as admin_concepts_router
from app.admin.exams import router as admin_exams_router
from app.admin.jobs import router as admin_jobs_router
from app.admin.overview import router as admin_overview_router
from app.admin.questions import router as admin_questions_router
from app.admin.sources import router as admin_sources_router
from app.admin.topics import router as admin_topics_router
from app.admin.users import router as admin_users_router
from app.auth.deps import require_origin
from app.auth.router import router as auth_router
from app.config import Settings
from app.db import get_db, make_engine, make_sessionmaker
from app.embeddings import OpenAiEmbeddings
from app.generation_runner import GenerationRunner
from app.llm import OpenAiJsonLlm
from app.user.exams import router as user_exams_router
from app.user.insights import router as user_insights_router
from app.user.library import router as user_library_router
from app.user.study import router as user_study_router
from app.user.topics import router as user_topics_router
```

```python
    engine = make_engine(settings.database_url)
    sessionmaker = make_sessionmaker(engine)
    embedder = OpenAiEmbeddings(settings) if settings.embedding_model else None
    runner = GenerationRunner(
        engine=engine,
        sessionmaker=sessionmaker,
        settings=settings,
        llm=OpenAiJsonLlm(settings),
        embedder=embedder,
    )

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        if settings.generation_enabled and not await runner.start():
            log.info("Another api instance owns the generation runner lock")
        yield
        await runner.stop()
        await engine.dispose()
```

```python
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessionmaker = sessionmaker
    app.state.embedder = embedder
...
    app.include_router(auth_router)
    app.include_router(admin_users_router)
    app.include_router(admin_sources_router)
    app.include_router(admin_jobs_router)
    app.include_router(admin_candidates_router)
    app.include_router(admin_overview_router)
    app.include_router(admin_topics_router)
    app.include_router(admin_concepts_router)
    app.include_router(admin_questions_router)
    app.include_router(admin_exams_router)
    app.include_router(user_topics_router)
    app.include_router(user_study_router)
    app.include_router(user_insights_router)
    app.include_router(user_exams_router)
    app.include_router(user_library_router)
```

- [ ] **Step 9: Chạy toàn bộ backend**

Run: `make check-backend && cd backend && uv run pytest -q`
Expected: PASS toàn bộ (ruff, mypy, pytest). Sửa các tham chiếu cũ còn sót (`make_item`, `Item`, `ReviewLog`, `item_id`, `kind` trong test) nếu có.

- [ ] **Step 10: Sinh lại OpenAPI cho đủ route**

Run: `make openapi && pnpm --dir web run gen:api`
Expected: `openapi.json` có đủ `/api/study/attempts`, `/api/admin/questions`, `/api/admin/concepts`, `/api/insights/knowledge`…; web typecheck sẽ còn đỏ vì các task UI chưa chạy.

- [ ] **Step 11: Commit**

```bash
git add backend/app/admin/candidates.py backend/app/generation.py backend/app/llm.py \
  backend/app/cli.py backend/app/main.py backend/tests/test_candidates_api.py \
  backend/tests/test_generation.py backend/tests/test_generation_runner.py \
  backend/tests/test_pipeline_models.py backend/tests/test_llm.py \
  docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(pipeline): commit candidates into per-candidate concepts and restore full app wiring"
```

---

### Task 12: Web API layer — types, endpoints, check-contract, lib thuần + tests

**Files:**
- Modify: `web/src/api/types.ts`, `web/src/api/endpoints.ts`, `web/scripts/check-contract.mjs`
- Create: `web/src/lib/questionForm.ts`, `web/src/lib/questionForm.test.ts`, `web/src/lib/questionText.ts`, `web/src/lib/questionText.test.ts`, `web/src/lib/mastery.ts`, `web/src/lib/mastery.test.ts`
- Modify: `web/src/lib/status.ts`, `web/src/lib/status.test.ts`, `web/src/lib/queue.test.ts`, `web/src/lib/exam.ts`, `web/src/lib/exam.test.ts`
- Delete: `web/src/lib/itemForm.ts`, `web/src/lib/itemForm.test.ts`, `web/src/lib/itemText.ts`, `web/src/lib/itemText.test.ts`

**Interfaces:**
- Consumes: OpenAPI đã sinh lại ở Task 11 (`/api/study/attempts`, `/api/study/attempts/{attempt_id}/grade`, `/api/study/questions/{question_id}/reveal`, `/api/admin/questions...`, `/api/admin/concepts...`, `/api/attempts/{attempt_id}/answers/{question_id}`).
- Produces (Task 13–15 dùng):
  - `StudyAttemptIn = Body<"/api/study/attempts","post">`; `Grade = NonNullable<StudyAttemptIn["grade"]>`; `Confidence = StudyAttemptIn["confidence"]`; `ReviewSource = StudyAttemptIn["context"]`; `StudyAttempt = Res<"/api/study/attempts","post">`; `StudyEvaluation = NonNullable<StudyAttempt["evaluation"]>`; `Reveal = Res<"/api/study/questions/{question_id}/reveal","post">`; `AdminQuestion = Res<"/api/admin/questions","get">[number]`; `AdminConcept = Res<"/api/admin/concepts","get">[number]`; `DuplicateResult = Res<"/api/admin/questions/check-duplicate","post">`; `DuplicateMatch {question_id, topic_id, topic_name, level, format, title, status, similarity, source, same_topic, blocking}`.
  - `userApi.reveal(questionId)`, `userApi.recordAttempt(body)`, `userApi.confirmGrade(attemptId, body)`, `userApi.saveAnswer(attemptId, questionId, answer)`.
  - `adminApi.questions/question/checkDuplicate/createQuestion/patchQuestion/publishQuestion/archiveQuestion`, `concepts/concept/createConcept/patchConcept/deleteConcept/mergeConcepts`; `qk.admin.questions(query)`, `qk.admin.questionsAll`, `qk.admin.concepts(query)`, `qk.admin.conceptsAll`.
  - `lib/questionForm.ts`: `Format`, `FORMATS`, `FormErrors`, `emptyContent(format)`, `defaultMastery(format)`, `legacyFormat(kind, content)`, `removeOption(options, answer, index)`, `validateContent(format, content) -> FormErrors`.
  - `lib/questionText.ts`: `questionTitle(question)`, `questionSummary(question)`.
  - `lib/mastery.ts`: `MASTERY_LEVELS = [1,2,3,4] as const`, `MasteryLevel`, `masteryLabel(level)`.
  - `lib/status.ts`: `formatLabel(format)` thay `kindLabel`.

- [ ] **Step 1: Viết test lib thất bại** — tạo `web/src/lib/questionForm.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  FORMATS,
  defaultMastery,
  emptyContent,
  legacyFormat,
  removeOption,
  validateContent,
} from "./questionForm";

const mcq = { prompt: "2 + 2?", options: ["3", "4", "5"], answer: "4", explanation: "" };

describe("formats", () => {
  it("lists the six formats in spec order with default mastery", () => {
    expect(FORMATS).toEqual(["flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario"]);
    expect(FORMATS.map(defaultMastery)).toEqual([1, 1, 2, 2, 3, 4]);
  });
  it("builds an empty valid shape per format", () => {
    expect(Object.keys(emptyContent("flashcard"))).toEqual(["front", "back"]);
    expect(emptyContent("short_answer")).toMatchObject({ key_points: [""], explanation: "" });
    expect(emptyContent("scenario")).toMatchObject({ tradeoffs: [], key_points: [""] });
  });
  it("maps legacy kinds and content.type to a format", () => {
    expect(legacyFormat("flashcard", {})).toBe("flashcard");
    expect(legacyFormat("vocab", {})).toBe("vocab");
    expect(legacyFormat("question", { type: "true_false" })).toBe("true_false");
    expect(legacyFormat("question", { type: "mcq" })).toBe("mcq");
  });
});

describe("removeOption", () => {
  it("keeps a valid answer when another option is removed", () => {
    expect(removeOption(mcq.options, mcq.answer, 0)).toEqual({ options: ["4", "5"], answer: "4" });
  });
  it("moves the answer to the first survivor when the answer is removed", () => {
    expect(removeOption(mcq.options, mcq.answer, 1)).toEqual({ options: ["3", "5"], answer: "3" });
  });
  it("clears the answer when fewer than two options remain", () => {
    expect(removeOption(["3", "4"], "4", 0)).toEqual({ options: ["4"], answer: "" });
  });
});

describe("validateContent", () => {
  it("accepts well-formed content of every format", () => {
    expect(validateContent("flashcard", { front: "a", back: "b" })).toEqual({});
    expect(validateContent("vocab", { word: "w", part_of_speech: "n", meaning: "m", ipa: "", examples: [] })).toEqual({});
    expect(validateContent("mcq", mcq)).toEqual({});
    expect(validateContent("true_false", { prompt: "p", options: ["Đúng", "Sai"], answer: "Đúng", explanation: "" })).toEqual({});
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: ["ý"], explanation: "" })).toEqual({});
    expect(validateContent("scenario", { situation: "s", prompt: "p", reference_answer: "a", key_points: ["ý"], tradeoffs: [], explanation: "" })).toEqual({});
  });
  it("rejects empty prompts, duplicate options and an answer outside options", () => {
    expect(Object.keys(validateContent("mcq", { ...mcq, prompt: " ", options: ["4", "4"], answer: "5" })).sort()).toEqual(
      ["answer", "options", "prompt"],
    );
  });
  it("requires exactly two options for true/false and still allows up to eight for mcq", () => {
    expect(validateContent("true_false", { prompt: "p", options: ["a", "b", "c"], answer: "a" }).options).toBeTruthy();
    expect(validateContent("mcq", { ...mcq, options: ["a", "b", "c"], answer: "a" })).toEqual({});
    expect(validateContent("mcq", { ...mcq, options: ["a"], answer: "a" }).options).toBeTruthy();
  });
  it("requires 1..10 non-blank key points of at most 500 chars", () => {
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: [], explanation: "" }).key_points).toBeTruthy();
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: ["  "], explanation: "" }).key_points).toBeTruthy();
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: ["x".repeat(501)], explanation: "" }).key_points).toBeTruthy();
    expect(validateContent("short_answer", { prompt: "p", reference_answer: "a", key_points: Array.from({ length: 11 }, (_, i) => `ý ${i}`), explanation: "" }).key_points).toBeTruthy();
  });
  it("requires situation for scenario and limits tradeoffs to ten", () => {
    const base = { prompt: "p", reference_answer: "a", key_points: ["ý"], tradeoffs: [], explanation: "" };
    expect(validateContent("scenario", { ...base, situation: " " }).situation).toBeTruthy();
    expect(validateContent("scenario", { ...base, situation: "s", tradeoffs: Array.from({ length: 11 }, (_, i) => `đ ${i}`) }).tradeoffs).toBeTruthy();
  });
  it("requires word, part of speech and meaning for vocab; front and back for flashcard", () => {
    expect(Object.keys(validateContent("vocab", { word: " ", part_of_speech: "", meaning: "", ipa: "", examples: [] })).sort()).toEqual(
      ["meaning", "part_of_speech", "word"],
    );
    expect(Object.keys(validateContent("flashcard", { front: "a", back: " " }))).toEqual(["back"]);
  });
});
```

tạo `web/src/lib/questionText.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { questionSummary, questionTitle } from "./questionText";

const mcq = { format: "mcq", content: { prompt: "2 + 2 bằng mấy?", options: ["3", "4"], answer: "4", explanation: "Bốn" } };
const flash = { format: "flashcard", content: { front: "Thủ đô Pháp", back: "Paris" } };
const vocab = { format: "vocab", content: { word: "resilient", part_of_speech: "adjective", meaning: "kiên cường" } };
const open = { format: "short_answer", content: { prompt: "Vì sao?", key_points: ["a", "b"], reference_answer: "r" } };
const scenario = { format: "scenario", content: { situation: "s", prompt: "Làm gì?", key_points: ["a"], tradeoffs: ["x"], reference_answer: "r" } };

describe("questionTitle", () => {
  it("uses prompt, front or word + part of speech by format", () => {
    expect(questionTitle(mcq)).toBe("2 + 2 bằng mấy?");
    expect(questionTitle(flash)).toBe("Thủ đô Pháp");
    expect(questionTitle(vocab)).toBe("resilient (adjective)");
    expect(questionTitle(open)).toBe("Vì sao?");
    expect(questionTitle(scenario)).toBe("Làm gì?");
  });
});

describe("questionSummary", () => {
  it("summarises options/answer, meaning, ref answer or back", () => {
    expect(questionSummary(mcq)).toBe("2 lựa chọn · đáp án: 4");
    expect(questionSummary(flash)).toBe("Paris");
    expect(questionSummary(vocab)).toBe("kiên cường");
    expect(questionSummary(open)).toBe("2 ý · đáp án tham chiếu: r");
    expect(questionSummary(scenario)).toBe("1 ý · 1 đánh đổi");
  });
});
```

tạo `web/src/lib/mastery.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { MASTERY_LEVELS, masteryLabel } from "./mastery";

describe("mastery", () => {
  it("offers levels 1..4 with Vietnamese labels", () => {
    expect(MASTERY_LEVELS).toEqual([1, 2, 3, 4]);
    expect(MASTERY_LEVELS.map(masteryLabel)).toEqual([
      "1 · Nhận biết", "2 · Nhớ lại", "3 · Hiểu bản chất", "4 · Vận dụng",
    ]);
  });
});
```

cập nhật `web/src/lib/status.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { formatLabel, levelBadge, statusBadge } from "./status";

describe("badges", () => {
  it("maps statuses and levels", () => {
    expect(statusBadge("draft").tone).toBe("warn");
    expect(statusBadge("published").tone).toBe("ok");
    expect(levelBadge("expert").label).toBe("expert");
  });
  it("labels every format", () => {
    expect(["flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario"].map(formatLabel)).toEqual([
      "Flashcard", "Từ vựng", "Trắc nghiệm", "Đúng / Sai", "Tự luận", "Tình huống",
    ]);
  });
});
```

cập nhật fixture trong `web/src/lib/queue.test.ts`: `card()` thêm các field mới và dùng `question_id`:

```ts
function card(question_id: number, is_new: boolean, due_at: string | null, topic: [number, string] = [1, "Toán"]) {
  return {
    question_id, concept_id: 1, concept_title: "Khái niệm", topic_id: topic[0], topic_name: topic[1],
    format: "flashcard" as const, mastery_level: 1, level: "easy", content: {}, is_new, due_at, reason: "due",
  };
}
```
(và mọi `.item_id` trong test đổi thành `.question_id`).

cập nhật `web/src/lib/exam.test.ts`: fixture `item(question_id: number, …)` thay `item_id`; `.item_id` → `.question_id`.

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `pnpm --dir web exec vitest run src/lib/questionForm.test.ts src/lib/questionText.test.ts src/lib/mastery.test.ts`
Expected: FAIL, không resolve được module mới.

- [ ] **Step 3: Cập nhật `web/src/api/types.ts`**

```ts
export type StudyAttemptIn = Body<"/api/study/attempts", "post">;
export type StudyAttempt = Res<"/api/study/attempts", "post">;
export type StudyEvaluation = NonNullable<StudyAttempt["evaluation"]>;
export type Reveal = Res<"/api/study/questions/{question_id}/reveal", "post">;
export type Grade = NonNullable<StudyAttemptIn["grade"]>;
export type Confidence = StudyAttemptIn["confidence"];
export type ReviewSource = StudyAttemptIn["context"];
...
export type AdminQuestion = Res<"/api/admin/questions", "get">[number];
export type AdminConcept = Res<"/api/admin/concepts", "get">[number];
export type DuplicateResult = Res<"/api/admin/questions/check-duplicate", "post">;
export interface DuplicateMatch {
  question_id: number;
  topic_id: number;
  topic_name: string;
  level: string;
  format: string;
  title: string;
  status: string;
  similarity: number;
  source: string;
  same_topic: boolean;
  blocking: boolean;
}
```
(xoá `AdminItem`, `ReviewSource` cũ; giữ các type exam/attempt summary/job/candidate; `Grade`/`Confidence` không còn lấy từ `/api/review/answer`.)

- [ ] **Step 4: Cập nhật `web/src/api/endpoints.ts`** — imports đổi `AdminItem`→`AdminConcept, AdminQuestion, StudyAttempt, StudyAttemptIn, Reveal`; `qk`:

```ts
  admin: {
    users: ["admin", "users"] as const,
    topics: ["admin", "topics"] as const,
    questions: (query: object) => ["admin", "questions", query] as const,
    questionsAll: ["admin", "questions"] as const,
    concepts: (query: object) => ["admin", "concepts", query] as const,
    conceptsAll: ["admin", "concepts"] as const,
    exams: ["admin", "exams"] as const,
    sources: ["admin", "sources"] as const,
    jobs: ["admin", "jobs"] as const,
    insights: ["insights"] as const,
  },
```
(không đổi `insights` nếu bước 2 đặt tên khác — giữ nguyên key bước 2 đã thêm.)

`userApi` bỏ `answer`, thêm:

```ts
  reveal: (questionId: number) =>
    api.post<Reveal>(`/api/study/questions/${questionId}/reveal`),
  recordAttempt: (body: StudyAttemptIn) =>
    api.post<StudyAttempt>("/api/study/attempts", body),
  confirmGrade: (
    attemptId: number,
    body: Body<"/api/study/attempts/{attempt_id}/grade", "post">,
  ) => api.post<StudyAttempt>(`/api/study/attempts/${attemptId}/grade`, body),
  saveAnswer: (attemptId: number, questionId: number, answer: string) =>
    api.put<void>(`/api/attempts/${attemptId}/answers/${questionId}`, { answer }),
```
`adminApi` thay khối items bằng:

```ts
  questions: (query: Query<"/api/admin/questions">) =>
    api.get<AdminQuestion[]>("/api/admin/questions", query),
  question: (id: number) => api.get<AdminQuestion>(`/api/admin/questions/${id}`),
  checkDuplicate: (body: Body<"/api/admin/questions/check-duplicate", "post">) =>
    api.post<DuplicateResult>("/api/admin/questions/check-duplicate", body),
  createQuestion: (body: Body<"/api/admin/questions", "post">) =>
    api.post<AdminQuestion>("/api/admin/questions", body),
  patchQuestion: (id: number, body: Body<"/api/admin/questions/{question_id}", "patch">) =>
    api.patch<AdminQuestion>(`/api/admin/questions/${id}`, body),
  publishQuestion: (id: number) => api.post<AdminQuestion>(`/api/admin/questions/${id}/publish`),
  archiveQuestion: (id: number) => api.post<AdminQuestion>(`/api/admin/questions/${id}/archive`),

  concepts: (query: Query<"/api/admin/concepts"> = {}) =>
    api.get<AdminConcept[]>("/api/admin/concepts", query),
  concept: (id: number) => api.get<AdminConcept>(`/api/admin/concepts/${id}`),
  createConcept: (body: Body<"/api/admin/concepts", "post">) =>
    api.post<AdminConcept>("/api/admin/concepts", body),
  patchConcept: (id: number, body: Body<"/api/admin/concepts/{concept_id}", "patch">) =>
    api.patch<AdminConcept>(`/api/admin/concepts/${id}`, body),
  deleteConcept: (id: number) => api.delete(`/api/admin/concepts/${id}`),
  mergeConcepts: (body: Body<"/api/admin/concepts/merge", "post">) =>
    api.post<Res<"/api/admin/concepts/merge", "post">>("/api/admin/concepts/merge", body),
```

- [ ] **Step 5: Cập nhật `web/scripts/check-contract.mjs`** — trong `REQUIRED` bỏ các dòng `/api/admin/items*`, `/api/review/answer`; thêm:

```js
  "/api/admin/concepts": ["get", "post"],
  "/api/admin/concepts/merge": ["post"],
  "/api/admin/concepts/{concept_id}": ["get", "patch", "delete"],
  "/api/admin/questions": ["get", "post"],
  "/api/admin/questions/check-duplicate": ["post"],
  "/api/admin/questions/{question_id}": ["get", "patch"],
  "/api/admin/questions/{question_id}/publish": ["post"],
  "/api/admin/questions/{question_id}/archive": ["post"],
  "/api/study/questions/{question_id}/reveal": ["post"],
  "/api/study/attempts": ["post"],
  "/api/study/attempts/{attempt_id}/grade": ["post"],
```

và đổi dòng `"/api/attempts/{attempt_id}/answers/{item_id}": ["put"]` thành `"/api/attempts/{attempt_id}/answers/{question_id}": ["put"]`; giữ `"/api/insights/knowledge": ["get"]` của bước 2.

- [ ] **Step 6: Viết các lib mới**

`web/src/lib/questionForm.ts`:

```ts
export type Format = "flashcard" | "vocab" | "mcq" | "true_false" | "short_answer" | "scenario";
export const FORMATS: readonly Format[] = [
  "flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario",
];

export interface FormErrors {
  [field: string]: string;
}

const MASTERY: Record<Format, number> = {
  flashcard: 1, vocab: 1, mcq: 2, true_false: 2, short_answer: 3, scenario: 4,
};

function text(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function listOf(content: Record<string, unknown>, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.map((entry) => String(entry)) : [];
}

export function defaultMastery(format: Format): number {
  return MASTERY[format];
}

export function legacyFormat(kind: string, content: Record<string, unknown>): Format {
  if (kind === "flashcard" || kind === "vocab") return kind;
  return content["type"] === "true_false" ? "true_false" : "mcq";
}

export function emptyContent(format: Format): Record<string, unknown> {
  switch (format) {
    case "flashcard": return { front: "", back: "" };
    case "vocab": return { word: "", part_of_speech: "", meaning: "", ipa: "", examples: [] };
    case "mcq": case "true_false":
      return { prompt: "", options: ["", ""], answer: "", explanation: "" };
    case "short_answer":
      return { prompt: "", reference_answer: "", key_points: [""], explanation: "" };
    case "scenario":
      return { situation: "", prompt: "", reference_answer: "", key_points: [""], tradeoffs: [], explanation: "" };
  }
}

export function removeOption(
  options: readonly string[],
  answer: string,
  index: number,
): { options: string[]; answer: string } {
  const next = options.filter((_, position) => position !== index);
  if (next.length < 2) return { options: next, answer: "" };
  return { options: next, answer: answer === options[index] ? next[0]! : answer };
}

function checkPoints(points: string[], field: string, errors: FormErrors, min: number, max: number): void {
  if (points.length < min || points.length > max) {
    errors[field] = min === 0 ? `Tối đa ${max} ý.` : `Cần từ ${min} đến ${max} ý.`;
  } else if (points.some((point) => !point.trim())) {
    errors[field] = "Ý không được để trống.";
  } else if (points.some((point) => point.length > 500)) {
    errors[field] = "Mỗi ý tối đa 500 ký tự.";
  }
}

/** Client-side mirror of the server's content rules; never the only check. */
export function validateContent(format: Format, content: Record<string, unknown>): FormErrors {
  const errors: FormErrors = {};
  if (format === "flashcard") {
    if (!text(content, "front").trim()) errors.front = "Mặt trước không được để trống.";
    if (!text(content, "back").trim()) errors.back = "Mặt sau không được để trống.";
    return errors;
  }
  if (format === "vocab") {
    if (!text(content, "word").trim()) errors.word = "Từ không được để trống.";
    if (!text(content, "part_of_speech").trim()) errors.part_of_speech = "Từ loại không được để trống.";
    if (!text(content, "meaning").trim()) errors.meaning = "Nghĩa không được để trống.";
    return errors;
  }
  if (format === "mcq" || format === "true_false") {
    if (!text(content, "prompt").trim()) errors.prompt = "Câu hỏi không được để trống.";
    const options = listOf(content, "options");
    const answer = text(content, "answer");
    if (format === "true_false" && options.length !== 2) {
      errors.options = "Câu đúng/sai cần đúng 2 lựa chọn.";
    } else if (options.length < 2) {
      errors.options = "Cần ít nhất 2 lựa chọn.";
    } else if (options.length > 8) {
      errors.options = "Tối đa 8 lựa chọn.";
    } else if (options.some((option) => !option.trim())) {
      errors.options = "Lựa chọn không được để trống.";
    } else if (new Set(options).size !== options.length) {
      errors.options = "Các lựa chọn phải khác nhau.";
    }
    if (!answer.trim()) errors.answer = "Chọn một đáp án.";
    else if (!options.includes(answer)) errors.answer = "Đáp án phải thuộc danh sách lựa chọn.";
    return errors;
  }
  if (!text(content, "prompt").trim()) errors.prompt = "Câu hỏi không được để trống.";
  if (!text(content, "reference_answer").trim()) errors.reference_answer = "Đáp án tham chiếu không được để trống.";
  if (format === "scenario" && !text(content, "situation").trim()) {
    errors.situation = "Tình huống không được để trống.";
  }
  checkPoints(listOf(content, "key_points"), "key_points", errors, 1, 10);
  if (format === "scenario") checkPoints(listOf(content, "tradeoffs"), "tradeoffs", errors, 0, 10);
  return errors;
}
```

`web/src/lib/questionText.ts`:

```ts
interface QuestionLike {
  format: string;
  content: Record<string, unknown>;
}

function str(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function list(content: Record<string, unknown>, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export function questionTitle(question: QuestionLike): string {
  if (question.format === "vocab") {
    return `${str(question.content, "word")} (${str(question.content, "part_of_speech")})`;
  }
  if (question.format === "flashcard") return str(question.content, "front");
  return str(question.content, "prompt");
}

export function questionSummary(question: QuestionLike): string {
  const content = question.content;
  if (question.format === "mcq" || question.format === "true_false") {
    return `${list(content, "options").length} lựa chọn · đáp án: ${str(content, "answer")}`;
  }
  if (question.format === "vocab") return str(content, "meaning");
  if (question.format === "short_answer") {
    return `${list(content, "key_points").length} ý · đáp án tham chiếu: ${str(content, "reference_answer")}`;
  }
  if (question.format === "scenario") {
    return `${list(content, "key_points").length} ý · ${list(content, "tradeoffs").length} đánh đổi`;
  }
  return str(content, "back");
}
```

`web/src/lib/mastery.ts`:

```ts
export type MasteryLevel = 1 | 2 | 3 | 4;
export const MASTERY_LEVELS: readonly MasteryLevel[] = [1, 2, 3, 4];

export function masteryLabel(level: number): string {
  return (
    { 1: "1 · Nhận biết", 2: "2 · Nhớ lại", 3: "3 · Hiểu bản chất", 4: "4 · Vận dụng" } as Record<number, string>
  )[level] ?? String(level);
}
```
`web/src/lib/status.ts`: thay `kindLabel` bằng `formatLabel` với 6 nhãn trên.
`web/src/lib/exam.ts`: `item.item_id` → `item.question_id`.
Xoá 4 file `itemForm.ts`, `itemForm.test.ts`, `itemText.ts`, `itemText.test.ts`.

- [ ] **Step 7: Chạy test lib**

Run: `pnpm --dir web exec vitest run src/lib/questionForm.test.ts src/lib/questionText.test.ts src/lib/mastery.test.ts src/lib/status.test.ts src/lib/queue.test.ts src/lib/exam.test.ts && pnpm --dir web run check:contract`
Expected: PASS các lib test + `check-contract: ok`. `pnpm --dir web run typecheck` còn đỏ ở các component dùng `itemTitle`/`AdminItem`/`card.kind`… cho tới Task 13–15.

- [ ] **Step 8: Commit**

```bash
git add web/src/api/types.ts web/src/api/endpoints.ts web/scripts/check-contract.mjs \
  web/src/lib/questionForm.ts web/src/lib/questionForm.test.ts \
  web/src/lib/questionText.ts web/src/lib/questionText.test.ts \
  web/src/lib/mastery.ts web/src/lib/mastery.test.ts web/src/lib/status.ts \
  web/src/lib/status.test.ts web/src/lib/queue.test.ts web/src/lib/exam.ts \
  web/src/lib/exam.test.ts
git rm web/src/lib/itemForm.ts web/src/lib/itemForm.test.ts web/src/lib/itemText.ts web/src/lib/itemText.test.ts
git commit -m "feat(web): study/admin API types, six-format form and question text helpers"
```

---

### Task 13: Admin UI — `Question*`, trang Câu hỏi/Khái niệm, Users/Overview/Insights theo field mới

**Files:**
- Create: `web/src/components/admin/QuestionFields.tsx`, `QuestionEditor.tsx`, `QuestionDrawer.tsx`, `QuestionTable.tsx`, `web/src/pages/admin/Questions.tsx`, `web/src/pages/admin/Concepts.tsx`
- Delete: `web/src/components/admin/ItemEditor.tsx`, `ItemTable.tsx`, `ItemDrawer.tsx`, `web/src/pages/admin/Items.tsx`
- Modify: `web/src/components/admin/CandidateEditor.tsx`, `ReviewModal.tsx`, `DuplicatePanel.tsx`, `ExamPreview.tsx`, `ExamBuilder.tsx`, `CommandPalette.tsx`, `nav.ts`, `web/src/components/ExamRunner.tsx`, `web/src/routes.tsx`, `web/src/pages/admin/Drafts.tsx`, `Exams.tsx`, `Topics.tsx`, `Users.tsx`, `Overview.tsx`, `web/src/pages/user/Insights.tsx`, `web/src/pages/user/Vocab.tsx`, `web/src/pages/user/Study.tsx`, `web/src/lib/insights.ts`, `web/src/lib/insights.test.ts`
- Test: `web/src/lib/insights.test.ts` (cập nhật)

**Interfaces:**
- Consumes: Task 12 types/endpoints/libs; `adminApi.concepts`, `adminApi.questions`, `QuestionOut` (có `format`, `mastery_level`, `concept_title`).
- Produces (Task 15 e2e dùng): `QuestionEditor` props `{question: AdminQuestion; onSaved; onOpenQuestion?; excludeQuestionId?; saveOverride?; savedMessage?; onDiscard?; initialLevel?; initialMastery?; initialContent?; onDraft?; candidateMode?; createTopicId?}`; `QuestionFields {format, content, errors, onChange}`; `AdminConcept` list `{id,title,...}` dùng cho merge/duplicate warning.

- [ ] **Step 1: Viết `web/src/components/admin/QuestionFields.tsx`**

```tsx
import type { Format } from "../../lib/questionForm";
import { removeOption, type FormErrors } from "../../lib/questionForm";
import { Button } from "../ui/button";
import { Input, Textarea } from "../ui/field";

type Content = Record<string, unknown>;

function asText(content: Content, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function asList(content: Content, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.map((entry) => String(entry)) : [];
}

function LinesEditor({
  label,
  values,
  max,
  error,
  onChange,
}: {
  label: string;
  values: string[];
  max: number;
  error?: string;
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="grid gap-2">
      <span className="text-[13px] font-medium">{label}</span>
      {values.map((value, index) => (
        <div key={index} className="flex items-center gap-1">
          <Input
            aria-label={`${label} ${index + 1}`}
            className="h-8 min-h-8 text-[13px]"
            value={value}
            onChange={(event) => {
              const next = [...values];
              next[index] = event.target.value;
              onChange(next);
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Xoá ${label.toLowerCase()} ${index + 1}`}
            onClick={() => onChange(values.filter((_, position) => position !== index))}
          >
            ×
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" disabled={values.length >= max} onClick={() => onChange([...values, ""])}>
          + Thêm {label.toLowerCase()}
        </Button>
        {error ? <span role="alert" className="text-[12px] text-danger">{error}</span> : null}
      </div>
    </div>
  );
}

export function QuestionFields({
  format,
  content,
  errors,
  onChange,
}: {
  format: Format;
  content: Content;
  errors: FormErrors;
  onChange: (content: Content) => void;
}) {
  const set = (key: string, value: unknown) => onChange({ ...content, [key]: value });

  if (format === "flashcard") {
    return (
      <div className="grid gap-3">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Mặt trước</span>
          <Input value={asText(content, "front")} invalid={Boolean(errors.front)} hint={errors.front} onChange={(event) => set("front", event.target.value)} />
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Mặt sau</span>
          <Textarea value={asText(content, "back")} invalid={Boolean(errors.back)} hint={errors.back} onChange={(event) => set("back", event.target.value)} />
        </label>
      </div>
    );
  }

  if (format === "vocab") {
    return (
      <div className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Từ</span>
            <Input value={asText(content, "word")} invalid={Boolean(errors.word)} hint={errors.word} onChange={(event) => set("word", event.target.value)} />
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Từ loại</span>
            <Input value={asText(content, "part_of_speech")} invalid={Boolean(errors.part_of_speech)} hint={errors.part_of_speech} onChange={(event) => set("part_of_speech", event.target.value)} />
          </label>
        </div>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Nghĩa</span>
          <Textarea value={asText(content, "meaning")} invalid={Boolean(errors.meaning)} hint={errors.meaning} onChange={(event) => set("meaning", event.target.value)} />
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">IPA</span>
          <Input value={asText(content, "ipa")} onChange={(event) => set("ipa", event.target.value)} />
        </label>
        <LinesEditor label="Ví dụ" values={asList(content, "examples")} max={10} onChange={(next) => set("examples", next)} />
      </div>
    );
  }

  if (format === "mcq" || format === "true_false") {
    const options = asList(content, "options");
    const answer = asText(content, "answer");
    const setOption = (index: number, value: string) => {
      const next = [...options];
      const previous = next[index];
      next[index] = value;
      onChange({ ...content, options: next, ...(answer === previous ? { answer: value } : {}) });
    };
    const moveOption = (index: number, delta: number) => {
      const target = index + delta;
      if (target < 0 || target >= options.length) return;
      const next = [...options];
      [next[index], next[target]] = [next[target]!, next[index]!];
      set("options", next);
    };
    return (
      <div className="grid gap-3">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Câu hỏi</span>
          <Textarea value={asText(content, "prompt")} invalid={Boolean(errors.prompt)} hint={errors.prompt} onChange={(event) => set("prompt", event.target.value)} />
        </label>
        <div className="grid gap-1">
          <span className="text-[13px] font-medium">Lựa chọn (chọn radio làm đáp án)</span>
          {options.map((option, index) => (
            <div key={index} className="flex items-center gap-1">
              <input
                type="radio"
                name="question-answer"
                aria-label="Đáp án"
                checked={answer === option}
                onChange={() => set("answer", option)}
                className="h-4 w-4"
              />
              <Input aria-label={`Lựa chọn ${index + 1}`} className="h-8 min-h-8 text-[13px]" value={option} onChange={(event) => setOption(index, event.target.value)} />
              <Button size="sm" variant="secondary" aria-label="Lên" disabled={index === 0} onClick={() => moveOption(index, -1)}>↑</Button>
              <Button size="sm" variant="secondary" aria-label="Xuống" disabled={index === options.length - 1} onClick={() => moveOption(index, 1)}>↓</Button>
              <Button
                size="sm"
                variant="secondary"
                aria-label={`Xoá lựa chọn ${index + 1}`}
                disabled={format === "true_false"}
                onClick={() => {
                  const result = removeOption(options, answer, index);
                  onChange({ ...content, options: result.options, answer: result.answer });
                }}
              >
                ×
              </Button>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={format === "true_false" || options.length >= 8}
              onClick={() => set("options", [...options, ""])}
            >
              + Thêm lựa chọn
            </Button>
            {errors.options ? <span role="alert" className="text-[12px] text-danger">{errors.options}</span> : null}
            {errors.answer ? <span role="alert" className="text-[12px] text-danger">{errors.answer}</span> : null}
          </div>
        </div>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Giải thích</span>
          <Textarea value={asText(content, "explanation")} onChange={(event) => set("explanation", event.target.value)} />
        </label>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {format === "scenario" ? (
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Tình huống</span>
          <Textarea value={asText(content, "situation")} invalid={Boolean(errors.situation)} hint={errors.situation} onChange={(event) => set("situation", event.target.value)} />
        </label>
      ) : null}
      <label className="grid gap-1 text-[13px]">
        <span className="font-medium">Câu hỏi</span>
        <Textarea value={asText(content, "prompt")} invalid={Boolean(errors.prompt)} hint={errors.prompt} onChange={(event) => set("prompt", event.target.value)} />
      </label>
      <label className="grid gap-1 text-[13px]">
        <span className="font-medium">Đáp án tham chiếu</span>
        <Textarea value={asText(content, "reference_answer")} invalid={Boolean(errors.reference_answer)} hint={errors.reference_answer} onChange={(event) => set("reference_answer", event.target.value)} />
      </label>
      <LinesEditor label="Ý chính" values={asList(content, "key_points")} max={10} error={errors.key_points} onChange={(next) => set("key_points", next)} />
      {format === "scenario" ? (
        <LinesEditor label="Đánh đổi" values={asList(content, "tradeoffs")} max={10} error={errors.tradeoffs} onChange={(next) => set("tradeoffs", next)} />
      ) : null}
      <label className="grid gap-1 text-[13px]">
        <span className="font-medium">Giải thích</span>
        <Textarea value={asText(content, "explanation")} onChange={(event) => set("explanation", event.target.value)} />
      </label>
    </div>
  );
}
```

- [ ] **Step 2: Viết `web/src/components/admin/QuestionEditor.tsx`** (thay `ItemEditor`; giữ props cũ đã đổi tên + `initialMastery`, `candidateMode`, `createTopicId`):

```tsx
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import { ApiError, messageFor } from "../../api/errors";
import type { AdminQuestion, DuplicateMatch } from "../../api/types";
import { LEVELS, type Level } from "../../lib/levels";
import { MASTERY_LEVELS, masteryLabel, type MasteryLevel } from "../../lib/mastery";
import {
  FORMATS,
  defaultMastery,
  emptyContent,
  legacyFormat,
  validateContent,
  type Format,
  type FormErrors,
} from "../../lib/questionForm";
import { questionTitle } from "../../lib/questionText";
import { Button } from "../ui/button";
import { Input, Select, Textarea } from "../ui/field";
import { useConfirm } from "../ui/Confirm";
import { useToast } from "../ui/Toast";
import { DuplicatePanel } from "./DuplicatePanel";
import { QuestionFields } from "./QuestionFields";
import { formatLabel } from "../../lib/status";

type Content = Record<string, unknown>;
type Tab = "form" | "json";

export interface SaveQuestionInput {
  level: Level;
  mastery_level: MasteryLevel;
  concept_id: number | null;
  concept?: { title: string; summary: string };
  content: Content;
  force: boolean;
}

function matchesFrom(error: unknown): DuplicateMatch[] {
  if (!(error instanceof ApiError) || typeof error.detail !== "object" || error.detail === null) return [];
  const matches = (error.detail as { matches?: unknown }).matches;
  return Array.isArray(matches) ? (matches as DuplicateMatch[]) : [];
}

export function QuestionEditor({
  question,
  onSaved,
  onOpenQuestion,
  saveOverride,
  excludeQuestionId,
  savedMessage = "Đã lưu câu hỏi",
  onDiscard,
  initialLevel,
  initialMastery,
  initialContent,
  onDraft,
  candidateMode = false,
  createTopicId,
}: {
  question: AdminQuestion;
  onSaved: (question: AdminQuestion) => void;
  onOpenQuestion?: (questionId: number) => void;
  saveOverride?: (input: SaveQuestionInput) => Promise<AdminQuestion>;
  excludeQuestionId?: number | null;
  savedMessage?: string;
  onDiscard?: () => void;
  initialLevel?: Level;
  initialMastery?: MasteryLevel;
  initialContent?: Record<string, unknown>;
  onDraft?: (level: Level, content: Content) => void;
  candidateMode?: boolean;
  createTopicId?: number;
}) {
  const confirm = useConfirm();
  const toast = useToast();
  const creating = question.id === 0;
  const [format, setFormat] = useState<Format>(question.format as Format);
  const [level, setLevel] = useState<Level>(initialLevel ?? (question.level as Level));
  const [mastery, setMastery] = useState<MasteryLevel>(
    initialMastery ?? (Math.min(4, Math.max(1, question.mastery_level)) as MasteryLevel),
  );
  const [conceptId, setConceptId] = useState<number | null>(question.concept_id || null);
  const [conceptTitle, setConceptTitle] = useState("");
  const [conceptSummary, setConceptSummary] = useState("");
  const [content, setContent] = useState<Content>(() => ({ ...(initialContent ?? question.content) }));
  const [tab, setTab] = useState<Tab>("form");
  const [json, setJson] = useState(() => JSON.stringify(initialContent ?? question.content, null, 2));
  const [errors, setErrors] = useState<FormErrors>({});
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [matches, setMatches] = useState<DuplicateMatch[]>([]);
  const [blocked, setBlocked] = useState(false);

  const topicId = createTopicId ?? question.topic_id;
  const concepts = useQuery({
    queryKey: qk.admin.concepts({ topic_id: topicId }),
    queryFn: () => adminApi.concepts({ topic_id: topicId }),
    enabled: !candidateMode,
  });

  const save = useMutation({
    mutationFn: async (force: boolean): Promise<AdminQuestion> => {
      const conceptDraft =
        !candidateMode && conceptId === null
          ? { title: conceptTitle.trim(), summary: conceptSummary.trim() }
          : undefined;
      if (saveOverride) {
        return saveOverride({
          level,
          mastery_level: mastery,
          concept_id: conceptId,
          concept: conceptDraft,
          content,
          force,
        });
      }
      let targetConceptId = conceptId;
      if (!candidateMode && targetConceptId === null) {
        const created = await adminApi.createConcept({
          topic_id: topicId,
          title: conceptTitle.trim(),
          summary: conceptSummary.trim(),
        });
        targetConceptId = created.id;
      }
      if (creating) {
        return adminApi.createQuestion({
          topic_id: topicId,
          ...(targetConceptId !== null ? { concept_id: targetConceptId } : {}),
          format,
          mastery_level: mastery,
          level,
          content,
          force,
        });
      }
      return adminApi.patchQuestion(question.id, {
        level,
        mastery_level: mastery,
        ...(targetConceptId !== null ? { concept_id: targetConceptId } : {}),
        content,
        force,
      });
    },
    onSuccess: (next) => {
      setMatches([]);
      setBlocked(false);
      toast.show(savedMessage);
      onSaved(next);
    },
    onError: (error) => {
      toast.show(messageFor(error), "danger");
      const found = matchesFrom(error);
      if (found.length > 0) {
        setMatches(found);
        setBlocked(found.some((match) => match.blocking));
      }
    },
  });

  useEffect(() => {
    setBlocked(false);
    setMatches([]);
  }, [content, level, mastery, conceptId]);

  useEffect(() => {
    onDraft?.(level, content);
  }, [level, content, onDraft]);

  const set = (key: string, value: unknown) => setContent((current) => ({ ...current, [key]: value }));

  const changeFormat = (next: Format) => {
    setFormat(next);
    if (candidateMode) {
      setContent((current) => ({ ...current, type: next }));
    } else if (creating) {
      setContent(emptyContent(next));
      setMastery(Math.max(1, Math.min(4, defaultMastery(next))) as MasteryLevel);
    }
  };

  const applyJson = () => {
    try {
      const parsed = JSON.parse(json) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("Nội dung phải là một object JSON.");
      }
      setContent(parsed as Content);
      setJsonError(null);
      setTab("form");
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "JSON không hợp lệ.");
    }
  };

  const attemptSave = async () => {
    if (tab === "json") {
      setJsonError("Chuyển về tab biểu mẫu (hoặc bấm Áp dụng) trước khi lưu.");
      return;
    }
    const found = validateContent(format, content);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (!candidateMode && !creating && conceptId === null && !conceptTitle.trim()) {
      toast.show("Chọn khái niệm hoặc nhập tên khái niệm mới", "danger");
      return;
    }
    if (!candidateMode && creating && conceptId === null && !conceptTitle.trim()) {
      toast.show("Chọn khái niệm hoặc nhập tên khái niệm mới", "danger");
      return;
    }
    let check: Awaited<ReturnType<typeof adminApi.checkDuplicate>>;
    try {
      check = await adminApi.checkDuplicate({
        topic_id: topicId,
        format,
        content,
        exclude_question_id: candidateMode || creating ? undefined : excludeQuestionId ?? question.id,
      });
    } catch (error) {
      toast.show(messageFor(error), "danger");
      return;
    }
    const warnings = check.matches as unknown as DuplicateMatch[];
    if (check.blocking) {
      setMatches(warnings);
      setBlocked(true);
      return;
    }
    if (warnings.length > 0) {
      setMatches(warnings);
      setBlocked(false);
      const ok = await confirm({
        title: "Có câu tương tự",
        body: <DuplicatePanel matches={warnings} onOpen={() => {}} />,
        confirmLabel: "Vẫn lưu",
      });
      if (!ok) return;
      save.mutate(true);
      return;
    }
    save.mutate(false);
  };

  const fieldError = (key: string) => errors[key];

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[13px] font-medium" title={questionTitle(question)}>
          {creating ? "Câu hỏi mới" : `#${question.id} · ${questionTitle(question)}`}
        </p>
        <div className="flex gap-1" role="tablist" aria-label="Chế độ sửa">
          <Button size="sm" variant={tab === "form" ? "primary" : "secondary"} role="tab" aria-selected={tab === "form"} onClick={() => setTab("form")}>Biểu mẫu</Button>
          <Button size="sm" variant={tab === "json" ? "primary" : "secondary"} role="tab" aria-selected={tab === "json"} onClick={() => { setJson(JSON.stringify(content, null, 2)); setJsonError(null); setTab("json"); }}>JSON</Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Định dạng</span>
          {creating || candidateMode ? (
            <Select
              value={format}
              onChange={(event) => changeFormat(event.target.value as Format)}
            >
              {(candidateMode ? (["mcq", "true_false"] as Format[]) : FORMATS).map((entry) => (
                <option key={entry} value={entry}>{formatLabel(entry)}</option>
              ))}
            </Select>
          ) : (
            <span className="inline-flex h-10 items-center rounded-md border border-line bg-surface-2 px-3 text-[13px]">
              {formatLabel(format)}
            </span>
          )}
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Level</span>
          <Select value={level} onChange={(event) => setLevel(event.target.value as Level)}>
            {LEVELS.map((entry) => <option key={entry}>{entry}</option>)}
          </Select>
        </label>
        {candidateMode ? null : (
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Mức làm chủ</span>
            <Select value={mastery} onChange={(event) => setMastery(Number(event.target.value) as MasteryLevel)}>
              {MASTERY_LEVELS.map((entry) => <option key={entry} value={entry}>{masteryLabel(entry)}</option>)}
            </Select>
          </label>
        )}
      </div>

      {candidateMode ? null : (
        <div className="grid gap-2">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Khái niệm</span>
            <Select
              value={conceptId === null ? "" : String(conceptId)}
              onChange={(event) => setConceptId(event.target.value ? Number(event.target.value) : null)}
            >
              <option value="">+ Khái niệm mới…</option>
              {concepts.data?.map((concept) => (
                <option key={concept.id} value={concept.id}>{concept.title}</option>
              ))}
            </Select>
          </label>
          {conceptId === null ? (
            <div className="grid gap-2 rounded-md border border-line p-2">
              <Input aria-label="Tên khái niệm mới" placeholder="Tên khái niệm" value={conceptTitle} onChange={(event) => setConceptTitle(event.target.value)} />
              <Textarea aria-label="Tóm tắt khái niệm mới" placeholder="Tóm tắt (không bắt buộc)" value={conceptSummary} onChange={(event) => setConceptSummary(event.target.value)} />
              {concepts.data?.some((c) => c.title.trim().toLowerCase() === conceptTitle.trim().toLowerCase()) ? (
                <p role="status" className="text-[12px] text-warn">Đã có khái niệm trùng tên trong chủ đề này — vẫn có thể tạo hoặc chọn khái niệm có sẵn.</p>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {tab === "json" ? (
        <div className="grid gap-2">
          <Textarea aria-label="Nội dung JSON" className="min-h-64 font-mono text-[12px]" spellCheck={false} value={json} onChange={(event) => setJson(event.target.value)} />
          {jsonError ? <p role="alert" className="text-[12px] text-danger">{jsonError}</p> : null}
          <div className="flex gap-2">
            <Button size="sm" onClick={applyJson}>Áp dụng</Button>
            <Button size="sm" variant="secondary" onClick={() => setTab("form")}>Quay lại</Button>
          </div>
        </div>
      ) : (
        <QuestionFields format={format} content={content} errors={errors} onChange={setContent} />
      )}

      {matches.length > 0 ? <DuplicatePanel matches={matches} blocking={blocked} onOpen={(id) => onOpenQuestion?.(id)} /> : null}
      {save.error && matches.length === 0 ? <p role="alert" className="text-[12px] text-danger">{messageFor(save.error)}</p> : null}

      <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
        {onDiscard ? <Button size="sm" variant="secondary" className="mr-auto" onClick={onDiscard} disabled={save.isPending}>Bỏ câu này</Button> : null}
        <Button size="sm" variant="secondary" onClick={() => { setContent({ ...(initialContent ?? question.content) }); setLevel(initialLevel ?? (question.level as Level)); setMastery(initialMastery ?? (Math.min(4, Math.max(1, question.mastery_level)) as MasteryLevel)); }} disabled={save.isPending}>Hoàn tác</Button>
        <Button size="sm" loading={save.isPending} disabled={blocked} onClick={() => void attemptSave()}>Lưu</Button>
      </div>
    </div>
  );
}
```


- [ ] **Step 3: Viết `QuestionDrawer.tsx` và `QuestionTable.tsx`**
  - `QuestionDrawer` giống `ItemDrawer`: query `adminApi.question(itemId)`, title `Sửa câu hỏi #${id}`, invalidate `qk.admin.questionsAll`, `["admin","overview"]`, render `<QuestionEditor key={data.id} question={data} onSaved={saved} onOpenQuestion={onOpenQuestion} excludeQuestionId={data.id} />`.
  - `QuestionTable` giống `ItemTable` với các khác biệt:
    - filters: `status` (hoặc `statusLocked` cho Drafts), `topicId`, `conceptId`, `format`, `mastery`, `level`.
    - query: `{status, topic_id, concept_id, format: format as Format|undefined, mastery_level: mastery?Number:undefined, level, limit, offset}`.
    - concepts query `adminApi.concepts(topicId ? {topic_id:Number(topicId)} : {})` cho select "Khái niệm".
    - columns: ID; Tiêu đề (`questionTitle(question)`, sub `questionSummary(question)`); Định dạng (`<Badge tone="muted">{formatLabel(item.format)}</Badge>`); Mastery (`masteryLabel(item.mastery_level)`); Level; Chủ đề (`names.get(item.topic_id)`); Khái niệm (`item.concept_title`); Trạng thái; Nguồn; Ngày.
    - bulk actions gọi `adminApi.publishQuestion` / `adminApi.archiveQuestion`; messages "câu hỏi".
    - row click mở `QuestionDrawer`; empty text "Không có câu hỏi nào".
  - `web/src/pages/admin/Questions.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminQuestion } from "../../api/types";
import { PageHeader } from "../../components/admin/PageHeader";
import { QuestionEditor } from "../../components/admin/QuestionEditor";
import { QuestionTable } from "../../components/admin/QuestionTable";
import { Drawer } from "../../components/ui/Drawer";
import { Select } from "../../components/ui/field";

export default function Questions() {
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [creating, setCreating] = useState(false);
  const [topicId, setTopicId] = useState("");
  const [refresh, setRefresh] = useState(0);
  const seed: AdminQuestion | null =
    topicId === ""
      ? null
      : {
          id: 0, topic_id: Number(topicId), concept_id: 0, concept_title: "",
          format: "flashcard", mastery_level: 1, level: "easy",
          content: { front: "", back: "" }, status: "draft", content_hash: "",
          source_id: null, created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
  return (
    <div className="grid gap-5">
      <PageHeader
        title="Câu hỏi"
        description="Kho nội dung đã duyệt: 6 định dạng, mức làm chủ 1–4 và khái niệm. Kiểm trùng trước khi lưu."
        action={
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex h-8 items-center rounded-md bg-accent px-2.5 text-xs font-medium text-on-accent"
          >
            Thêm câu hỏi
          </button>
        }
      />
      <QuestionTable key={refresh} />
      <Drawer open={creating} onClose={() => setCreating(false)} side="right" title="Câu hỏi mới">
        <div className="grid gap-3">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Chủ đề</span>
            <Select value={topicId} onChange={(event) => setTopicId(event.target.value)}>
              <option value="">Chọn chủ đề…</option>
              {topics.data?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
            </Select>
          </label>
          {seed ? (
            <QuestionEditor
              key={topicId}
              question={seed}
              createTopicId={Number(topicId)}
              onSaved={() => { setCreating(false); setRefresh((n) => n + 1); }}
              savedMessage="Đã tạo câu hỏi"
            />
          ) : null}
        </div>
      </Drawer>
    </div>
  );
}
```

- [ ] **Step 4: Viết `web/src/pages/admin/Concepts.tsx`** (CRUD + merge + cảnh báo trùng tên):

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminConcept } from "../../api/types";
import { messageFor } from "../../api/errors";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Input, Select, Textarea } from "../../components/ui/field";
import { Modal } from "../../components/ui/Modal";
import { useConfirm } from "../../components/ui/Confirm";
import { useToast } from "../../components/ui/Toast";
import { ErrorNote } from "../../components/ui";
import { DataTable, type Column } from "../../components/admin/DataTable";
import { EmptyState } from "../../components/admin/EmptyState";
import { PageHeader } from "../../components/admin/PageHeader";
import { Toolbar } from "../../components/admin/Toolbar";
import { useSearchParams } from "react-router-dom";

function normalize(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLowerCase();
}

export default function Concepts() {
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [params] = useSearchParams();
  const [topicId, setTopicId] = useState(params.get("topic_id") ?? "");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<AdminConcept | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [mergeOpen, setMergeOpen] = useState(false);
  const [targetId, setTargetId] = useState("");

  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const query = { topic_id: topicId ? Number(topicId) : undefined, q: search.trim() || undefined, limit: 200 };
  const concepts = useQuery({ queryKey: qk.admin.concepts(query), queryFn: () => adminApi.concepts(query) });
  const allInTopic = useQuery({
    queryKey: qk.admin.concepts({ topic_id: query.topic_id }),
    queryFn: () => adminApi.concepts({ topic_id: query.topic_id }),
    enabled: query.topic_id !== undefined,
  });
  const rows = concepts.data ?? [];
  const sameTopicRows = rows.filter((row) => !topicId || row.topic_id === Number(topicId));
  const selectedRows = rows.filter((row) => selected.has(row.id));
  const selectedTopics = new Set(selectedRows.map((row) => row.topic_id));
  const canMerge = selectedRows.length >= 2 && selectedTopics.size === 1;

  const refresh = () => {
    void client.invalidateQueries({ queryKey: qk.admin.conceptsAll });
    void client.invalidateQueries({ queryKey: ["admin", "overview"] });
  };

  const save = useMutation({
    mutationFn: () =>
      editing
        ? adminApi.patchConcept(editing.id, { title: title.trim(), summary: summary.trim() })
        : adminApi.createConcept({ topic_id: Number(topicId), title: title.trim(), summary: summary.trim() }),
    onSuccess: () => {
      toast.show(editing ? "Đã lưu khái niệm" : "Đã tạo khái niệm");
      setEditing(null);
      setCreating(false);
      refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (id: number) => adminApi.deleteConcept(id),
    onSuccess: () => { toast.show("Đã xoá khái niệm"); refresh(); },
    onError: (error) => toast.show(messageFor(error), "danger"),
  });

  const merge = useMutation({
    mutationFn: () =>
      adminApi.mergeConcepts({
        target_id: Number(targetId),
        source_ids: selectedRows.map((row) => row.id).filter((id) => id !== Number(targetId)),
      }),
    onSuccess: (result) => {
      toast.show(`Đã gộp ${result.moved} câu vào khái niệm đích`);
      setMergeOpen(false);
      setSelected(new Set());
      refresh();
    },
    onError: (error) => toast.show(messageFor(error), "danger"),
  });

  const openCreate = () => { setEditing(null); setTitle(""); setSummary(""); setCreating(true); };
  const openEdit = (concept: AdminConcept) => { setEditing(concept); setTitle(concept.title); setSummary(concept.summary); setCreating(true); };
  const duplicate = (candidate: AdminConcept | null) =>
    title.trim() !== "" &&
    sameTopicRows.some((row) => row.id !== candidate?.id && normalize(row.title) === normalize(title));

  const columns: Column<AdminConcept>[] = [
    { key: "id", header: "ID", width: "70px", render: (c) => <span className="font-mono text-[12px] text-muted">{c.id}</span> },
    { key: "title", header: "Tiêu đề", render: (c) => <div><p className="truncate font-medium">{c.title}</p><p className="truncate text-[11px] text-muted">{c.summary}</p></div> },
    { key: "topic", header: "Chủ đề", width: "150px", render: (c) => <span className="text-[12px]">{c.topic_name}</span> },
    { key: "questions", header: "Số câu", width: "90px", align: "right", render: (c) => <span className="tabular-nums">{c.question_count}</span> },
    { key: "actions", header: "", width: "150px", render: (c) => (
      <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
        <Button size="sm" variant="secondary" onClick={() => openEdit(c)}>Sửa</Button>
        <Button size="sm" variant="danger" onClick={async () => {
          const ok = await confirm({ title: `Xoá khái niệm “${c.title}”?`, body: "Chỉ xoá được khi không còn câu hỏi nào.", confirmLabel: "Xoá", tone: "danger" });
          if (ok) remove.mutate(c.id);
        }}>Xoá</Button>
      </div>
    )},
  ];

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Khái niệm"
        description="Gom câu hỏi cũ thành khái niệm: gộp các khái niệm cùng chủ đề để cross-check và giới hạn concept mới/ngày có tác dụng."
        action={
          <Button size="sm" onClick={openCreate} disabled={!topicId}>Thêm khái niệm</Button>
        }
      />
      <Toolbar search={search} onSearch={setSearch} placeholder="Tìm theo tiêu đề…">
        <Select aria-label="Chủ đề" className="h-8 min-h-8 w-40! text-[12px]" value={topicId} onChange={(e) => { setTopicId(e.target.value); setSelected(new Set()); }}>
          <option value="">Mọi chủ đề</option>
          {topics.data?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
        </Select>
        <Button
          size="sm"
          variant="secondary"
          disabled={!canMerge}
          onClick={() => { setTargetId(String(selectedRows[0]?.id ?? "")); setMergeOpen(true); }}
        >
          Gộp vào…
        </Button>
      </Toolbar>
      {selectedRows.length > 1 && selectedTopics.size > 1 ? (
        <p role="status" className="text-[12px] text-warn">Chọn các khái niệm cùng một chủ đề để gộp.</p>
      ) : null}
      <ErrorNote error={concepts.error ?? save.error ?? merge.error} />
      <DataTable
        rows={rows}
        columns={columns}
        loading={concepts.isPending}
        selectable
        selected={selected}
        onSelectedChange={setSelected}
        empty={<EmptyState title="Chưa có khái niệm" body="Tạo câu hỏi mới hoặc chọn chủ đề rồi thêm khái niệm." />}
      />
      <Modal open={creating} onClose={() => setCreating(false)} title={editing ? "Sửa khái niệm" : "Thêm khái niệm"}>
        <div className="grid gap-3">
          {!editing ? (
            <label className="grid gap-1 text-[13px]">
              <span className="font-medium">Chủ đề</span>
              <Select value={topicId} onChange={(e) => setTopicId(e.target.value)}>
                <option value="">Chọn chủ đề…</option>
                {topics.data?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
              </Select>
            </label>
          ) : null}
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Tên khái niệm</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          {duplicate(editing) ? (
            <p role="status" className="text-[12px] text-warn">Đã có khái niệm trùng tên trong chủ đề. Vẫn có thể lưu, nhưng nên gộp.</p>
          ) : null}
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Tóm tắt</span>
            <Textarea value={summary} onChange={(e) => setSummary(e.target.value)} />
          </label>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setCreating(false)}>Huỷ</Button>
            <Button size="sm" loading={save.isPending} disabled={!title.trim() || (!editing && !topicId)} onClick={() => save.mutate()}>Lưu</Button>
          </div>
        </div>
      </Modal>
      <Modal open={mergeOpen} onClose={() => setMergeOpen(false)} title="Gộp khái niệm">
        <div className="grid gap-3">
          <p className="text-[13px] text-muted">
            Chuyển toàn bộ {selectedRows.reduce((sum, row) => sum + row.question_count, 0)} câu của {selectedRows.length} khái niệm vào khái niệm đích rồi xoá các khái niệm còn lại. Lịch sử làm bài giữ nguyên.
          </p>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Khái niệm đích</span>
            <Select value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              {selectedRows.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
            </Select>
          </label>
          <div className="flex flex-wrap gap-1">
            {selectedRows.map((row) => <Badge key={row.id} tone={String(row.id) === targetId ? "accent" : "muted"}>{row.title}</Badge>)}
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setMergeOpen(false)}>Huỷ</Button>
            <Button size="sm" loading={merge.isPending} disabled={!targetId} onClick={() => merge.mutate()}>Gộp</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
```

- [ ] **Step 5: Cập nhật các component dùng `Item*`**
  - `CandidateEditor.tsx`: `asQuestion(candidate, topicId)` dùng `legacyFormat`, `defaultMastery`; render `<QuestionEditor question={asQuestion(...)} candidateMode excludeQuestionId={null} saveOverride={...} onSaved={...} ...>`. `saveOverride` gọi `adminApi.patchCandidate(jobId, candidate.id, { level, content: candidate.kind === "question" ? { ...content, type: legacyFormat(candidate.kind, content) } : content })`; lưu `let saved: Candidate | null` bên trong closure và trả `asQuestion(saved, topicId)`. `onSaved={() => saved && onSaved(saved)}`.
  - `ReviewModal.tsx`: `ItemDrawer`→`QuestionDrawer`, `itemTitle(candidate)`→`questionTitle({ format: legacyFormat(candidate.kind, candidate.content), content: candidate.content })`, invalidations `["admin","items"]`→`["admin","questions"]`.
  - `DuplicatePanel.tsx`: `match.item_id`→`match.question_id` (key, text, `onOpen`).
  - `ExamPreview.tsx`: `AdminItem`→`AdminQuestion`, `itemTitle(item)`→`questionTitle(item)`; badge thêm `<Badge tone="muted">{formatLabel(item.format)}</Badge>`.
  - `ExamBuilder.tsx`: `AdminItem`→`AdminQuestion`; `patchExam(exam.id, { question_ids: ids })`; `onReplace: (q: AdminQuestion)`; pool lấy cả hai format:
```ts
      const pool = (
        await Promise.all(
          (["mcq", "true_false"] as const).map((format) =>
            adminApi.questions({
              status: "published", format, topic_id: item.topic_id,
              level: item.level as Level, limit: 200,
            }),
          ),
        )
      ).flat();
```
  - `ExamRunner.tsx`: mọi `item.item_id`/`entry.item_id` → `question_id`; `save.mutate({ itemId: ... })` → `save.mutate({ questionId: item.question_id, answer: option })` (mutationFn gọi `userApi.saveAnswer(attempt.id, vars.questionId, vars.answer)`).
  - `pages/admin/Drafts.tsx`: `ItemTable`→`QuestionTable`.
  - `pages/admin/Exams.tsx`: `AdminItem`→`AdminQuestion`, `itemTitle`→`questionTitle`.
  - `pages/admin/Topics.tsx`: câu chữ "item"→"câu hỏi"/"khái niệm" (mô tả, confirm xoá).
  - `pages/admin/Users.tsx`: `EditUserDrawer` 3 state `minutes`, `newConcepts`, `busy` khởi từ `daily_minutes`, `daily_new_concepts`, `busy_minutes`; `dirty` so cả 3; `patch.mutate({role, daily_minutes, daily_new_concepts, busy_minutes, ...(password...), is_active})`; 3 `<Input inputMode="numeric">` nhãn "Phút mỗi ngày" (hint "1–240"), "Khái niệm mới mỗi ngày" ("0–50"), "Ngày bận (phút)" ("1–60"); bảng cột thay cột "Thẻ mới/ngày" bằng 3 cột "Phút/ngày", "Concept mới/ngày", "Ngày bận".
  - `pages/admin/Overview.tsx`: thay `published_items`→`published_questions`, href `/admin/questions?status=published`, thêm StatCard `published_concepts` ("Khái niệm có câu") href `/admin/concepts`.
  - `pages/user/Insights.tsx`: `spot.item_id`→`spot.concept_id`, `spot.title`→`spot.concept_title`; `lib/insights.ts` `blindSpotMeta` dùng `spot.concept_title`; `lib/insights.test.ts` fixture `satisfies BlindSpot` đổi `concept_id`, `concept_title`, `topic_id`, `topic_name`, `question_ids`.
  - `pages/user/Vocab.tsx`: `item.item_id`→`item.question_id`; `VocabItem` type cập nhật theo OpenAPI.
  - `pages/user/Study.tsx`: `topic.published_items`→`topic.published_questions`.
  - `components/admin/nav.ts`: `{ to: "/admin/questions", label: "Câu hỏi", icon: "file" }`, thêm `{ to: "/admin/concepts", label: "Khái niệm", icon: "book" }`, bỏ `/admin/items`; `PATH_LABELS` đổi tương ứng.
  - `routes.tsx`: `AdminItems` import bỏ, thêm `const AdminQuestions = lazy(() => import("./pages/admin/Questions")); const AdminConcepts = lazy(() => import("./pages/admin/Concepts"));` routes `/admin/questions`, `/admin/concepts`.
  - `CommandPalette.tsx`: `go-items` → `{ id: "go-questions", label: "Câu hỏi", ... navigate("/admin/questions") }`, thêm `go-concepts`.

- [ ] **Step 6: Chạy kiểm tra**

Run: `pnpm --dir web test`
Expected: PASS toàn bộ Vitest hiện có (`insights.test.ts` cập nhật). `pnpm --dir web run typecheck` còn đỏ duy nhất ở `StudyCard.tsx`/`StudySession.tsx` (Task 14 viết lại) nếu còn; các file khác phải hết lỗi kiểu.

- [ ] **Step 7: Commit**

```bash
git add web/src/components/admin web/src/components/ExamRunner.tsx web/src/components/admin/nav.ts \
  web/src/components/admin/CommandPalette.tsx web/src/routes.tsx web/src/pages/admin \
  web/src/pages/user/Insights.tsx web/src/pages/user/Vocab.tsx web/src/pages/user/Study.tsx \
  web/src/lib/insights.ts web/src/lib/insights.test.ts
git rm web/src/components/admin/ItemEditor.tsx web/src/components/admin/ItemTable.tsx \
  web/src/components/admin/ItemDrawer.tsx web/src/pages/admin/Items.tsx
git commit -m "feat(web): admin questions/concepts pages and question editor for six formats"
```

---

### Task 14: Study UI theo format — reveal, chọn đáp án, tự luận tự chấm

**Files:**
- Create: `web/src/components/study/content.ts`, `web/src/components/study/FlipCard.tsx`, `web/src/components/study/ChoiceCard.tsx`, `web/src/components/study/OpenAnswerCard.tsx`
- Modify: `web/src/components/StudyCard.tsx` (viết lại), `web/src/components/StudySession.tsx` (viết lại), `web/src/pages/user/ReviewWrong.tsx` (câu chữ), `web/src/pages/user/Study.tsx` (`published_questions`), `web/src/lib/queue.ts` (câu chữ "câu mới" nếu muốn)
- Test: `web/src/lib/queue.test.ts` (cập nhật ở Task 12); không có component test riêng — kiểm bằng typecheck + e2e Task 15.

**Interfaces:**
- Consumes: Task 12 `Confidence`, `Grade`, `ReviewSource`, `Reveal`, `StudyAttempt`, `StudyAttemptIn`, `userApi.reveal/recordAttempt/confirmGrade`; bước 2 `ConfidencePicker` (`{value, onChange, disabled}`), `GradeButtons` (`{onGrade, disabled}` — giữ nguyên, bước 5 chỉ thêm prop optional `suggested`); bước 2 `lib/confidence.ts`.
- Produces: `StudyCardProps {card, busy, confidence, revealed, result, onReveal, onAnswer, onSubmitText, onGrade, onConfirm, onContinue}`; `StudySession` sở hữu confidence/result/mutations; các tên truy cập cho e2e: textarea `aria-label="Câu trả lời của bạn"`, nút `Gửi câu trả lời`, vùng `role="region" aria-label="Đáp án tham chiếu"`, nút chấm `Lại/Khó/Được/Dễ` từ `GradeButtons`.

- [ ] **Step 1: Tạo `web/src/components/study/content.ts`**

```ts
export function text(content: object, key: string): string {
  const value = (content as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

export function list(content: object, key: string): string[] {
  const value = (content as Record<string, unknown>)[key];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
```

- [ ] **Step 2: Tạo `web/src/components/study/FlipCard.tsx`**

```tsx
import { useEffect, useState } from "react";
import type { StudyCardProps } from "../StudyCard";
import { GradeButtons } from "../GradeButtons";
import { SpeakButton } from "../SpeakButton";
import { Button } from "../ui";
import { list, text } from "./content";

/** Flashcard / vocab: pick confidence, reveal through the API, then grade 4 levels. */
export function FlipCard({ card, busy, confidence, revealed, onReveal, onGrade }: StudyCardProps) {
  const [shown, setShown] = useState(false);
  const content = card.content;
  const isVocab = card.format === "vocab";
  const front = isVocab ? text(content, "word") : text(content, "front");
  const examples = list(content, "examples");

  useEffect(() => {
    if (revealed) setShown(true);
  }, [revealed]);

  const ready = confidence !== null && !busy;

  return (
    <div className="grid gap-4">
      <button
        type="button"
        data-testid="card-front"
        disabled={!ready}
        onClick={() => {
          if (!revealed) onReveal();
          else setShown((value) => !value);
        }}
        aria-expanded={shown}
        aria-controls="card-back"
        className="min-h-64 rounded-card border border-line bg-surface p-6 text-left disabled:opacity-100"
      >
        <span className="text-sm text-muted">
          {card.topic_name} · {card.concept_title} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <span className="mt-4 block font-display text-3xl font-semibold">{front}</span>
        {isVocab ? (
          <span className="mt-2 block text-muted">{text(content, "part_of_speech")}</span>
        ) : null}
        <span className="mt-6 block text-sm text-muted">
          {confidence === null
            ? "Chọn độ tự tin trước khi lật thẻ"
            : shown
              ? "Chạm để ẩn đáp án"
              : "Chạm để lật thẻ"}
        </span>
      </button>

      {isVocab ? <SpeakButton text={front} /> : null}

      <div id="card-back" role="region" aria-label="Mặt sau của thẻ" hidden={!shown}>
        {shown && revealed ? (
          <div className="flip-in rounded-card border border-line bg-accent-soft p-5">
            <p className="text-xl">{isVocab ? text(revealed, "meaning") : text(revealed, "back")}</p>
            {isVocab && text(revealed, "ipa") ? (
              <p className="mt-1 text-sm text-muted">{text(revealed, "ipa")}</p>
            ) : null}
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

      {shown && revealed ? (
        <GradeButtons onGrade={onGrade} disabled={busy} />
      ) : (
        <Button disabled={!ready} onClick={onReveal}>
          Hiện đáp án
        </Button>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Tạo `web/src/components/study/ChoiceCard.tsx`**

```tsx
import { useState } from "react";
import type { StudyCardProps } from "../StudyCard";
import { Button } from "../ui";
import { list, text } from "./content";

/** mcq / true_false: pick an option; the server grades and returns explanation. */
export function ChoiceCard({ card, busy, confidence, result, onAnswer, onContinue }: StudyCardProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const content = card.content;
  const options = list(content, "options");
  const answered = result !== null;
  const pickedOption = typeof result?.answer === "string" ? result.answer : picked;
  const ready = confidence !== null && !busy && !answered;

  return (
    <div className="grid gap-4">
      <div className="rounded-card border border-line bg-surface p-5">
        <span className="text-sm text-muted">
          {card.topic_name} · {card.concept_title} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <p id="question-prompt" data-testid="card-front" className="mt-3 font-display text-2xl font-semibold">
          {text(content, "prompt")}
        </p>
      </div>

      <div role="group" aria-labelledby="question-prompt" className="grid gap-2">
        {options.map((option) => {
          const isAnswer = answered && result.correct === true && option === pickedOption;
          const isWrongPick = answered && result.correct === false && option === pickedOption;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={pickedOption === option}
              disabled={!ready}
              onClick={() => {
                setPicked(option);
                if (!busy && confidence !== null) onAnswer(option);
              }}
              className={`min-h-14 rounded-2xl border-2 px-4 py-3 text-left disabled:opacity-100 ${
                isAnswer
                  ? "border-ok bg-surface"
                  : isWrongPick
                    ? "border-danger bg-surface"
                    : "border-line bg-surface"
              }`}
            >
              {option}
              {isWrongPick ? <span className="ml-2 text-danger">(bạn chọn)</span> : null}
            </button>
          );
        })}
      </div>

      {answered ? (
        <div className="grid gap-3">
          <p role="status" className={result.correct ? "font-semibold text-ok" : "font-semibold text-danger"}>
            {result.correct ? "Đúng" : "Chưa đúng"}
          </p>
          {result.explanation ? <p className="text-muted">{result.explanation}</p> : null}
          <Button disabled={busy} onClick={onContinue}>
            Tiếp tục
          </Button>
        </div>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 4: Tạo `web/src/components/study/OpenAnswerCard.tsx`**

```tsx
import { useState } from "react";
import type { StudyCardProps } from "../StudyCard";
import { GradeButtons } from "../GradeButtons";
import { Button } from "../ui";
import { list, text } from "./content";

/**
 * short_answer / scenario: submit free text, show reference answer + key points,
 * then the learner confirms one of four grades (AI suggestion comes in step 5).
 */
export function OpenAnswerCard({
  card,
  busy,
  confidence,
  result,
  onSubmitText,
  onConfirm,
}: StudyCardProps) {
  const [answer, setAnswer] = useState("");
  const content = card.content;
  const isScenario = card.format === "scenario";
  const ready = confidence !== null && !busy && answer.trim().length > 0;

  return (
    <div className="grid gap-4">
      <div className="rounded-card border border-line bg-surface p-5">
        <span className="text-sm text-muted">
          {card.topic_name} · {card.concept_title} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        {isScenario ? (
          <p className="mt-3 text-muted">{text(content, "situation")}</p>
        ) : null}
        <p id="question-prompt" data-testid="card-front" className="mt-3 font-display text-2xl font-semibold">
          {text(content, "prompt")}
        </p>
      </div>

      {result === null ? (
        <div className="grid gap-2">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Câu trả lời của bạn</span>
            <textarea
              aria-label="Câu trả lời của bạn"
              value={answer}
              maxLength={5000}
              disabled={busy || confidence === null}
              onChange={(event) => setAnswer(event.target.value)}
              className="min-h-40 w-full rounded-md border border-line bg-surface p-3 text-[14px]"
              placeholder="Viết câu trả lời trước khi xem đáp án…"
            />
          </label>
          <div className="flex items-center gap-2">
            <Button
              disabled={!ready}
              loading={busy}
              onClick={() => onSubmitText(answer.trim())}
            >
              Gửi câu trả lời
            </Button>
            <span className="text-xs text-muted">1–5000 ký tự</span>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          <section
            role="region"
            aria-label="Đáp án tham chiếu"
            className="rounded-card border border-line bg-accent-soft p-4"
          >
            <p className="text-sm font-semibold">Đáp án tham chiếu</p>
            <p className="mt-1">{result.reference_answer}</p>
            {result.key_points && result.key_points.length > 0 ? (
              <>
                <p className="mt-3 text-sm font-semibold">Ý chính</p>
                <ul className="mt-1 list-disc pl-5">
                  {result.key_points.map((point) => <li key={point}>{point}</li>)}
                </ul>
              </>
            ) : null}
            {result.tradeoffs && result.tradeoffs.length > 0 ? (
              <>
                <p className="mt-3 text-sm font-semibold">Đánh đổi</p>
                <ul className="mt-1 list-disc pl-5">
                  {result.tradeoffs.map((point) => <li key={point}>{point}</li>)}
                </ul>
              </>
            ) : null}
          </section>

          <div className="grid gap-2">
            <p className="text-sm text-muted">Bạn tự chấm câu trả lời này:</p>
            <GradeButtons
              disabled={busy || !result.needs_self_grade}
              onGrade={(grade) => onConfirm(grade)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 5: Viết lại `web/src/components/StudyCard.tsx`**

```tsx
import type { Confidence, Grade, QueueCard, Reveal, StudyAttempt } from "../api/types";
import { ChoiceCard } from "./study/ChoiceCard";
import { FlipCard } from "./study/FlipCard";
import { OpenAnswerCard } from "./study/OpenAnswerCard";

export interface StudyCardProps {
  card: QueueCard;
  busy: boolean;
  confidence: Confidence | null;
  revealed: Reveal | null;
  result: StudyAttempt | null;
  onReveal: () => void;
  onAnswer: (option: string) => void;
  onSubmitText: (text: string) => void;
  onGrade: (grade: Grade) => void;
  onConfirm: (grade: Grade, score?: number) => void;
  onContinue: () => void;
}

export function StudyCard(props: StudyCardProps) {
  const key = String(props.card.question_id);
  if (props.card.format === "flashcard" || props.card.format === "vocab") {
    return <FlipCard key={key} {...props} />;
  }
  if (props.card.format === "mcq" || props.card.format === "true_false") {
    return <ChoiceCard key={key} {...props} />;
  }
  return <OpenAnswerCard key={key} {...props} />;
}
```

- [ ] **Step 6: Viết lại `web/src/components/StudySession.tsx`**

```tsx
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { userApi } from "../api/endpoints";
import type {
  Confidence, Grade, QueueCard, Reveal, ReviewSource, StudyAttempt, StudyAttemptIn,
} from "../api/types";
import { SessionSummary } from "./app/SessionSummary";
import { ConfidencePicker } from "./ConfidencePicker";
import { StudyCard } from "./StudyCard";
import { Button, ErrorNote } from "./ui";

interface Props {
  cards: readonly QueueCard[];
  source: ReviewSource;
  doneText: string;
}

/** Walks the fixed queue; confidence is chosen per card before any answer is requested. */
export function StudySession({ cards, source, doneText }: Props) {
  const [index, setIndex] = useState(0);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [finished, setFinished] = useState(false);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [revealed, setRevealed] = useState<Reveal | null>(null);
  const [result, setResult] = useState<StudyAttempt | null>(null);
  const startedAt = useRef(Date.now());

  const card = cards[index];
  const done = finished || !card;

  const advance = (grade?: Grade | null) => {
    if (grade) setGrades((list) => [...list, grade]);
    setConfidence(null);
    setRevealed(null);
    setResult(null);
    if (index + 1 >= cards.length) setFinished(true);
    else setIndex((current) => current + 1);
  };

  const reveal = useMutation({
    mutationFn: (questionId: number) => userApi.reveal(questionId),
    onSuccess: (data) => setRevealed(data),
  });

  const attempt = useMutation({
    mutationFn: (body: StudyAttemptIn) => userApi.recordAttempt(body),
    onSuccess: (data) => {
      if (card.format === "flashcard" || card.format === "vocab") {
        advance(data.grade);
      } else {
        setResult(data);
      }
    },
  });

  const confirm = useMutation({
    mutationFn: (vars: { attemptId: number; grade: Grade; score?: number }) =>
      userApi.confirmGrade(vars.attemptId, {
        grade: vars.grade,
        ...(vars.score === undefined ? {} : { score: vars.score }),
      }),
    onSuccess: (data, vars) => {
      setResult(data);
      advance(vars.grade);
    },
  });

  const skip = () => {
    if (busy || done) return;
    setSkipped((count) => count + 1);
    advance();
  };

  const busy = reveal.isPending || attempt.isPending || confirm.isPending;

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        skip();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  if (done || !card) {
    return (
      <SessionSummary
        grades={grades}
        skipped={skipped}
        seconds={(Date.now() - startedAt.current) / 1000}
        doneText={doneText}
      />
    );
  }

  const percent = cards.length === 0 ? 0 : (index / cards.length) * 100;
  const locked = busy || revealed !== null || result !== null;

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3">
        <div
          role="progressbar"
          aria-valuenow={index}
          aria-valuemin={0}
          aria-valuemax={cards.length}
          aria-label="Tiến độ phiên ôn"
          className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"
        >
          <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${percent}%` }} />
        </div>
        <span className="shrink-0 text-sm text-muted" aria-live="polite">
          {index + 1}/{cards.length}
        </span>
      </div>

      <ConfidencePicker value={confidence} onChange={setConfidence} disabled={locked || busy} />

      <StudyCard
        card={card}
        busy={busy}
        confidence={confidence}
        revealed={revealed}
        result={result}
        onReveal={() => {
          if (!busy && confidence !== null) reveal.mutate(card.question_id);
        }}
        onAnswer={(option) => {
          if (!busy && confidence !== null) {
            attempt.mutate({
              question_id: card.question_id, context: source, confidence, answer: option,
            });
          }
        }}
        onSubmitText={(answerText) => {
          if (!busy && confidence !== null) {
            attempt.mutate({
              question_id: card.question_id, context: source, confidence, text: answerText,
            });
          }
        }}
        onGrade={(grade) => {
          if (!busy && confidence !== null) {
            attempt.mutate({
              question_id: card.question_id, context: source, confidence, grade,
            });
          }
        }}
        onConfirm={(grade, score) => {
          if (!busy && result) confirm.mutate({ attemptId: result.id, grade, score });
        }}
        onContinue={() => {
          if (result?.grade) advance(result.grade);
        }}
      />

      <ErrorNote error={reveal.error ?? attempt.error ?? confirm.error} />
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={skip} disabled={busy} aria-label="Bỏ qua thẻ này">
          Bỏ qua
        </Button>
        <Button variant="ghost" onClick={() => setFinished(true)} disabled={busy}>
          Kết thúc
        </Button>
      </div>
      <p className="text-center text-xs text-muted">
        A/S/D/F độ tự tin · 1–4 chấm · Space lật · → bỏ qua
      </p>
    </div>
  );
}
```

- [ ] **Step 7: Cập nhật trang**
  - `web/src/pages/user/Study.tsx:114`: `{topic.name} ({topic.published_questions})`.
  - `web/src/pages/user/ReviewWrong.tsx`: câu chữ thành `Chưa có câu sai nào đến hạn. Câu sai xuất hiện lại từ ngày hôm sau.`
  - `web/src/lib/queue.ts`: `summaryText` đổi `"thẻ mới"` → `"câu mới"` nếu muốn; giữ tên hàm (e2e cũ không phụ thuộc chữ này ngoài `queue.test.ts` — cập nhật test nếu đổi; tốt nhất giữ nguyên "thẻ mới" để khỏi sửa `queue.test.ts`).

- [ ] **Step 8: Kiểm tra web**

Run: `pnpm --dir web run typecheck && pnpm --dir web test && pnpm --dir web run build`
Expected: PASS toàn bộ (typecheck, Vitest, build). Nếu `tsc` báo `result.grade` có thể `null` trong `onContinue`, ép `advance(result.grade)` chỉ khi khác null: `if (result.grade) advance(result.grade);` (câu choice luôn có grade).

- [ ] **Step 9: Commit**

```bash
git add web/src/components/study web/src/components/StudyCard.tsx \
  web/src/components/StudySession.tsx web/src/pages/user/Study.tsx \
  web/src/pages/user/ReviewWrong.tsx
git commit -m "feat(study): per-format study card with reveal API and self-graded open answers"
```

---

### Task 15: E2E, tài liệu, hợp đồng API, kiểm tra toàn bộ, đóng bước

**Files:**
- Modify: `web/e2e/fixtures.ts`, `web/e2e/admin-basic.spec.ts`, `web/e2e/study.spec.ts`; kiểm tra `web/e2e/admin-exam.spec.ts`, `web/e2e/exam.spec.ts`, `web/e2e/insights.spec.ts` (bước 2)
- Modify: `docs/architecture/srs.md`, `docs/architecture/frontend.md`, `docs/architecture/ai-pipeline.md`, `docs/huong-dan-su-dung.md`, `docs/README.md`, `docs/plans/2026-12-23-knowledge-trainer-roadmap.md`
- Modify (sinh lại cuối cùng): `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`

**Interfaces:**
- Consumes: toàn bộ Task 1–14.
- Produces: bước 3 deploy được; app dùng được ngay sau deploy.

- [ ] **Step 1: Viết lại `web/e2e/fixtures.ts` phần `seed`** (giữ `post`, `admin`, `signIn`, `samplePdf`, `signInAsAdmin`; `Seed` giữ nguyên):

```ts
async function createQuestion(
  admin: APIRequestContext,
  topicId: number,
  body: {
    concept: string;
    format: string;
    mastery_level: number;
    level: "easy" | "medium" | "hard";
    content: Record<string, unknown>;
  },
): Promise<number> {
  const created = await post(admin, "/api/admin/questions", {
    topic_id: topicId,
    concept: { title: body.concept, summary: "" },
    format: body.format,
    mastery_level: body.mastery_level,
    level: body.level,
    content: body.content,
  });
  await post(admin, `/api/admin/questions/${created.id}/publish`);
  return created.id as number;
}

async function seed(admin: APIRequestContext): Promise<Seed> {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const username = `e2e-${suffix}`;
  const password = "e2e-pass-12345";
  await post(admin, "/api/admin/users", { username, password, role: "user" });

  const topic = await post(admin, "/api/admin/topics", { name: `E2E ${suffix}` });
  for (const n of [1, 2]) {
    await createQuestion(admin, topic.id, {
      concept: `E2E thẻ ${n} ${suffix}`,
      format: "flashcard",
      mastery_level: 1,
      level: "easy",
      content: { front: `E2E thẻ ${n} ${suffix}`, back: `Mặt sau ${n}` },
    });
  }
  for (const n of [1, 2]) {
    await createQuestion(admin, topic.id, {
      concept: `E2E câu ${n} ${suffix}`,
      format: "mcq",
      mastery_level: 2,
      level: "hard",
      content: {
        prompt: `E2E câu ${n} ${suffix}`,
        options: [RIGHT, WRONG],
        answer: RIGHT,
        explanation: "Giải thích",
      },
    });
  }
  await createQuestion(admin, topic.id, {
    concept: `E2E tự luận ${suffix}`,
    format: "short_answer",
    mastery_level: 3,
    level: "medium",
    content: {
      prompt: `E2E tự luận ${suffix}`,
      reference_answer: `Đáp án tham chiếu ${suffix}`,
      key_points: ["Ý một", "Ý hai"],
      explanation: "",
    },
  });

  const examTitle = `E2E đề ${suffix}`;
  const exam = await post(admin, "/api/admin/exams", {
    title: examTitle,
    build_config: [{ topic_id: topic.id, level: "hard", count: 2 }],
    prefer_weak: false,
  });
  await post(admin, `/api/admin/exams/${exam.id}/publish`);

  return { username, password, topicId: topic.id, examTitle };
}
```

- [ ] **Step 2: Viết lại `web/e2e/admin-basic.spec.ts`**:

```ts
import { expect, signInAsAdmin, test } from "./fixtures";

test("admin creates a user", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Tài khoản" })).toBeVisible();
  const username = `ui-${Date.now().toString(36)}`;
  await page.getByRole("button", { name: "Tạo tài khoản" }).click();
  const drawer = page.getByRole("dialog", { name: "Tạo tài khoản" });
  await drawer.getByLabel("Tên đăng nhập").fill(username);
  await drawer.getByLabel("Mật khẩu").fill("ui-pass-12345");
  await drawer.getByRole("button", { name: "Tạo tài khoản" }).click();
  await expect(page.getByRole("cell", { name: username, exact: true })).toBeVisible();
});

test("admin limits: patch minutes, new concepts per day and busy minutes", async ({ page, admin }) => {
  const username = `lim-${Date.now().toString(36)}`;
  const created = await admin.post("/api/admin/users", {
    data: { username, password: "ui-pass-12345", role: "user" },
  });
  const user = (await created.json()) as { id: number };
  const patched = await admin.patch(`/api/admin/users/${user.id}`, {
    data: { daily_minutes: 30, daily_new_concepts: 3, busy_minutes: 5 },
  });
  expect(patched.status()).toBe(200);
  expect(await patched.json()).toMatchObject({
    daily_minutes: 30, daily_new_concepts: 3, busy_minutes: 5,
  });
  await signInAsAdmin(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("columnheader", { name: "Phút/ngày" })).toBeVisible();
});

test("admin adds a topic", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/topics");
  const name = `Chủ đề ${Date.now().toString(36)}`;
  await page.getByRole("button", { name: "Thêm chủ đề" }).click();
  const dialog = page.getByRole("dialog", { name: "Thêm chủ đề" });
  await dialog.getByLabel("Tên chủ đề").fill(name);
  await dialog.getByRole("button", { name: "Tạo" }).click();
  await expect(page.locator(`input[value="${name}"]`)).toBeVisible();
});

test("admin approves a draft: it leaves the queue and becomes published", async ({
  page, seed, admin,
}) => {
  const front = `Nháp ${seed.username}`;
  const response = await admin.post("/api/admin/questions", {
    data: {
      topic_id: seed.topicId,
      concept: { title: front, summary: "" },
      format: "flashcard", mastery_level: 1, level: "medium",
      content: { front, back: "Mặt sau" },
    },
  });
  expect(response.status()).toBe(201);
  const draft = (await response.json()) as { id: number; status: string };
  expect(draft.status).toBe("draft");

  await signInAsAdmin(page);
  await page.goto("/admin/drafts");
  const row = page.getByRole("row").filter({ hasText: front });
  await expect(row).toBeVisible();
  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: /^Xuất bản 1$/ }).click();
  await expect(row).toHaveCount(0);

  const published = (await (
    await admin.get(`/api/admin/questions?status=published&topic_id=${seed.topicId}&format=flashcard&limit=200`)
  ).json()) as { id: number }[];
  expect(published.map((question) => question.id)).toContain(draft.id);
});

test("admin edits a multiple-choice answer through the six-format editor", async ({
  page, seed, admin,
}) => {
  const prompt = `Sửa đáp án ${Date.now().toString(36)}`;
  const created = await admin.post("/api/admin/questions", {
    data: {
      topic_id: seed.topicId,
      concept: { title: prompt, summary: "" },
      format: "mcq", mastery_level: 2, level: "medium",
      content: { prompt, options: ["Đáp án đúng", "Đáp án sai"], answer: "Đáp án đúng", explanation: "" },
    },
  });
  expect(created.status()).toBe(201);
  const question = (await created.json()) as { id: number };

  await signInAsAdmin(page);
  await page.goto("/admin/questions");
  await page.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await page.getByLabel("Định dạng").selectOption("mcq");
  await page.getByLabel("Tìm trong trang này…").fill(prompt);
  await page.getByRole("row").filter({ hasText: prompt }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: "Đáp án" }).nth(1).check();
  await dialog.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu câu hỏi" })).toBeVisible();

  const saved = (await (await admin.get(`/api/admin/questions/${question.id}`)).json()) as {
    content: { answer: string };
  };
  expect(saved.content.answer).toBe("Đáp án sai");
});

test("admin creates a short-answer question and merges two concepts", async ({ page, seed }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/questions");
  await page.getByRole("button", { name: "Thêm câu hỏi" }).click();
  const create = page.getByRole("dialog", { name: "Câu hỏi mới" });
  await create.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await create.getByLabel("Định dạng").selectOption("short_answer");
  await create.getByLabel("Tên khái niệm mới").fill(`Khái niệm UI ${Date.now().toString(36)}`);
  await create.getByLabel("Câu hỏi", { exact: true }).fill("Vì sao lãi kép quan trọng?");
  await create.getByLabel("Đáp án tham chiếu").fill("Vì lãi sinh trên lãi.");
  await create.getByLabel("Ý chính 1").fill("Lãi trên gốc");
  await create.getByRole("button", { name: "Lưu", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã tạo câu hỏi" })).toBeVisible();

  await page.goto("/admin/concepts");
  await page.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  const stamp = Date.now().toString(36);
  for (const name of [`Gộp A ${stamp}`, `Gộp B ${stamp}`]) {
    await page.getByRole("button", { name: "Thêm khái niệm" }).click();
    const modal = page.getByRole("dialog", { name: "Thêm khái niệm" });
    await modal.getByLabel("Tên khái niệm").fill(name);
    await modal.getByRole("button", { name: "Lưu", exact: true }).click();
  }
  const rows = page.getByRole("row").filter({ hasText: /Gộp [AB]/ });
  await rows.nth(0).getByRole("checkbox").check();
  await rows.nth(1).getByRole("checkbox").check();
  await page.getByRole("button", { name: "Gộp vào…" }).click();
  await page.getByRole("dialog", { name: "Gộp khái niệm" }).getByRole("button", { name: "Gộp", exact: true }).click();
  await expect(rows).toHaveCount(1);
});
```

- [ ] **Step 3: Viết lại `web/e2e/study.spec.ts`**:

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

  await page.goto(`/study?topic_id=${seed.topicId}&level=easy`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hiện đáp án" })).toBeDisabled();
  await sure(page);
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toContainText("Mặt sau");

  // Grade with the 3 key ("Được"); the summary counts it.
  await page.keyboard.press("3");
  await expect(page.getByText("2/2", { exact: true })).toBeVisible();

  // The next card starts with nothing chosen.
  await expect(page.getByRole("button", { name: "Hiện đáp án" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Hoàn toàn chắc chắn/ })).toHaveAttribute("aria-pressed", "false");
  await sure(page, /Hoàn toàn chắc chắn/);
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await page.getByRole("button", { name: /^Được/ }).click();

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("question cards: pick confidence, choose, see the answer, grade by result", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=hard`);
  await expect(page.getByText("1/2", { exact: true })).toBeVisible();

  await expect(page.getByRole("button", { name: RIGHT, exact: true })).toBeDisabled();
  await sure(page);
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đúng" })).toBeVisible();
  await expect(page.getByText("Giải thích")).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("2/2", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: WRONG, exact: true })).toBeDisabled();
  await sure(page, /Đoán/);
  await page.getByRole("button", { name: WRONG, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Chưa đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("open question: answer, see reference answer, self-grade", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=medium`);
  await expect(page.getByText("1/1", { exact: true })).toBeVisible();
  const textarea = page.getByLabel("Câu trả lời của bạn");
  await expect(textarea).toBeDisabled();
  await sure(page);
  await textarea.fill("Lãi tính trên cả gốc lẫn lãi.");
  await page.getByRole("button", { name: "Gửi câu trả lời" }).click();
  await expect(page.getByRole("region", { name: "Đáp án tham chiếu" })).toContainText("Đáp án tham chiếu");
  await expect(page.getByRole("region", { name: "Đáp án tham chiếu" })).toContainText("Ý một");
  await page.getByRole("button", { name: /^Được/ }).click();
  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(1);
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

- [ ] **Step 4: Kiểm tra `web/e2e/admin-exam.spec.ts`, `web/e2e/exam.spec.ts`, `web/e2e/insights.spec.ts`**
  - `admin-exam.spec.ts` giữ nguyên selector (`Chủ đề của dòng`, `Level của dòng`, `Số câu của dòng`, "Xem trước", "Tạo đề nháp", "Đổi câu"); danh sách preview hiển thị `questionTitle` (vẫn là prompt "E2E câu"). Chỉ cần chắc chắn seed hard chỉ có 2 câu `mcq` (Step 1 đã vậy).
  - `exam.spec.ts` giữ nguyên luồng làm bài/nộp bài; nội dung field API đổi sang `question_id` nhưng test chỉ dùng UI.
  - `insights.spec.ts` (nếu bước 2 tạo): điểm mù render `concept_title` thay `title`; chọn `data-testid="blind-spot"` vẫn giữ. Sửa nếu file còn chữ `spot.title`/`item_id`.

- [ ] **Step 5: Sinh lại hợp đồng cuối cùng**

Run: `make openapi && pnpm --dir web run gen:api && pnpm --dir web run check:contract`
Expected: `schema.d.ts` khớp, `check-contract: ok`.

- [ ] **Step 6: Cập nhật tài liệu**
  - `docs/architecture/srs.md`: thêm đoạn ngắn "Bước 3: lịch lưu trên `review_states.question_id`; câu mở chỉ cập nhật lịch khi `/grade` xác nhận; Attempt chưa chấm (`grade NULL`) không tính vào `reviews_today`/accuracy."
  - `docs/architecture/frontend.md`: cập nhật danh sách component (`QuestionEditor`, `QuestionFields`, `QuestionTable`, `QuestionDrawer`, trang `/admin/questions`, `/admin/concepts`; `components/study/{FlipCard,ChoiceCard,OpenAnswerCard}.tsx`; `/admin/items` bị thay); ghi rõ Study chọn độ tự tin trước rồi reveal/choice/open; `Grade`/`Confidence`/`ReviewSource` lấy từ `AttemptIn`.
  - `docs/architecture/ai-pipeline.md`: đổi `items`→`questions`; dedupe theo `format`; candidate bước 3 vẫn `kind`, commit tạo một concept/candidate (`question_title`, `legacy_format`, `default_mastery`), bước 4 mở rộng thành nhóm concept; `CommitOut.items` là `QuestionOut`.
  - `docs/huong-dan-su-dung.md`: cập nhật:
    - "Nội dung có 6 định dạng": flashcard, vocab, mcq, true_false, short_answer, scenario; giải thích `mastery_level` 1–4, khái niệm (`concepts`).
    - Mục Study: độ tự tin A/S/D/F bắt buộc trước khi lật/chọn/nhập; flashcard/vocab lật bằng API reveal rồi chấm 4 mức; mcq/true_false server chấm ngay; short_answer/scenario nhập câu trả lời → xem đáp án tham chiếu/ý chính/đánh đổi → tự chấm 4 mức (AI gợi ý ở bước 5). Mới hết hạn mức `Khái niệm mới mỗi ngày` (`daily_new_concepts`), tổng thời gian/ngày (`daily_minutes`), ngày bận (`busy_minutes`) — hiển thị/sửa ở `/admin/users`.
    - Admin: thêm **Khái niệm** (`/admin/concepts`, gộp concept cùng chủ đề, cảnh báo trùng tên khi tạo/sửa, chỉ xoá được khi không còn câu); **Câu hỏi** (`/admin/questions`, form 6 định dạng, chọn/tạo khái niệm, kiểm trùng theo format; đáp án câu trắc nghiệm trong đề publish vẫn bị khoá, câu mở sửa đáp án tham chiếu được); Đề chỉ chấp nhận `mcq`/`true_false`; Users có 3 giới hạn; Overview có số câu/khái niệm published.
    - Cập nhật phần "chưa có gateway: gọi API trực tiếp" sang `/api/admin/questions` với `format`/`mastery_level`/`concept`.
  - `docs/README.md`: thêm dòng cuối mục lục:

```markdown
- [Plan 10: bước 3, concept-centric và câu mở tự chấm](plans/2026-12-23-concept-centric.md)
```

  (đánh số theo mục lục hiện có; nếu bước 1/2 đã thêm thì dùng số tiếp theo.)

- [ ] **Step 7: Chạy toàn bộ kiểm tra**

Run: `make check && make test`
Expected: PASS toàn bộ (ruff, mypy, pytest, tsc, vitest, build, check:contract, check:api).

- [ ] **Step 8: Chạy e2e liên quan**

Run lần lượt (chạy trên DB e2e riêng như `docs/architecture/deploy.md`):
```bash
make e2e E2E_ARGS="e2e/admin-basic.spec.ts"
make e2e E2E_ARGS="e2e/admin-exam.spec.ts"
make e2e E2E_ARGS="e2e/study.spec.ts"
make e2e E2E_ARGS="e2e/exam.spec.ts"
make e2e E2E_ARGS="e2e/insights.spec.ts"   # bỏ nếu bước 2 chưa tạo file
```
Expected: PASS cả năm file.

- [ ] **Step 9: Commit**

```bash
git add web/e2e/fixtures.ts web/e2e/admin-basic.spec.ts web/e2e/study.spec.ts \
  docs/architecture/openapi.json web/src/api/schema.d.ts \
  docs/architecture/srs.md docs/architecture/frontend.md \
  docs/architecture/ai-pipeline.md docs/huong-dan-su-dung.md docs/README.md
git commit -m "test(e2e): concept-centric study/admin flows, docs and API contract"
```

- [ ] **Step 10: Đóng bước trong roadmap** — sửa dòng bước 3 trong `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` thành `| 3. Concept-centric + câu mở tự chấm | [\`2026-12-23-concept-centric.md\`](2026-12-23-concept-centric.md) | \`0011\` | xong (\`<sha>\`) |` (sha của commit ở Step 9, hoặc commit này), rồi:

```bash
git add docs/plans/2026-12-23-knowledge-trainer-roadmap.md
git commit -m "docs(plan): mark step 3 as done"
```

---

## Deploy

1. **Backup** DB theo `docs/huong-dan-chay-server.md` / `deploy/backup` — migration `0011` không thể dịch ngược dữ liệu mới (concepts, attempts, evaluations); downgrade chỉ khôi phục schema.
2. Deploy như thường lệ; `alembic upgrade head` chạy `0011` (sau `0009`, `0010` của bước 1–2). Trước/sau khi upgrade kiểm tra nhanh bằng `make db-shell`:
   ```sql
   select count(*) from items;        -- trước
   select count(*) from questions;   -- sau: bằng số item cũ
   select count(*) from concepts;    -- sau: bằng số item cũ (mỗi item một concept)
   ```
   Mọi câu cũ phải có `concept_id`, `format`; `review_states`/`exam_items`/`attempt_answers` trỏ `question_id`; `review_logs` đã thành `attempts` giữ nguyên lịch sử + `confidence`.
3. **Smoke check** sau deploy:
   - Đăng nhập user: **Hôm nay** hiện số câu đến hạn/mới (số concept mới theo `daily_new_concepts`); **Ôn** trả queue không lộ đáp án (mở devtools xem `/api/study/queue`), flashcard lật bằng `/reveal`, mcq chấm ngay khi chọn, short_answer/scenario hiện đáp án tham chiếu + ý chính rồi 4 nút tự chấm; **Câu sai** vẫn liệt kê câu sai đã đến hạn.
   - Admin: `/admin/questions` tạo/sửa câu tay cả 6 định dạng (thử short_answer/scenario), publish; `/admin/concepts` tạo 2 khái niệm rồi gộp; thử xoá khái niệm còn câu (409) và xoá topic còn khái niệm (409); `/admin/exams` tạo đề chỉ thấy câu `mcq`/`true_false`; `/admin/users` sửa 3 giới hạn; `/admin/overview` có số câu + khái niệm published; duyệt candidate cũ tạo concept riêng cho từng câu.
   - Dữ liệu cũ: một item cũ thành một concept mảnh — dùng `/admin/concepts` để gộp trước khi dùng cross-check/giới hạn concept mới có hiệu quả.
