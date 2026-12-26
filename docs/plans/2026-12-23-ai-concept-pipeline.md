# Bước 4: AI sinh theo concept + Paste & Generate — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Job AI nhận bảng nhóm `(format × mastery_level × level × count)`, LLM trả concept → nhiều câu, admin duyệt theo concept rồi commit vào `concepts`/`questions`; nút Paste & Generate tạo job từ văn bản dán bằng preset "bộ đầy đủ".

**Architecture:** Migration `0012` đổi `generation_candidates` sang mỗi dòng một câu kèm concept nháp và dịch `params` cũ sang `groups`. `generation.py` giữ tham số/chia chunk/chạy job, `llm.py` giữ prompt + validate đầu ra concept. `POST /api/admin/jobs/{id}/commit` nhận `concepts[]` đúng mục 9.2 spec và chạy trong một transaction. Frontend chỉ ghép hai endpoint hiện có cho Paste & Generate; `JobForm` có bảng nhóm + preset, `ReviewModal` nhóm theo `concept_key`.

**Tech Stack:** FastAPI, SQLAlchemy 2 async, Alembic, PostgreSQL (pgvector, pg_trgm), pydantic v2, pytest (Postgres thật, `tests/fake_llm.py`), React 19 + TanStack Query, Vitest, Playwright, openapi-typescript.

**Spec:** `docs/specs/2026-12-23-personal-knowledge-trainer-design.md` (mục 2, 4.1 dòng `generation_candidates`, 5 bước 7, 9.1, 9.2, 11, 13, 14 bước 4). Hợp đồng tên giữa các bước: `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` ("Sau bước 3", "Sau bước 4").

## Global Constraints

- `format ∈ {flashcard, vocab, mcq, true_false, short_answer, scenario}`; `mastery_level` 1..4 (5 để dành); `level ∈ {easy, medium, hard, expert}`; `count` 1..50.
- Nhóm không trùng bộ ba `(format, mastery_level, level)`; tổng `count` ≤ 50 **và** ≤ `settings.max_job_items` (kiểm ở API, 422).
- `FULL_SET_PRESET` đúng: 5 `flashcard` L1 `easy`, 5 `mcq` L2 `medium`, 3 `short_answer` L3 `medium`, 2 `scenario` L4 `hard`.
- Chia chunk: mỗi nhóm chia `count` cho các chunk bằng floor + phần dư dồn cho chunk đầu (`distribute`); nhóm có phần chia 0 thì bỏ khỏi chunk đó.
- `concept_key = sha256(fold(title)).hexdigest()`; concept trùng giữa các chunk gom theo `concept_key` trong cùng job.
- LLM trả `{"concepts": [{"title", "summary", "questions": [{"format", "mastery_level", "level", "content"}]}]}`; sai schema → retry đúng một lần; vẫn sai → job `failed`, candidate của các chunk trước giữ nguyên.
- Unique `(job_id, content_hash)` trên `generation_candidates` giữ nguyên; dedupe hai lớp (exact hash theo topic; cosine/trigram theo topic + format) với ngưỡng cũ `dup_block=0.97`, `dup_warn=0.92`, `dup_trgm=0.85`.
- Commit chỉ nhận job `succeeded`; concept có sẵn phải thuộc topic của job (422); concept mới chỉ được tạo khi có ≥ 1 câu được lưu; trùng chính xác → `skipped`; cảnh báo tương tự cần `force` (422); chèn `ON CONFLICT DO NOTHING`; `publish=true` chỉ áp cho câu vừa commit; không có đường tự publish.
- Migration `0012` không import `app.*`: `fold`, `question_title`, `content_key`, `content_hash` chép vào file migration; test đối chiếu với `app.content`/`app.generation`.
- Paste & Generate **không thêm endpoint**: dùng lại `POST /api/admin/sources/text` và `POST /api/admin/jobs`.
- Sửa API thì sinh lại `docs/architecture/openapi.json` + `web/src/api/schema.d.ts` (`make openapi && pnpm --dir web run gen:api`) trong cùng commit với phần web sửa theo; backup (`deploy/backup`) trước khi `alembic upgrade head` trên DB thật.

## Review Focus

1. Cùng một concept xuất hiện ở hai chunk với title khác hoa/thường hoặc khoảng trắng ("Lãi kép" / "lãi  kép"): phải thành một nhóm, giữ title/summary của lần xuất hiện đầu. Test ở Task 4 (`test_a_concept_repeated_across_chunks_keeps_one_title_and_summary`).
2. LLM trả nhiều câu hơn số yêu cầu, hoặc một câu có bộ ba `(format, mastery_level, level)` không được yêu cầu: dư thì bỏ, sai bộ ba thì retry kèm lỗi. Test ở Task 3 (`test_questions_beyond_the_group_count_are_dropped`, `test_a_triple_that_was_not_requested_is_an_error`).
3. Bấm "Lưu" hai lần (double click, mạng chập chờn): lần hai không tạo concept rỗng, không nhân đôi câu. Test ở Task 5 (`test_a_second_commit_is_idempotent_and_creates_no_empty_concept`).
4. Concept mới mà mọi câu bên trong đều trùng câu đã có: không để lại concept rỗng. Test ở Task 5 (`test_a_new_concept_is_not_created_when_every_question_is_a_duplicate`).
5. Candidate `pending` cũ trước migration mang `similar` kiểu cũ (`item_id`, `kind`) và job `queued` mang params kiểu cũ: sau `0012` vẫn đọc được qua API và job vẫn chạy được. Test ở Task 1 (`test_candidate_migration_translates_legacy_rows`) và Task 5 (`test_listing_a_migrated_candidate_with_legacy_similar_rows`).

---

## File Structure

| File | Trách nhiệm |
|---|---|
| `backend/alembic/versions/0012_candidate_concepts.py` | Đổi `generation_candidates`, dịch `params`, tính lại hash |
| `backend/app/models/candidate.py` | Cột mới trên `GenerationCandidate`, bỏ `kind` |
| `backend/app/generation.py` | `GenerationGroup`, `JobParams`, `FULL_SET_PRESET`, `concept_key`, `split_groups`, `run_job` |
| `backend/app/chunking.py` | Bỏ `plan_chunks` (thay bằng `split_groups`), giữ `distribute` |
| `backend/app/llm.py` | Prompt concept, `GeneratedConcept`, `validate_response`, `generate_chunk` |
| `backend/app/dedupe.py` | `find_matches` lọc theo `format` (kiểm tra, không đổi ngưỡng) |
| `backend/app/admin/jobs.py` | `JobIn` nhận `groups`, kiểm `max_job_items` |
| `backend/app/admin/candidates.py` | `CandidateOut`, `CandidatePatch`, commit theo `concepts[]` |
| `backend/tests/fake_llm.py` | Helper `concept`, `concepts`, `*_question` |
| `backend/tests/seed_pipeline.py` | Helper test: `candidate_fields`, `seed_question` |
| `backend/tests/conftest.py` | `make_job` mặc định theo `groups` |
| `backend/tests/test_migrations.py`, `test_generation_params.py`, `test_llm.py`, `test_generation.py`, `test_generation_runner.py`, `test_candidate_model.py`, `test_candidates_api.py`, `test_jobs_api.py`, `test_chunking.py` | Test cho từng phần trên |
| `web/src/lib/jobGroups.ts` (+ test) | Bảng nhóm, preset, validate khớp backend |
| `web/src/lib/pasteGenerate.ts` (+ test) | Nhớ topic cuối trong `localStorage`, điều kiện gửi |
| `web/src/lib/candidates.ts` (+ test) | Gom theo `concept_key`, dựng body commit, chọn/bỏ hàng loạt |
| `web/src/lib/jobs.ts` (+ test) | `requestedTotal` đọc `params.groups` |
| `web/src/components/admin/JobForm.tsx` | Bảng nhóm + nút preset |
| `web/src/components/admin/PasteGenerate.tsx` | Dán văn bản → source → job preset → mở duyệt |
| `web/src/components/admin/ReviewModal.tsx`, `CandidateEditor.tsx`, `ConceptPicker.tsx` | Duyệt nhóm theo concept |
| `web/src/pages/admin/Sources.tsx` | Gắn `PasteGenerate`, mở `ReviewModal` |
| `web/e2e/support/fake-llm.mjs`, `web/playwright.config.ts`, `web/e2e/admin-sources.spec.ts` | E2E job mixed với LLM giả |
| `docs/architecture/ai-pipeline.md`, `docs/huong-dan-su-dung.md`, `docs/architecture/frontend.md`, `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`, `docs/README.md`, `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` | Docs + hợp đồng + trạng thái |

---

### Task 1: Migration `0012` và model `GenerationCandidate`

**Files:**
- Create: `backend/alembic/versions/0012_candidate_concepts.py`
- Modify: `backend/app/models/candidate.py:1-60`
- Create: `backend/tests/seed_pipeline.py` (helper thuần, không phải fixture: `candidate_fields`, `seed_question`)
- Modify: `backend/tests/conftest.py:633` (`make_job` mặc định `params` theo `groups`)
- Modify: `backend/tests/test_candidate_model.py` (viết lại theo cột mới)
- Test: `backend/tests/test_migrations.py`

**Interfaces:**
- Consumes (từ bước 3, hợp đồng roadmap): bảng `concepts(id, topic_id, title, summary)` và `questions(id, topic_id, concept_id, mastery_level, format, level, content, status, content_hash, content_key, ...)`; `app.content.content_key(format, content)`, `content_hash(format, content)`, `question_title(format, content)`, `parse_content(format, raw)` (chỉ dùng trong test để đối chiếu).
- Produces (Task 2–5 dùng): `GenerationCandidate` có `format: str`, `mastery_level: int`, `level: str`, `concept_title: str`, `concept_summary: str`, `concept_key: str`, `question_id: int | None`, không còn `kind`; `tests.seed_pipeline.candidate_fields(**overrides) -> dict[str, Any]` (kwargs hợp lệ cho `GenerationCandidate`), `tests.seed_pipeline.seed_question(app, *, topic_id, format, content, concept_title="Concept", status="published", mastery_level=1, level="easy") -> Question`, `tests.test_migrations.load_migration(name: str) -> ModuleType`.

Ghi chú: sau commit này code app còn tham chiếu `candidate.kind` (generation, admin/candidates) nên `mypy` và các test candidate/generation đỏ tới hết Task 4–5. Không deploy giữa các task.

- [ ] **Step 1: Viết test thất bại** — thêm vào cuối `backend/tests/test_migrations.py`:

```python
import importlib.util
from types import ModuleType


def load_migration(name: str) -> ModuleType:
    """Import một file migration theo tên để đối chiếu hàm chép tay với code app."""
    path = BACKEND_DIR / "alembic" / "versions" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(f"migration_{name}", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


LEGACY_SAMPLES = [
    ("flashcard", {"front": "Lãi KÉP là gì?", "back": "Lãi trên lãi"}),
    (
        "vocab",
        {
            "word": "Interest",
            "part_of_speech": "Noun",
            "meaning": "lãi",
            "ipa": "",
            "examples": [],
        },
    ),
    (
        "mcq",
        {
            "prompt": "2 + 2 bằng mấy?",
            "options": ["3", "4"],
            "answer": "4",
            "explanation": "",
        },
    ),
    (
        "true_false",
        {
            "prompt": "Trái đất phẳng?",
            "options": ["Đúng", "Sai"],
            "answer": "Sai",
            "explanation": "",
        },
    ),
]


def test_migration_helpers_match_the_content_module():
    from app.content import content_hash, content_key, parse_content, question_title

    migration = load_migration("0012_candidate_concepts")
    for fmt, content in LEGACY_SAMPLES:
        parsed = parse_content(fmt, content)
        key = content_key(fmt, parsed)
        assert migration._content_key(fmt, content) == key, fmt
        assert migration._content_hash(fmt, key) == content_hash(fmt, parsed), fmt
        assert migration._title(fmt, content) == question_title(fmt, content), fmt


def test_candidate_migration_translates_legacy_rows():
    import json
    from datetime import UTC, datetime

    import psycopg

    from tests.conftest import _libpq_url

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    command.downgrade(config, "0011")
    try:
        with psycopg.connect(_libpq_url(), autocommit=True) as conn:
            user_id = conn.execute(
                "insert into users (username, password_hash, role) "
                "values ('root', 'x', 'admin') returning id"
            ).fetchone()[0]
            topic_id = conn.execute(
                "insert into topics (name, slug) values ('T', 't') returning id"
            ).fetchone()[0]
            source_id = conn.execute(
                "insert into sources (kind, text, created_by) "
                "values ('text', 'nguồn', %s) returning id",
                (user_id,),
            ).fetchone()[0]
            job_ids = {}
            for kind, levels in (
                ("flashcard", [{"level": "easy", "count": 2}]),
                ("vocab", [{"level": "medium", "count": 1}]),
                (
                    "question",
                    [{"level": "easy", "count": 3}, {"level": "hard", "count": 4}],
                ),
            ):
                job_ids[kind] = conn.execute(
                    "insert into generation_jobs (source_id, topic_id, params, "
                    "status, created_by) values (%s, %s, %s::jsonb, 'queued', %s) "
                    "returning id",
                    (
                        source_id,
                        topic_id,
                        json.dumps({"kind": kind, "levels": levels}),
                        user_id,
                    ),
                ).fetchone()[0]

            old_similar = [
                {
                    "item_id": 7,
                    "topic_id": topic_id,
                    "topic_name": "T",
                    "level": "easy",
                    "kind": "question",
                    "title": "2 + 2 bằng mấy?",
                    "status": "published",
                    "similarity": 0.95,
                    "source": "embedding",
                    "same_topic": True,
                    "blocking": False,
                }
            ]
            legacy = [
                ("flashcard", "easy", "flashcard", LEGACY_SAMPLES[0][1], "h-f", [], "pending"),
                ("vocab", "medium", "vocab", LEGACY_SAMPLES[1][1], "h-v", [], "discarded"),
                (
                    "question",
                    "easy",
                    "mcq",
                    {"type": "mcq", **LEGACY_SAMPLES[2][1]},
                    "h-m",
                    old_similar,
                    "pending",
                ),
                (
                    "question",
                    "hard",
                    "true_false",
                    {"type": "true_false", **LEGACY_SAMPLES[3][1]},
                    "h-t",
                    [],
                    "saved",
                ),
            ]
            for kind, level, _fmt, content, digest, similar, status in legacy:
                conn.execute(
                    "insert into generation_candidates (job_id, level, kind, content, "
                    "content_key, content_hash, similar, status) "
                    "values (%s, %s, %s, %s::jsonb, 'k', %s, %s::jsonb, %s)",
                    (
                        job_ids["question" if kind == "question" else kind],
                        level,
                        kind,
                        json.dumps(content),
                        digest,
                        json.dumps(similar),
                        status,
                    ),
                )
            # The saved candidate was committed as a question before this step;
            # the migration must link it back through the recomputed hash.
            from app.content import content_hash, content_key, parse_content

            parsed = parse_content("true_false", LEGACY_SAMPLES[3][1])
            concept_id = conn.execute(
                "insert into concepts (topic_id, title) values (%s, 'c') returning id",
                (topic_id,),
            ).fetchone()[0]
            question_id = conn.execute(
                "insert into questions (topic_id, concept_id, mastery_level, format, "
                "level, content, status, content_hash, content_key) "
                "values (%s, %s, 2, 'true_false', 'hard', %s::jsonb, 'published', "
                "%s, %s) returning id",
                (
                    topic_id,
                    concept_id,
                    json.dumps(LEGACY_SAMPLES[3][1]),
                    content_hash("true_false", parsed),
                    content_key("true_false", parsed),
                ),
            ).fetchone()[0]

        command.upgrade(config, "head")

        with psycopg.connect(_libpq_url()) as conn:
            rows = {
                row[1]: row
                for row in conn.execute(
                    "select content_hash, format, mastery_level, level, concept_title, "
                    "concept_key, concept_summary, content, similar, status, "
                    "question_id, content_key from generation_candidates"
                )
            }
            jobs = {
                row[0]: row[1]
                for row in conn.execute("select id, params from generation_jobs")
            }
            columns = {
                row[0]
                for row in conn.execute(
                    "select column_name from information_schema.columns "
                    "where table_name = 'generation_candidates'"
                )
            }
    finally:
        command.upgrade(config, "head")

    assert "kind" not in columns

    # Params: flashcard -> L1, vocab -> L1, question -> mcq L2, per old level counts.
    assert jobs[job_ids["flashcard"]] == {
        "groups": [
            {"format": "flashcard", "mastery_level": 1, "level": "easy", "count": 2}
        ]
    }
    assert jobs[job_ids["vocab"]]["groups"][0]["format"] == "vocab"
    assert jobs[job_ids["question"]] == {
        "groups": [
            {"format": "mcq", "mastery_level": 2, "level": "easy", "count": 3},
            {"format": "mcq", "mastery_level": 2, "level": "hard", "count": 4},
        ]
    }

    migration = load_migration("0012_candidate_concepts")
    flashcard = rows["flashcard"]
    assert flashcard[2:4] == (1, "easy")
    assert flashcard[4] == "Lãi KÉP là gì?"
    assert flashcard[5] == migration._concept_key(flashcard[4])
    assert flashcard[6] == ""
    # Hash and key are recomputed with the per-format formula.
    assert flashcard[11] == "lãi kép là gì?"
    assert flashcard[0] == migration._content_hash("flashcard", flashcard[11])

    mcq = rows["mcq"]
    assert mcq[2] == 2
    assert "type" not in mcq[7]
    assert mcq[8][0]["question_id"] == 7 and mcq[8][0]["format"] == "mcq"
    assert "item_id" not in mcq[8][0] and "kind" not in mcq[8][0]

    # The saved candidate is linked back to the question committed before 0012.
    assert rows["true_false"][9] == "saved"
    assert rows["true_false"][10] == question_id
    discarded = rows["vocab"]
    assert discarded[10] is None and discarded[2] == 1 and discarded[9] == "discarded"


def test_candidates_have_concept_columns_after_upgrade():
    import psycopg

    from tests.conftest import _libpq_url

    with psycopg.connect(_libpq_url()) as conn:
        columns = {
            row[0]
            for row in conn.execute(
                "select column_name from information_schema.columns "
                "where table_name = 'generation_candidates'"
            )
        }
    assert {
        "format",
        "mastery_level",
        "concept_title",
        "concept_summary",
        "concept_key",
        "question_id",
    } <= columns
    assert "kind" not in columns
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_migrations.py -q`
Expected: FAIL. `test_migration_helpers_match_the_content_module` fail với `FileNotFoundError` (chưa có `0012_candidate_concepts.py`); `test_candidates_have_concept_columns_after_upgrade` fail vì thiếu cột `format`; `test_migrations_match_the_models` vẫn pass cho tới khi sửa model ở Step 4.

- [ ] **Step 3: Viết migration** — tạo `backend/alembic/versions/0012_candidate_concepts.py`:

```python
"""candidate concepts

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-23

generation_candidates: mỗi dòng một câu kèm concept nháp (format, mastery_level,
concept_title/summary/key, question_id); bỏ `kind`. generation_jobs.params cũ
`{kind, levels}` được dịch sang `{groups}`. Hash/key tính lại theo format.

Tự chứa: không import app.*; `_fold`, `_title`, `_content_key`, `_content_hash`
chép từ app/text.py và app/content.py để code app đổi sau này không làm hỏng
migration (tests/test_migrations.py đối chiếu với app.content).

Backup trước khi upgrade. Downgrade chỉ khôi phục schema: candidate có format
không biểu diễn được bằng `kind` bị xoá, job đang chờ chuyển sang `failed`.
"""

import hashlib
import json
import re
import unicodedata
from typing import Any, Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: Union[str, Sequence[str], None] = "0011"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_WHITESPACE = re.compile(r"\s+")
FORMATS = "('flashcard','vocab','mcq','true_false','short_answer','scenario')"
LEGACY_MASTERY = {"flashcard": 1, "vocab": 1, "mcq": 2, "true_false": 2}
LEGACY_GROUP = {
    "flashcard": ("flashcard", 1),
    "vocab": ("vocab", 1),
    "question": ("mcq", 2),
}


def _fold(value: str) -> str:
    return _WHITESPACE.sub(" ", unicodedata.normalize("NFC", value).casefold()).strip()


def _format(kind: str, content: dict[str, Any]) -> str:
    if kind == "question":
        return "true_false" if content.get("type") == "true_false" else "mcq"
    return kind


def _content_key(fmt: str, content: dict[str, Any]) -> str:
    if fmt == "flashcard":
        return _fold(content["front"])
    if fmt == "vocab":
        return f"{_fold(content['word'])}\x1f{_fold(content['part_of_speech'])}"
    return _fold(content["prompt"])


def _content_hash(fmt: str, key: str) -> str:
    return hashlib.sha256(f"{fmt}\n{key}".encode()).hexdigest()


def _title(fmt: str, content: dict[str, Any]) -> str:
    if fmt == "flashcard":
        text = content["front"]
    elif fmt == "vocab":
        text = f"{content['word']} ({content['part_of_speech']})"
    else:
        text = content["prompt"]
    return text.strip()[:200]


def _concept_key(title: str) -> str:
    return hashlib.sha256(_fold(title).encode()).hexdigest()


def _legacy_groups(params: dict[str, Any]) -> dict[str, Any] | None:
    if "groups" in params or params.get("kind") not in LEGACY_GROUP:
        return None
    fmt, mastery = LEGACY_GROUP[params["kind"]]
    return {
        "groups": [
            {
                "format": fmt,
                "mastery_level": mastery,
                "level": entry["level"],
                "count": entry["count"],
            }
            for entry in params["levels"]
        ]
    }


def _similar(matches: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Đổi khoá cũ của `Match` (item_id, kind) sang khoá mới (question_id, format)."""
    converted = []
    for match in matches:
        match = dict(match)
        if "item_id" in match:
            match["question_id"] = match.pop("item_id")
        if "kind" in match:
            kind = match.pop("kind")
            match["format"] = "mcq" if kind == "question" else kind
        converted.append(match)
    return converted


def upgrade() -> None:
    op.add_column(
        "generation_candidates", sa.Column("format", sa.String(16), nullable=True)
    )
    op.add_column(
        "generation_candidates",
        sa.Column("mastery_level", sa.SmallInteger(), nullable=True),
    )
    op.add_column(
        "generation_candidates",
        sa.Column("concept_title", sa.String(200), nullable=True),
    )
    op.add_column(
        "generation_candidates",
        sa.Column("concept_summary", sa.Text(), server_default="", nullable=False),
    )
    op.add_column(
        "generation_candidates",
        sa.Column("concept_key", sa.String(64), nullable=True),
    )
    op.add_column(
        "generation_candidates",
        sa.Column("question_id", sa.Integer(), nullable=True),
    )

    bind = op.get_bind()
    rows = bind.execute(
        sa.text("select id, kind, content, similar from generation_candidates")
    ).mappings()
    updates = []
    for row in rows:
        content = {k: v for k, v in row["content"].items() if k != "type"}
        fmt = _format(row["kind"], row["content"])
        key = _content_key(fmt, content)
        title = _title(fmt, content)
        updates.append(
            {
                "id": row["id"],
                "format": fmt,
                "mastery": LEGACY_MASTERY[fmt],
                "title": title,
                "concept_key": _concept_key(title),
                "content": json.dumps(content),
                "key": key,
                "hash": _content_hash(fmt, key),
                "similar": json.dumps(_similar(row["similar"])),
            }
        )
    if updates:
        bind.execute(
            sa.text(
                "update generation_candidates set format = :format, "
                "mastery_level = :mastery, concept_title = :title, "
                "concept_key = :concept_key, content = cast(:content as jsonb), "
                "content_key = :key, content_hash = :hash, "
                "similar = cast(:similar as jsonb) where id = :id"
            ),
            updates,
        )

    jobs = bind.execute(
        sa.text("select id, params from generation_jobs")
    ).mappings()
    for job in jobs:
        translated = _legacy_groups(job["params"])
        if translated is not None:
            bind.execute(
                sa.text(
                    "update generation_jobs set params = cast(:params as jsonb) "
                    "where id = :id"
                ),
                {"id": job["id"], "params": json.dumps(translated)},
            )

    # A candidate saved before this step became a question with the same
    # per-format hash; link it back so the review screen can open the question.
    op.execute(
        "update generation_candidates c set question_id = q.id "
        "from generation_jobs j, questions q "
        "where c.status = 'saved' and j.id = c.job_id "
        "and q.topic_id = j.topic_id and q.content_hash = c.content_hash"
    )

    op.alter_column("generation_candidates", "format", nullable=False)
    op.alter_column("generation_candidates", "mastery_level", nullable=False)
    op.alter_column("generation_candidates", "concept_title", nullable=False)
    op.alter_column("generation_candidates", "concept_key", nullable=False)
    op.drop_constraint(
        op.f("ck_generation_candidates_kind"), "generation_candidates", type_="check"
    )
    op.drop_column("generation_candidates", "kind")
    op.create_check_constraint(
        op.f("ck_generation_candidates_format"),
        "generation_candidates",
        f"format in {FORMATS}",
    )
    op.create_check_constraint(
        op.f("ck_generation_candidates_mastery_level"),
        "generation_candidates",
        "mastery_level between 1 and 4",
    )
    op.create_foreign_key(
        op.f("fk_generation_candidates_question_id_questions"),
        "generation_candidates",
        "questions",
        ["question_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("fk_generation_candidates_question_id_questions"),
        "generation_candidates",
        type_="foreignkey",
    )
    op.drop_constraint(
        op.f("ck_generation_candidates_mastery_level"),
        "generation_candidates",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_generation_candidates_format"), "generation_candidates", type_="check"
    )
    op.add_column(
        "generation_candidates", sa.Column("kind", sa.String(16), nullable=True)
    )
    op.execute("delete from generation_candidates where format not in "
               "('flashcard','vocab','mcq','true_false')")
    op.execute(
        "update generation_candidates set kind = case "
        "when format in ('mcq','true_false') then 'question' else format end"
    )
    op.alter_column("generation_candidates", "kind", nullable=False)
    op.create_check_constraint(
        op.f("ck_generation_candidates_kind"),
        "generation_candidates",
        "kind in ('flashcard','vocab','question')",
    )
    for column in (
        "question_id",
        "concept_key",
        "concept_summary",
        "concept_title",
        "mastery_level",
        "format",
    ):
        op.drop_column("generation_candidates", column)
    op.execute(
        "update generation_jobs set status = 'failed', "
        "error = 'Job dùng params nhóm, không chạy được sau khi downgrade' "
        "where status in ('queued', 'running')"
    )

- [ ] **Step 4: Sửa model** — thay toàn bộ `backend/app/models/candidate.py`:

```python
from datetime import datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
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


class GenerationCandidate(Base):
    """Một câu hỏi AI sinh ra kèm concept nháp, chờ admin duyệt."""

    __tablename__ = "generation_candidates"
    __table_args__ = (
        CheckConstraint("level in ('easy', 'medium', 'hard', 'expert')", name="level"),
        CheckConstraint(
            "format in ('flashcard', 'vocab', 'mcq', 'true_false', "
            "'short_answer', 'scenario')",
            name="format",
        ),
        CheckConstraint("mastery_level between 1 and 4", name="mastery_level"),
        CheckConstraint("status in ('pending', 'saved', 'discarded')", name="status"),
        # A job never needs the same content twice; the DB is the arbiter when
        # a resumed run regenerates a chunk it already wrote.
        UniqueConstraint("job_id", "content_hash"),
        Index("ix_generation_candidates_job_status", "job_id", "status"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    job_id: Mapped[int] = mapped_column(
        ForeignKey("generation_jobs.id", ondelete="CASCADE")
    )
    format: Mapped[str] = mapped_column(String(16))
    mastery_level: Mapped[int] = mapped_column(SmallInteger)
    level: Mapped[str] = mapped_column(String(16))
    # Concept nháp: các candidate cùng `concept_key` trong một job thuộc một concept.
    concept_title: Mapped[str] = mapped_column(String(200))
    concept_summary: Mapped[str] = mapped_column(
        Text, default="", server_default=""
    )
    concept_key: Mapped[str] = mapped_column(String(64))
    content: Mapped[dict[str, Any]] = mapped_column(JSONB)
    content_key: Mapped[str] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(String(64))
    embedding: Mapped[list[float] | None] = mapped_column(Vector(1536))
    similar: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, default=list, server_default="[]"
    )
    similarity: Mapped[float | None] = mapped_column(Float)
    similarity_source: Mapped[str | None] = mapped_column(String(16))
    blocking: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false"
    )
    status: Mapped[str] = mapped_column(
        String(16), default="pending", server_default="pending"
    )
    # Câu hỏi được tạo khi commit; SET NULL để xoá câu không làm hỏng lịch sử job.
    question_id: Mapped[int | None] = mapped_column(
        ForeignKey("questions.id", ondelete="SET NULL")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
```

- [ ] **Step 5: Helper test dùng chung** — tạo `backend/tests/seed_pipeline.py`:

```python
"""Dữ liệu mẫu cho test pipeline: candidate hợp lệ và câu hỏi có sẵn trong kho."""

import hashlib
from typing import Any
from uuid import uuid4

from fastapi import FastAPI

from app.content import content_hash, content_key, parse_content
from app.models import Concept, GenerationCandidate, Question
from app.text import fold


def _default_content(fmt: str, token: str) -> dict[str, Any]:
    if fmt == "flashcard":
        return {"front": f"Front {token}", "back": "Back"}
    if fmt == "mcq":
        return {
            "prompt": f"2 + 2? ({token})",
            "options": ["3", "4"],
            "answer": "4",
            "explanation": "Bốn",
        }
    if fmt == "short_answer":
        return {
            "prompt": f"Giải thích {token}",
            "reference_answer": "Đáp án mẫu",
            "key_points": ["ý một"],
            "explanation": "",
        }
    raise ValueError(f"no default content for {fmt}")


def candidate_fields(**overrides: Any) -> dict[str, Any]:
    """Kwargs hợp lệ cho `GenerationCandidate`; key/hash khớp `content`."""
    fmt = overrides.get("format", "flashcard")
    content = overrides.pop("content", None) or _default_content(
        fmt, uuid4().hex[:8]
    )
    parsed = parse_content(fmt, content)
    title = overrides.get("concept_title", "Lãi kép")
    fields: dict[str, Any] = {
        "format": fmt,
        "mastery_level": 1,
        "level": "easy",
        "concept_title": title,
        "concept_summary": "",
        "concept_key": hashlib.sha256(fold(title).encode()).hexdigest(),
        "content": parsed.model_dump(),
        "content_key": content_key(fmt, parsed),
        "content_hash": content_hash(fmt, parsed),
    }
    fields.update(overrides)
    return fields


async def add_candidate(
    app: FastAPI, job_id: int, **overrides: Any
) -> GenerationCandidate:
    async with app.state.sessionmaker() as session:
        candidate = GenerationCandidate(job_id=job_id, **candidate_fields(**overrides))
        session.add(candidate)
        await session.commit()
        return candidate


async def seed_question(
    app: FastAPI,
    *,
    topic_id: int,
    format: str,
    content: dict[str, Any],
    concept_title: str = "Concept có sẵn",
    status: str = "published",
    mastery_level: int = 1,
    level: str = "easy",
) -> Question:
    """Một concept + một câu trong kho, để test dedupe/commit có thứ để trùng."""
    parsed = parse_content(format, content)
    async with app.state.sessionmaker() as session:
        concept = Concept(topic_id=topic_id, title=concept_title)
        session.add(concept)
        await session.flush()
        question = Question(
            topic_id=topic_id,
            concept_id=concept.id,
            mastery_level=mastery_level,
            format=format,
            level=level,
            content=parsed.model_dump(),
            status=status,
            content_hash=content_hash(format, parsed),
            content_key=content_key(format, parsed),
        )
        session.add(question)
        await session.commit()
        return question
```

`backend/tests/conftest.py:633` (fixture `make_job`), đổi params mặc định sang nhóm:

```python
                params=params
                or {
                    "groups": [
                        {
                            "format": "flashcard",
                            "mastery_level": 1,
                            "level": "easy",
                            "count": 1,
                        }
                    ]
                },
```

Thay toàn bộ `backend/tests/test_candidate_model.py`:

```python
import pytest
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models import GenerationCandidate
from tests.seed_pipeline import candidate_fields


async def test_candidate_is_unique_per_job(app, make_topic, make_source, make_job):
    topic = await make_topic("Tài chính")
    job = await make_job(source_id=(await make_source()).id, topic_id=topic.id)
    async with app.state.sessionmaker() as session:
        for _ in range(2):
            session.add(
                GenerationCandidate(
                    job_id=job.id, **candidate_fields(content_hash="same-hash")
                )
            )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()


async def test_candidate_defaults_are_pending_and_not_blocking(
    app, make_topic, make_source, make_job
):
    topic = await make_topic("Toán")
    job = await make_job(source_id=(await make_source()).id, topic_id=topic.id)
    async with app.state.sessionmaker() as session:
        session.add(GenerationCandidate(job_id=job.id, **candidate_fields()))
        await session.commit()
        candidate = (await session.execute(select(GenerationCandidate))).scalar_one()
    assert candidate.status == "pending"
    assert candidate.blocking is False
    assert candidate.similar == []
    assert candidate.question_id is None


@pytest.mark.parametrize("mastery", [0, 5])
async def test_mastery_level_outside_one_to_four_is_rejected(
    app, make_topic, make_source, make_job, mastery
):
    topic = await make_topic("Toán")
    job = await make_job(source_id=(await make_source()).id, topic_id=topic.id)
    async with app.state.sessionmaker() as session:
        session.add(
            GenerationCandidate(
                job_id=job.id, **candidate_fields(mastery_level=mastery)
            )
        )
        with pytest.raises(IntegrityError):
            await session.commit()
        await session.rollback()
```

Việc job cũ sau khi dịch vẫn hợp lệ với `JobParams` mới được pin ở Task 2 (`test_translated_legacy_params_are_valid`), vì `JobParams` mới chỉ có từ Task 2.

- [ ] **Step 6: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_migrations.py tests/test_candidate_model.py -q`
Expected: PASS, gồm `test_migrations_match_the_models` (`alembic check` không phát hiện thay đổi), `test_migration_helpers_match_the_content_module`, `test_candidate_migration_translates_legacy_rows`.

- [ ] **Step 7: Commit**

```bash
git add backend/alembic/versions/0012_candidate_concepts.py backend/app/models/candidate.py \
  backend/tests/seed_pipeline.py backend/tests/conftest.py \
  backend/tests/test_candidate_model.py backend/tests/test_migrations.py
git commit -m "feat(pipeline): candidates carry concept drafts (migration 0012)"
```

---

### Task 2: `JobParams`, preset và `split_groups`

**Files:**
- Modify: `backend/app/generation.py:1-55` (thay `LevelCount`, `JobParams`; thêm `FULL_SET_PRESET`, `concept_key`)
- Modify: `backend/app/chunking.py:215-222` (thay `plan_chunks` bằng `split_groups`)
- Create: `backend/tests/test_generation_params.py`
- Modify: `backend/tests/test_chunking.py:3,75-80` (bỏ test `plan_chunks`)

**Interfaces:**
- Consumes: `app.content.Format`, `MasteryLevel`, `Level` (hợp đồng bước 3); `app.chunking.distribute(total, parts) -> list[int]`; `app.text.fold`.
- Produces (Task 3, 4, 6 dùng):
  - `class GenerationGroup(BaseModel)`: `format: Format`, `mastery_level: MasteryLevel`, `level: Level`, `count: int` (1..50), hashable bộ ba qua `.triple -> tuple[str, int, str]`.
  - `class JobParams(BaseModel)`: `groups: list[GenerationGroup]` (≥ 1, không trùng bộ ba, tổng ≤ 50), property `total -> int`.
  - `FULL_SET_PRESET: list[GenerationGroup]`.
  - `def concept_key(title: str) -> str`.
  - `def split_groups(groups: Sequence[GenerationGroup], chunks: int) -> list[list[GenerationGroup]]` (định nghĩa trong `app/generation.py`; `app/chunking.py` chỉ giữ `distribute`).

- [ ] **Step 1: Viết test thất bại** — tạo `backend/tests/test_generation_params.py`:

```python
import hashlib

import pytest
from pydantic import ValidationError

from app.generation import (
    FULL_SET_PRESET,
    GenerationGroup,
    JobParams,
    concept_key,
    split_groups,
)


def group(fmt="flashcard", mastery=1, level="easy", count=1) -> dict:
    return {"format": fmt, "mastery_level": mastery, "level": level, "count": count}


def test_full_set_preset_is_exactly_the_spec_table():
    assert [g.model_dump() for g in FULL_SET_PRESET] == [
        group("flashcard", 1, "easy", 5),
        group("mcq", 2, "medium", 5),
        group("short_answer", 3, "medium", 3),
        group("scenario", 4, "hard", 2),
    ]
    assert JobParams(groups=FULL_SET_PRESET).total == 15


@pytest.mark.parametrize(
    "bad",
    [
        [],
        [group(fmt="question")],
        [group(mastery=0)],
        [group(mastery=5)],
        [group(level="nope")],
        [group(count=0)],
        [group(count=51)],
        [group(count=30), group(fmt="mcq", mastery=2, count=21)],
        [group(count=1), group(count=2)],
    ],
)
def test_invalid_groups_are_rejected(bad):
    with pytest.raises(ValidationError):
        JobParams.model_validate({"groups": bad})


def test_same_format_with_a_different_level_is_allowed():
    params = JobParams.model_validate(
        {"groups": [group(level="easy", count=2), group(level="hard", count=3)]}
    )
    assert params.total == 5


def test_translated_legacy_params_are_valid():
    # The shape migration 0012 writes for a legacy `question` job.
    legacy = {
        "groups": [
            {"format": "mcq", "mastery_level": 2, "level": "easy", "count": 3},
            {"format": "mcq", "mastery_level": 2, "level": "hard", "count": 4},
        ]
    }
    assert JobParams.model_validate(legacy).total == 7


def test_concept_key_ignores_case_and_whitespace():
    assert concept_key("Lãi  KÉP ") == concept_key("lãi kép")
    assert concept_key("lãi kép") == hashlib.sha256("lãi kép".encode()).hexdigest()
    assert concept_key("lãi kép") != concept_key("lạm phát")


def _groups(*counts: int) -> list[GenerationGroup]:
    fmts = ["flashcard", "mcq", "short_answer", "scenario"]
    return [
        GenerationGroup(
            format=fmts[i], mastery_level=i + 1, level="easy", count=count
        )
        for i, count in enumerate(counts)
    ]


def test_five_over_three_chunks_is_two_two_one():
    plan = split_groups(_groups(5), 3)

    assert [[g.count for g in chunk] for chunk in plan] == [[2], [2], [1]]


def test_a_group_with_no_share_is_omitted_from_that_chunk():
    plan = split_groups(_groups(5, 2), 3)

    assert [[(g.format, g.count) for g in chunk] for chunk in plan] == [
        [("flashcard", 2), ("mcq", 1)],
        [("flashcard", 2), ("mcq", 1)],
        [("flashcard", 1)],
    ]


def test_splitting_never_loses_or_adds_questions():
    groups = _groups(5, 5, 3, 2)
    for chunks in range(1, 9):
        plan = split_groups(groups, chunks)
        assert len(plan) == chunks
        for index, original in enumerate(groups):
            total = sum(
                g.count for chunk in plan for g in chunk if g.triple == original.triple
            )
            assert total == original.count, (chunks, index)


def test_split_keeps_the_group_order_inside_every_chunk():
    plan = split_groups(_groups(4, 4, 4, 4), 2)

    for chunk in plan:
        assert [g.format for g in chunk] == ["flashcard", "mcq", "short_answer", "scenario"]
```

Sửa `backend/tests/test_chunking.py`: dòng 3 thành `from app.chunking import chunk_text, distribute`, và xoá hàm `test_plan_keeps_the_total_per_level` (dòng 75-80) vì `plan_chunks` bị thay.

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_generation_params.py -q`
Expected: FAIL, `ImportError: cannot import name 'FULL_SET_PRESET' from 'app.generation'`.

- [ ] **Step 3: Viết code** — trong `backend/app/chunking.py` xoá hàm `plan_chunks` (dòng 215-222) và đổi docstring dòng đầu thành `"""Chia văn bản nguồn thành chunk và chia đều số lượng."""`.

Trong `backend/app/generation.py` thay các import dòng 3-19 và khối `LevelCount`/`JobParams` (dòng 29-54) bằng:

```python
"""Sinh candidate từ một nguồn: gọi LLM theo chunk, chưa ghi vào `questions`."""

import hashlib
import logging
from collections import defaultdict
from collections.abc import Callable, Sequence
from datetime import datetime

from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.chunking import chunk_text, distribute
from app.config import Settings
from app.content import Format, Level, MasteryLevel, content_hash, parse_content
from app.content import content_key as build_content_key
from app.dedupe import find_matches
from app.embeddings import EmbeddingError, Embeddings
from app.llm import JsonLlm, generate_chunk
from app.models import GenerationCandidate, GenerationJob, Source, Topic
from app.text import fold

Clock = Callable[[], datetime]
log = logging.getLogger(__name__)

MAX_JOB_QUESTIONS = 50


class GenerationError(RuntimeError):
    """Job không chạy được: tham số sai, nguồn/chủ đề biến mất hoặc LLM lỗi."""


class GenerationGroup(BaseModel):
    """Một dòng của bảng nhóm: sinh `count` câu `format` ở mức `mastery_level`."""

    format: Format
    mastery_level: MasteryLevel
    level: Level
    count: int = Field(ge=1, le=MAX_JOB_QUESTIONS)

    @property
    def triple(self) -> tuple[str, int, str]:
        return (self.format, self.mastery_level, self.level)


class JobParams(BaseModel):
    """Tham số job, dùng chung cho API và dịch vụ sinh nội dung."""

    groups: list[GenerationGroup] = Field(min_length=1)

    @model_validator(mode="after")
    def _groups_are_consistent(self) -> "JobParams":
        triples = [group.triple for group in self.groups]
        if len(set(triples)) != len(triples):
            raise ValueError("groups must not repeat (format, mastery_level, level)")
        if self.total > MAX_JOB_QUESTIONS:
            raise ValueError(f"total count must be at most {MAX_JOB_QUESTIONS}")
        return self

    @property
    def total(self) -> int:
        return sum(group.count for group in self.groups)


# Preset "bộ đầy đủ" của nút Paste & Generate (spec mục 9.1).
FULL_SET_PRESET: list[GenerationGroup] = [
    GenerationGroup(format="flashcard", mastery_level=1, level="easy", count=5),
    GenerationGroup(format="mcq", mastery_level=2, level="medium", count=5),
    GenerationGroup(format="short_answer", mastery_level=3, level="medium", count=3),
    GenerationGroup(format="scenario", mastery_level=4, level="hard", count=2),
]


def concept_key(title: str) -> str:
    """Khoá gom concept trùng giữa các chunk: sha256 của title đã `fold`."""
    return hashlib.sha256(fold(title).encode()).hexdigest()


def split_groups(
    groups: Sequence[GenerationGroup], chunks: int
) -> list[list[GenerationGroup]]:
    """Chia số câu của từng nhóm cho `chunks` chunk (floor + dư dồn cho chunk đầu).

    Nhóm có phần chia 0 ở một chunk thì bị bỏ khỏi chunk đó; thứ tự nhóm giữ nguyên.
    """
    plan: list[list[GenerationGroup]] = [[] for _ in range(chunks)]
    for group in groups:
        for index, share in enumerate(distribute(group.count, chunks)):
            if share:
                plan[index].append(group.model_copy(update={"count": share}))
    return plan
```

Phần còn lại của file (`_insert_candidate`, `annotate_candidates`, `run_job`) vẫn dùng tên cũ (`params.kind`, `plan_chunks`) và được viết lại ở Task 4. Module vẫn import được; `mypy` đỏ tới Task 4.

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_generation_params.py tests/test_chunking.py -q`
Expected: PASS (`test_generation_params.py` gồm các case parametrize, `test_chunking.py` còn lại).

- [ ] **Step 5: Commit**

```bash
git add backend/app/generation.py backend/app/chunking.py \
  backend/tests/test_generation_params.py backend/tests/test_chunking.py
git commit -m "feat(pipeline): job params as format/mastery/level groups"
```

---

### Task 3: Prompt concept, `validate_response`, `generate_chunk`

**Files:**
- Modify: `backend/app/llm.py:1-15` (import), `:17-51` (prompt + schema), `:117-216` (`build_messages`, `validate_response`, `generate_chunk`)
- Modify: `backend/tests/fake_llm.py` (thay `flashcard`/`batch` bằng helper concept)
- Modify: `backend/tests/test_llm.py:1-362` (viết lại phần validate/retry; giữ nguyên từ `def _client_returning` trở xuống)

**Interfaces:**
- Consumes: `app.generation.GenerationGroup` (Task 2; chỉ import dưới `TYPE_CHECKING` để tránh vòng import vì `generation.py` import `llm.py`), `app.content.parse_content(format, raw)`.
- Produces (Task 4 dùng):
  - `@dataclass(frozen=True) class GeneratedQuestion: format: str; mastery_level: int; level: str; content: dict[str, Any]` (content đã `model_dump()`).
  - `@dataclass(frozen=True) class GeneratedConcept: title: str; summary: str; questions: list[GeneratedQuestion]`.
  - `def build_messages(*, topic_name: str, chunk: str, groups: Sequence[GenerationGroup]) -> list[ChatCompletionMessageParam]`.
  - `def validate_response(data: dict[str, Any], groups: Sequence[GenerationGroup]) -> list[GeneratedConcept]`.
  - `async def generate_chunk(llm: JsonLlm, *, topic_name: str, chunk: str, groups: Sequence[GenerationGroup]) -> list[GeneratedConcept]`.
  - `tests.fake_llm`: `flashcard_q(front, back="nghĩa", *, level="easy", mastery=1)`, `mcq_q(prompt, *, answer="4", options=None, level="medium", mastery=2)`, `short_answer_q(prompt, *, level="medium", mastery=3)`, `concept(title, *questions, summary="")`, `concepts(*items)`.

- [ ] **Step 1: Viết helper và test thất bại**

Thay toàn bộ `backend/tests/fake_llm.py`:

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


def flashcard_q(
    front: str, back: str = "nghĩa", *, level: str = "easy", mastery: int = 1
) -> dict[str, Any]:
    return {
        "format": "flashcard",
        "mastery_level": mastery,
        "level": level,
        "content": {"front": front, "back": back},
    }


def mcq_q(
    prompt: str,
    *,
    answer: str = "4",
    options: list[str] | None = None,
    level: str = "medium",
    mastery: int = 2,
) -> dict[str, Any]:
    return {
        "format": "mcq",
        "mastery_level": mastery,
        "level": level,
        "content": {
            "prompt": prompt,
            "options": options or ["3", "4", "5"],
            "answer": answer,
            "explanation": "Vì sao",
        },
    }


def short_answer_q(
    prompt: str, *, level: str = "medium", mastery: int = 3
) -> dict[str, Any]:
    return {
        "format": "short_answer",
        "mastery_level": mastery,
        "level": level,
        "content": {
            "prompt": prompt,
            "reference_answer": "Đáp án mẫu",
            "key_points": ["ý một", "ý hai"],
            "explanation": "",
        },
    }


def concept(title: str, *questions: dict[str, Any], summary: str = "") -> dict[str, Any]:
    return {"title": title, "summary": summary, "questions": list(questions)}


def concepts(*items: dict[str, Any]) -> dict[str, Any]:
    return {"concepts": list(items)}
```

Thay các dòng 1-362 của `backend/tests/test_llm.py` (từ `import json` đến hết `test_two_non_json_replies_fail_after_one_retry`) bằng:

```python
import json

import httpx
import pytest
from openai import AsyncOpenAI

from app.config import Settings
from app.generation import GenerationGroup
from app.llm import (
    LlmOutputError,
    OpenAiJsonLlm,
    build_messages,
    generate_chunk,
    validate_response,
)
from tests.fake_llm import (
    FakeLlm,
    concept,
    concepts,
    flashcard_q,
    mcq_q,
    short_answer_q,
)


def group(fmt: str, mastery: int, level: str, count: int) -> GenerationGroup:
    return GenerationGroup(
        format=fmt, mastery_level=mastery, level=level, count=count
    )


GROUPS = [group("flashcard", 1, "easy", 2), group("mcq", 2, "medium", 1)]
MESSAGES = [{"role": "user", "content": "x"}]


def test_a_concept_with_questions_in_several_formats_is_kept():
    data = concepts(
        concept(
            "Lãi kép",
            flashcard_q("Lãi kép là gì?"),
            mcq_q("Lãi kép tính trên gì?", answer="4"),
            summary="Lãi tính trên cả gốc và lãi cộng dồn.",
        )
    )

    result = validate_response(data, GROUPS)

    assert [c.title for c in result] == ["Lãi kép"]
    assert result[0].summary == "Lãi tính trên cả gốc và lãi cộng dồn."
    assert [q.format for q in result[0].questions] == ["flashcard", "mcq"]
    assert result[0].questions[0].content == {
        "front": "Lãi kép là gì?",
        "back": "nghĩa",
    }


def test_questions_beyond_the_group_count_are_dropped():
    data = concepts(
        concept("Lãi kép", *(flashcard_q(f"câu {i}") for i in range(5)))
    )

    result = validate_response(data, GROUPS)

    assert [q.content["front"] for q in result[0].questions] == ["câu 0", "câu 1"]


def test_a_concept_left_without_questions_after_dropping_is_omitted():
    data = concepts(
        concept("A", flashcard_q("a1"), flashcard_q("a2")),
        concept("B", flashcard_q("b1")),
    )

    assert [c.title for c in validate_response(data, GROUPS)] == ["A"]


@pytest.mark.parametrize(
    "question",
    [
        flashcard_q("a", mastery=3),
        flashcard_q("a", level="hard"),
        short_answer_q("Vì sao?"),
    ],
    ids=["wrong mastery", "wrong level", "format not requested"],
)
def test_a_triple_that_was_not_requested_is_an_error(question):
    with pytest.raises(LlmOutputError) as excinfo:
        validate_response(concepts(concept("A", question)), GROUPS)

    assert "concepts[0].questions[0]" in str(excinfo.value)


def test_content_failing_the_schema_is_an_error():
    bad = flashcard_q("a")
    bad["content"]["front"] = ""

    with pytest.raises(LlmOutputError) as excinfo:
        validate_response(concepts(concept("A", bad)), GROUPS)

    assert "concepts[0].questions[0].content" in str(excinfo.value)


@pytest.mark.parametrize(
    "bad",
    [
        {"items": []},
        {"concepts": []},
        {"concepts": [{"title": "", "summary": "", "questions": [flashcard_q("a")]}]},
        {"concepts": [{"title": "A", "summary": "", "questions": []}]},
        {"concepts": ["không phải object"]},
        {"concepts": [{"title": "A", "summary": 3, "questions": [flashcard_q("a")]}]},
    ],
    ids=["old items key", "empty list", "blank title", "no questions", "not an object", "summary not text"],
)
def test_malformed_concept_payloads_are_errors(bad):
    with pytest.raises(LlmOutputError):
        validate_response(bad, GROUPS)


@pytest.mark.parametrize("mastery", ["1", True, [1]])
def test_a_non_integer_mastery_level_is_an_output_error_not_a_type_error(mastery):
    question = flashcard_q("a")
    question["mastery_level"] = mastery

    with pytest.raises(LlmOutputError):
        validate_response(concepts(concept("A", question)), GROUPS)


def test_the_prompt_lists_each_group_and_only_the_requested_schemas():
    messages = build_messages(
        topic_name="Tài chính", chunk="Nguồn của tôi", groups=GROUPS
    )
    text = messages[1]["content"]

    assert "Tài chính" in text and "Nguồn của tôi" in text
    assert "flashcard, mastery_level 1, level easy: tối đa 2" in text
    assert "mcq, mastery_level 2, level medium: tối đa 1" in text
    assert '"front"' in text and '"options"' in text
    # Schemas of formats nobody asked for would only invite unrequested output.
    assert "reference_answer" not in text and "situation" not in text
    assert '"concepts"' in messages[0]["content"]


async def test_invalid_output_is_retried_once_with_the_validation_error():
    bad = flashcard_q("a")
    bad["content"]["front"] = ""
    llm = FakeLlm(
        [
            concepts(concept("A", bad)),
            concepts(concept("A", flashcard_q("Lãi kép là gì?"))),
        ]
    )

    result = await generate_chunk(
        llm, topic_name="Tài chính", chunk="nguồn", groups=GROUPS
    )

    assert len(result) == 1
    assert len(llm.calls) == 2
    assert "sai" in llm.calls[1][-1]["content"]
    assert "concepts[0].questions[0].content" in llm.calls[1][-1]["content"]


async def test_two_invalid_answers_fail_the_chunk():
    llm = FakeLlm([{"items": []}, {"items": []}])

    with pytest.raises(LlmOutputError):
        await generate_chunk(
            llm, topic_name="Tài chính", chunk="nguồn", groups=GROUPS
        )

    assert len(llm.calls) == 2


async def test_a_non_json_first_reply_is_retried_once():
    llm = FakeLlm(
        [
            LlmOutputError("LLM không trả JSON hợp lệ"),
            concepts(concept("A", flashcard_q("Lãi kép là gì?"))),
        ]
    )

    result = await generate_chunk(
        llm, topic_name="Tài chính", chunk="nguồn", groups=GROUPS
    )

    assert len(result) == 1
    assert len(llm.calls) == 2
    assert "sai" in llm.calls[1][-1]["content"]


async def test_two_non_json_replies_fail_after_one_retry():
    llm = FakeLlm([LlmOutputError("lần một"), LlmOutputError("lần hai")])

    with pytest.raises(LlmOutputError):
        await generate_chunk(
            llm, topic_name="Tài chính", chunk="nguồn", groups=GROUPS
        )

    assert len(llm.calls) == 2
```

Hai test client ở cuối file giữ nguyên nhưng đổi payload `'{"items": [{"level": "easy"}]}'` / `{"items": [{"level": "easy"}]}` / `'{"items": []}'` / `{"items": []}` sang `{"concepts": []}` cho nhất quán với schema mới (chỉ là dữ liệu mẫu cho client, không đi qua `validate_response`).

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_llm.py -q`
Expected: FAIL, `TypeError: generate_chunk() got an unexpected keyword argument 'groups'` (và `TypeError` tương tự ở `build_messages`/`validate_response`): `llm.py` chưa có API mới.

- [ ] **Step 3: Viết code** — trong `backend/app/llm.py`:

Thay khối import dòng 3-12 bằng:

```python
import json
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any

from openai import AsyncOpenAI, BadRequestError
from openai.types.chat import ChatCompletionMessageParam
from pydantic import ValidationError

from app.config import Settings
from app.content import parse_content

if TYPE_CHECKING:
    # generation.py imports this module; the groups are only used for typing.
    from app.generation import GenerationGroup
```

Thay dòng 17-51 (`_SYSTEM_PROMPT`, `_SCHEMAS`, `_LEVEL_HINT`) bằng:

```python
_SYSTEM_PROMPT = """Bạn soạn nội dung học tập từ văn bản nguồn của người dùng.

Chỉ trả về MỘT object JSON, không kèm chữ nào khác, dạng:
{"concepts": [{"title": "tên khái niệm", "summary": "1-2 câu tóm tắt", "questions": [{"format": "<format>", "mastery_level": <1-4>, "level": "<level>", "content": {...}}]}]}

Quy tắc:
- Một concept là MỘT khái niệm/kiến thức; đặt nhiều câu hỏi ở các format và mức khác nhau dưới cùng concept.
- Mỗi question có bộ ba (format, mastery_level, level) đúng bằng một nhóm được yêu cầu.
- Số question mỗi nhóm không vượt quá số lượng được yêu cầu.
- Nội dung viết bằng cùng ngôn ngữ với văn bản nguồn.
- Chỉ dùng thông tin có trong nguồn; không bịa thêm dữ kiện.
- Với "vocab", "word" và "examples" là tiếng Anh, "meaning" là nghĩa tiếng Việt.
- Với "short_answer" và "scenario", "reference_answer" và "key_points" chỉ dựa trên nguồn.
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
    "mcq": (
        'content = {"prompt": "câu hỏi", "options": ["...", "..."], '
        '"answer": "một phần tử của options", "explanation": "giải thích ngắn"}; '
        "options có 2 đến 8 lựa chọn khác nhau."
    ),
    "true_false": (
        'content = {"prompt": "mệnh đề", "options": ["Đúng", "Sai"], '
        '"answer": "Đúng hoặc Sai", "explanation": "giải thích ngắn"}; '
        "options có đúng 2 phần tử."
    ),
    "short_answer": (
        'content = {"prompt": "câu hỏi mở", "reference_answer": "đáp án tham chiếu", '
        '"key_points": ["ý chính"], "explanation": ""}; '
        "key_points có 1 đến 10 ý, mỗi ý ngắn."
    ),
    "scenario": (
        'content = {"situation": "tình huống", "prompt": "yêu cầu", '
        '"reference_answer": "đáp án tham chiếu", "key_points": ["ý chính"], '
        '"tradeoffs": ["đánh đổi cần cân nhắc"], "explanation": ""}; '
        "key_points có 1 đến 10 ý, tradeoffs có 0 đến 10 ý."
    ),
}

_LEVEL_HINT = (
    "level: easy nhớ lại trực tiếp; medium hiểu và áp dụng một bước; "
    "hard nhiều bước hoặc so sánh; expert tổng hợp, biên. "
    "mastery_level: 1 nhận diện, 2 nhớ lại, 3 hiểu bản chất, 4 vận dụng."
)
```

Thay từ `def build_messages(` (dòng 117) đến hết file bằng:

```python
@dataclass(frozen=True)
class GeneratedQuestion:
    format: str
    mastery_level: int
    level: str
    content: dict[str, Any]


@dataclass(frozen=True)
class GeneratedConcept:
    title: str
    summary: str
    questions: list[GeneratedQuestion]


def build_messages(
    *,
    topic_name: str,
    chunk: str,
    groups: "Sequence[GenerationGroup]",
) -> list[ChatCompletionMessageParam]:
    wanted = "\n".join(
        f"- {group.format}, mastery_level {group.mastery_level}, "
        f"level {group.level}: tối đa {group.count} câu"
        for group in groups
    )
    formats = list(dict.fromkeys(group.format for group in groups))
    schemas = "\n".join(f"- {name}: {_SCHEMAS[name]}" for name in formats)
    instructions = "\n".join(
        [
            f"Chủ đề: {topic_name}",
            f"Các nhóm cần sinh:\n{wanted}",
            _LEVEL_HINT,
            f"Schema content theo format:\n{schemas}",
        ]
    )
    return [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {
            "role": "user",
            "content": f"{instructions}\n\nVăn bản nguồn:\n<<<\n{chunk}\n>>>",
        },
    ]


def _parse_question(
    entry: Any, where: str, limits: dict[tuple[str, int, str], int]
) -> GeneratedQuestion:
    if not isinstance(entry, dict):
        raise ValueError(f"{where} phải là object")
    fmt = entry.get("format")
    mastery = entry.get("mastery_level")
    level = entry.get("level")
    typed = (
        isinstance(fmt, str)
        and isinstance(level, str)
        and isinstance(mastery, int)
        and not isinstance(mastery, bool)
    )
    if not typed or (fmt, mastery, level) not in limits:
        raise ValueError(
            f"{where} có (format, mastery_level, level) = "
            f"({fmt!r}, {mastery!r}, {level!r}) không có trong yêu cầu"
        )
    content = entry.get("content")
    if not isinstance(content, dict):
        raise ValueError(f"{where}.content phải là object")
    try:
        parsed = parse_content(fmt, content)
    except ValidationError as exc:
        raise ValueError(
            f"{where}.content sai schema: {exc.errors()[0]['msg']}"
        ) from exc
    return GeneratedQuestion(fmt, mastery, level, parsed.model_dump())


def validate_response(
    data: dict[str, Any], groups: "Sequence[GenerationGroup]"
) -> list[GeneratedConcept]:
    """Kiểm tra đầu ra LLM; bỏ câu vượt số lượng nhóm, lỗi schema thì raise."""
    raw_concepts = data.get("concepts")
    if not isinstance(raw_concepts, list):
        raise LlmOutputError('JSON phải có trường "concepts" là một mảng')
    limits = {group.triple: group.count for group in groups}
    seen = dict.fromkeys(limits, 0)
    accepted: list[GeneratedConcept] = []
    errors: list[str] = []
    for index, raw in enumerate(raw_concepts):
        where = f"concepts[{index}]"
        if not isinstance(raw, dict):
            errors.append(f"{where} phải là object")
            continue
        title = raw.get("title")
        summary = raw.get("summary", "")
        questions = raw.get("questions")
        if not isinstance(title, str) or not 1 <= len(title.strip()) <= 200:
            errors.append(f"{where}.title phải là chuỗi 1..200 ký tự")
            continue
        if not isinstance(summary, str):
            errors.append(f"{where}.summary phải là chuỗi")
            continue
        if not isinstance(questions, list) or not questions:
            errors.append(f"{where}.questions phải là mảng không rỗng")
            continue
        kept: list[GeneratedQuestion] = []
        for position, entry in enumerate(questions):
            try:
                question = _parse_question(
                    entry, f"{where}.questions[{position}]", limits
                )
            except ValueError as exc:
                errors.append(str(exc))
                continue
            triple = (question.format, question.mastery_level, question.level)
            if seen[triple] >= limits[triple]:
                # Vượt số lượng yêu cầu: bỏ qua, không phải lỗi.
                continue
            seen[triple] += 1
            kept.append(question)
        if kept:
            accepted.append(
                GeneratedConcept(title.strip(), summary.strip()[:2000], kept)
            )
    if errors:
        raise LlmOutputError("; ".join(errors[:5]))
    if not accepted:
        raise LlmOutputError("LLM không trả về câu hỏi nào dùng được")
    return accepted


async def generate_chunk(
    llm: JsonLlm,
    *,
    topic_name: str,
    chunk: str,
    groups: "Sequence[GenerationGroup]",
) -> list[GeneratedConcept]:
    """Sinh concept cho một chunk; đầu ra không dùng được thì retry một lần kèm lỗi."""
    messages = build_messages(topic_name=topic_name, chunk=chunk, groups=groups)
    first: dict[str, Any] | None = None
    try:
        first = await llm(messages)
        return validate_response(first, groups)
    except LlmOutputError as exc:
        retry_messages: list[ChatCompletionMessageParam] = list(messages)
        if first is not None:
            retry_messages.append(
                {"role": "assistant", "content": json.dumps(first, ensure_ascii=False)}
            )
        retry_messages.append(
            {
                "role": "user",
                "content": (
                    f"Đầu ra trên sai: {exc}. Trả lại đúng object JSON theo schema, "
                    "không thêm chữ nào khác."
                ),
            }
        )
        second = await llm(retry_messages)
        return validate_response(second, groups)
```

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_llm.py tests/test_generation_params.py -q`
Expected: PASS. (`test_generation_params.py` cần `app.generation` import được: nó import `app.llm.JsonLlm, generate_chunk`, nay đã tồn tại.)

- [ ] **Step 5: Commit**

```bash
git add backend/app/llm.py backend/tests/fake_llm.py backend/tests/test_llm.py
git commit -m "feat(pipeline): concept schema prompt and response validation"
```

---

### Task 4: `run_job` theo concept, dedupe theo format, API tạo job

**Files:**
- Modify: `backend/app/generation.py` (thay từ `async def _insert_candidate` đến hết file)
- Modify (thay toàn bộ file): `backend/app/dedupe.py`
- Modify: `backend/app/admin/jobs.py:104-111` (câu báo lỗi vượt giới hạn)
- Modify (thay toàn bộ): `backend/tests/test_generation.py`
- Modify: `backend/tests/test_generation_runner.py:6-27,30-52`, `backend/tests/test_jobs_api.py:1-60,97-118`
- Create: `backend/tests/test_dedupe_formats.py`

**Interfaces:**
- Consumes: `GenerationGroup`, `JobParams`, `concept_key`, `split_groups` (Task 2); `GeneratedConcept`, `GeneratedQuestion`, `generate_chunk`, `LlmError` (Task 3); `GenerationCandidate` (Task 1); `tests.seed_pipeline.seed_question` (Task 1); `app.content.question_title(format, content: dict) -> str`, model `Question` (bước 3).
- Produces (Task 5 dùng):
  - `async def run_job(session, job, *, llm, embedder=None, settings=None, now, chunk_chars=8000) -> dict[str, int]` trả `{"generated", "duplicate_in_job", "chunks_failed"}`; mỗi dòng candidate một câu, cùng `concept_key` thì cùng `concept_title`/`concept_summary` (lần xuất hiện đầu thắng, kể cả qua các lần chạy lại).
  - `async def find_matches(db, *, format: str, topic_id: int, key: str, content_hash_value: str, embedding: list[float] | None, exclude_question_id: int | None = None, settings: Settings) -> list[Match]`.
  - `Match(question_id, topic_id, topic_name, level, format, title, status, similarity, source, same_topic, blocking)`.
  - Job `failed` với `error` là lý do LLM khi một chunk sai schema hai lần; candidate của các chunk trước còn nguyên và đã gắn điểm trùng.

- [ ] **Step 1: Viết test thất bại**

Thay toàn bộ `backend/tests/test_generation.py`:

```python
import pytest
from sqlalchemy import select

from app.clock import utcnow
from app.generation import GenerationError, run_job
from app.models import GenerationCandidate, GenerationJob, Question
from tests.fake_embeddings import FakeEmbeddings
from tests.fake_llm import FakeLlm, concept, concepts, flashcard_q, mcq_q
from tests.seed_pipeline import seed_question

FLASHCARDS = {"groups": [{"format": "flashcard", "mastery_level": 1, "level": "easy", "count": 2}]}
MIXED = {
    "groups": [
        {"format": "flashcard", "mastery_level": 1, "level": "easy", "count": 2},
        {"format": "mcq", "mastery_level": 2, "level": "medium", "count": 1},
    ]
}


async def _run(app, job_id, llm, *, embedder=None, chunk_chars: int = 8000):
    async with app.state.sessionmaker() as session:
        job = await session.get(GenerationJob, job_id)
        return await run_job(
            session,
            job,
            llm=llm,
            embedder=embedder,
            settings=app.state.settings,
            now=utcnow,
            chunk_chars=chunk_chars,
        )


async def _candidates(app):
    async with app.state.sessionmaker() as session:
        return list(
            (
                await session.execute(
                    select(GenerationCandidate).order_by(GenerationCandidate.id)
                )
            ).scalars()
        )


async def _questions(app):
    async with app.state.sessionmaker() as session:
        return list((await session.execute(select(Question))).scalars())


async def _job(make_topic, make_source, make_job, params, *, text=None):
    topic = await make_topic("Tài chính")
    source = await (make_source(text=text) if text else make_source())
    return await make_job(source_id=source.id, topic_id=topic.id, params=params), topic


async def test_mixed_job_writes_one_candidate_per_question_not_questions(
    app, make_topic, make_source, make_job
):
    job, _ = await _job(make_topic, make_source, make_job, MIXED)
    llm = FakeLlm(
        [
            concepts(
                concept(
                    "Lãi kép",
                    flashcard_q("Lãi kép là gì?"),
                    mcq_q("Lãi kép tính trên gì?"),
                    summary="Lãi trên lãi.",
                ),
                concept("Lạm phát", flashcard_q("Lạm phát là gì?")),
            )
        ]
    )

    result = await _run(app, job.id, llm)

    assert result == {"generated": 3, "duplicate_in_job": 0, "chunks_failed": 0}
    rows = await _candidates(app)
    assert [(c.format, c.mastery_level, c.level) for c in rows] == [
        ("flashcard", 1, "easy"),
        ("mcq", 2, "medium"),
        ("flashcard", 1, "easy"),
    ]
    assert [c.concept_title for c in rows] == ["Lãi kép", "Lãi kép", "Lạm phát"]
    assert rows[0].concept_key == rows[1].concept_key != rows[2].concept_key
    assert rows[0].concept_summary == "Lãi trên lãi."
    assert {c.status for c in rows} == {"pending"}
    assert await _questions(app) == []


async def test_rerunning_the_same_job_does_not_duplicate_candidates(
    app, make_topic, make_source, make_job
):
    job, _ = await _job(make_topic, make_source, make_job, FLASHCARDS)
    answer = concepts(
        concept("Lãi kép", flashcard_q("Lãi kép là gì?"), flashcard_q("Cổ phiếu là gì?"))
    )

    first = await _run(app, job.id, FakeLlm([answer]))
    second = await _run(app, job.id, FakeLlm([answer]))

    assert first["generated"] == 2
    assert second == {"generated": 0, "duplicate_in_job": 2, "chunks_failed": 0}
    assert len(await _candidates(app)) == 2


async def test_existing_questions_make_blocking_candidates_per_format(
    app, make_topic, make_source, make_job
):
    job, topic = await _job(make_topic, make_source, make_job, MIXED)
    await seed_question(
        app,
        topic_id=topic.id,
        format="flashcard",
        content={"front": "Lãi kép là gì?", "back": "cũ"},
    )
    await seed_question(
        app,
        topic_id=topic.id,
        format="flashcard",
        content={"front": "Lạm phát là gì?", "back": "cũ"},
        status="archived",
    )
    # Same wording as the mcq candidate below, but a different format: no match.
    await seed_question(
        app,
        topic_id=topic.id,
        format="short_answer",
        content={
            "prompt": "Lãi kép tính trên gì?",
            "reference_answer": "x",
            "key_points": ["y"],
            "explanation": "",
        },
    )
    llm = FakeLlm(
        [
            concepts(
                concept(
                    "Tài chính",
                    flashcard_q("Lãi kép là gì?"),
                    flashcard_q("LẠM PHÁT  là gì?"),
                    mcq_q("Lãi kép tính trên gì?"),
                )
            )
        ]
    )

    await _run(app, job.id, llm)

    rows = await _candidates(app)
    assert [(c.format, c.blocking) for c in rows] == [
        ("flashcard", True),
        ("flashcard", True),
        ("mcq", False),
    ]
    assert len(await _questions(app)) == 3


async def test_group_counts_are_split_across_chunks(
    app, make_topic, make_source, make_job
):
    text = "\n\n".join(f"Đoạn {index} " + "x" * 40 for index in range(3))
    params = {"groups": [{"format": "flashcard", "mastery_level": 1, "level": "easy", "count": 5}]}
    job, _ = await _job(make_topic, make_source, make_job, params, text=text)
    llm = FakeLlm(
        [
            concepts(concept(f"Khái niệm {chunk}", *(flashcard_q(f"câu {chunk}-{n}") for n in range(size))))
            for chunk, size in enumerate((2, 2, 1))
        ]
    )

    result = await _run(app, job.id, llm, chunk_chars=60)

    assert result["generated"] == 5
    asked = [call[1]["content"] for call in llm.calls]
    assert [("tối đa 2 câu" in text, "tối đa 1 câu" in text) for text in asked] == [
        (True, False),
        (True, False),
        (False, True),
    ]


async def test_a_concept_repeated_across_chunks_keeps_one_title_and_summary(
    app, make_topic, make_source, make_job
):
    text = "\n\n".join(f"Đoạn {index} " + "x" * 40 for index in range(2))
    params = {"groups": [{"format": "flashcard", "mastery_level": 1, "level": "easy", "count": 2}]}
    job, _ = await _job(make_topic, make_source, make_job, params, text=text)
    llm = FakeLlm(
        [
            concepts(concept("Lãi kép", flashcard_q("a?"), summary="Tóm tắt A")),
            concepts(concept(" lãi  KÉP", flashcard_q("b?"), summary="Tóm tắt B")),
        ]
    )

    await _run(app, job.id, llm, chunk_chars=60)

    rows = await _candidates(app)
    assert len(rows) == 2
    assert {(c.concept_title, c.concept_summary) for c in rows} == {("Lãi kép", "Tóm tắt A")}
    assert len({c.concept_key for c in rows}) == 1


async def test_a_rerun_keeps_the_title_already_stored_for_a_concept(
    app, make_topic, make_source, make_job
):
    job, _ = await _job(make_topic, make_source, make_job, FLASHCARDS)
    await _run(
        app,
        job.id,
        FakeLlm([concepts(concept("Lãi kép", flashcard_q("a?"), summary="Gốc"))]),
    )

    await _run(
        app,
        job.id,
        FakeLlm([concepts(concept("LÃI KÉP", flashcard_q("b?"), summary="Khác"))]),
    )

    rows = await _candidates(app)
    assert {(c.concept_title, c.concept_summary) for c in rows} == {("Lãi kép", "Gốc")}


async def test_candidates_get_embeddings_when_available(
    app, make_topic, make_source, make_job
):
    job, _ = await _job(make_topic, make_source, make_job, FLASHCARDS)
    embedder = FakeEmbeddings()

    await _run(
        app,
        job.id,
        FakeLlm([concepts(concept("Lãi kép", flashcard_q("Lãi kép là gì?")))]),
        embedder=embedder,
    )

    candidates = await _candidates(app)
    assert len(candidates[0].embedding) == 1536
    assert embedder.calls == [["lãi kép là gì?"]]


async def test_embedding_failure_keeps_the_job_usable(
    app, make_topic, make_source, make_job
):
    job, _ = await _job(make_topic, make_source, make_job, FLASHCARDS)

    result = await _run(
        app,
        job.id,
        FakeLlm([concepts(concept("Lãi kép", flashcard_q("Lãi kép là gì?")))]),
        embedder=FakeEmbeddings(fail=True),
    )

    assert result["generated"] == 1
    assert (await _candidates(app))[0].embedding is None


async def test_a_chunk_that_fails_twice_fails_the_job_and_keeps_earlier_candidates(
    app, make_topic, make_source, make_job
):
    text = "\n\n".join(f"Đoạn {index} " + "x" * 40 for index in range(2))
    job, topic = await _job(make_topic, make_source, make_job, FLASHCARDS, text=text)
    await seed_question(
        app,
        topic_id=topic.id,
        format="flashcard",
        content={"front": "a?", "back": "cũ"},
    )
    bad = {"concepts": []}
    llm = FakeLlm([concepts(concept("Lãi kép", flashcard_q("a?"))), bad, bad])

    with pytest.raises(GenerationError) as excinfo:
        await _run(app, job.id, llm, chunk_chars=60)

    assert "không trả về câu hỏi" in str(excinfo.value)
    assert len(llm.calls) == 3
    rows = await _candidates(app)
    assert len(rows) == 1
    # Dedupe was still annotated for the work that survived.
    assert rows[0].blocking is True


async def test_params_in_the_old_shape_fail_the_job_before_calling_the_llm(
    app, make_topic, make_source, make_job
):
    old = {"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]}
    job, _ = await _job(make_topic, make_source, make_job, old)
    llm = FakeLlm([])

    with pytest.raises(GenerationError):
        await _run(app, job.id, llm)

    assert llm.calls == []
```

Trong `backend/tests/test_generation_runner.py`: dòng 6-7 thành

```python
from app.models import GenerationCandidate, GenerationJob, Question
from tests.fake_llm import FakeLlm, concept, concepts, flashcard_q
```

`_make_job` (dòng 10-17) bỏ tham số `params=` (dùng mặc định `groups` của `make_job`), mọi `FakeLlm([batch(flashcard("easy", "Lãi kép là gì?"))])` thành `FakeLlm([concepts(concept("Lãi kép", flashcard_q("Lãi kép là gì?")))])`, và `select(Item)`/`items` thành `select(Question)`/`questions`; tên test `test_runner_completes_a_job_without_creating_items` đổi thành `..._without_creating_questions`.

Trong `backend/tests/test_jobs_api.py` thay helper `params` (dòng 8-13) và các test dùng nó:

```python
def params(**levels: int) -> dict:
    """flashcard L1 theo từng level; `params(easy=2, hard=1)` là hai nhóm."""
    return {
        "groups": [
            {"format": "flashcard", "mastery_level": 1, "level": level, "count": count}
            for level, count in levels.items()
        ]
    }
```

`test_creating_a_job_queues_it` assert cuối thành:

```python
    assert body["params"]["groups"] == [
        {"format": "flashcard", "mastery_level": 1, "level": "easy", "count": 2},
        {"format": "flashcard", "mastery_level": 1, "level": "hard", "count": 1},
    ]
```

`test_invalid_params_are_rejected_with_422` (dòng 97-118) thay danh sách `bad`:

```python
    group = {"format": "flashcard", "mastery_level": 1, "level": "easy", "count": 1}
    for bad in (
        {"groups": []},
        {"groups": [{**group, "format": "question"}]},
        {"groups": [{**group, "mastery_level": 5}]},
        {"groups": [{**group, "count": 0}]},
        {"groups": [{**group, "level": "nope"}]},
        {"groups": [group, group]},
        {"groups": [{**group, "count": 30}, {**group, "format": "mcq", "count": 21}]},
        {"kind": "flashcard", "levels": [{"level": "easy", "count": 1}]},
    ):
```

Tạo `backend/tests/test_dedupe_formats.py`:

```python
from app.content import content_hash, content_key, parse_content
from app.dedupe import find_matches
from tests.seed_pipeline import seed_question

PROMPT = "Lãi kép tính trên gì?"
MCQ = {"prompt": PROMPT, "options": ["gốc", "gốc và lãi"], "answer": "gốc và lãi", "explanation": ""}
OPEN = {"prompt": PROMPT, "reference_answer": "x", "key_points": ["y"], "explanation": ""}


async def _matches(app, settings, topic_id, fmt, content):
    parsed = parse_content(fmt, content)
    async with app.state.sessionmaker() as session:
        return await find_matches(
            session,
            format=fmt,
            topic_id=topic_id,
            key=content_key(fmt, parsed),
            content_hash_value=content_hash(fmt, parsed),
            embedding=None,
            settings=settings,
        )


async def test_the_same_wording_in_another_format_is_not_a_duplicate(
    app, settings, make_topic
):
    topic = await make_topic("Tài chính")
    await seed_question(app, topic_id=topic.id, format="short_answer", content=OPEN)

    assert await _matches(app, settings, topic.id, "mcq", MCQ) == []


async def test_the_same_format_blocks_and_reports_the_question(app, settings, make_topic):
    topic = await make_topic("Tài chính")
    stored = await seed_question(app, topic_id=topic.id, format="mcq", content=MCQ)

    (match,) = await _matches(app, settings, topic.id, "mcq", MCQ)

    assert (match.question_id, match.format, match.blocking) == (stored.id, "mcq", True)
    assert match.title == PROMPT
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_generation.py tests/test_dedupe_formats.py tests/test_jobs_api.py -q`
Expected: FAIL. `test_dedupe_formats.py` fail với `TypeError: find_matches() got an unexpected keyword argument 'format'`; `test_generation.py` fail vì `run_job` còn dùng `params.kind`; `test_jobs_api.py::test_invalid_params...` fail với case `{"kind": ...}` vẫn trả 201 hoặc lỗi key.

- [ ] **Step 3: Viết `dedupe.py`** — thay toàn bộ `backend/app/dedupe.py`:

```python
"""So khớp trùng theo format: hash chính xác, cosine embedding, fallback trigram."""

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
    """Top 3 câu gần nhất cùng `format`; exact hash luôn được xét trước.

    Ngưỡng và fallback giữ nguyên spec 2026-11-16; chỉ đổi khoá so khớp từ
    `kind` sang `format`, nên cùng một câu chữ ở format khác không bị coi là trùng.
    """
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
        similarity = (1 - Question.embedding.cosine_distance(embedding)).label(
            "similarity"
        )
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

Nếu bước 3 đã đổi `dedupe.py` sang `Question`, file này thay thế nó (cùng ý nghĩa); mọi caller khác của `find_matches` (admin questions, check-duplicate của bước 3) phải truyền `format=` và `exclude_question_id=`: chạy `lsp references` trên `find_matches` rồi sửa chỗ còn lệch trước khi chạy test.

- [ ] **Step 4: Viết `run_job`** — trong `backend/app/generation.py` thay từ `async def _insert_candidate(` (sau `split_groups`) đến hết file:

```python
async def _stored_concepts(
    session: AsyncSession, job_id: int
) -> dict[str, tuple[str, str]]:
    """Title/summary đã lưu theo `concept_key`; job bị reclaim giữ nguyên bản đã có."""
    rows = await session.execute(
        select(
            GenerationCandidate.concept_key,
            GenerationCandidate.concept_title,
            GenerationCandidate.concept_summary,
        )
        .where(GenerationCandidate.job_id == job_id)
        .order_by(GenerationCandidate.id)
    )
    drafts: dict[str, tuple[str, str]] = {}
    for key, title, summary in rows:
        drafts.setdefault(key, (title, summary))
    return drafts


async def _insert_candidate(
    session: AsyncSession,
    *,
    job_id: int,
    draft: tuple[str, str],
    key: str,
    question: GeneratedQuestion,
) -> bool:
    """Chèn một candidate, bỏ qua nếu job đã có đúng nội dung đó.

    Trùng được xử lý ở tầng DB nên một job bị reclaim giữa đường chạy lại chunk
    đầu vẫn không nhân đôi candidate.
    """
    parsed = parse_content(question.format, question.content)
    statement = (
        pg_insert(GenerationCandidate)
        .values(
            job_id=job_id,
            format=question.format,
            mastery_level=question.mastery_level,
            level=question.level,
            concept_title=draft[0][:200],
            concept_summary=draft[1],
            concept_key=key,
            content=parsed.model_dump(),
            content_key=build_content_key(question.format, parsed),
            content_hash=content_hash(question.format, parsed),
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
        matches = await find_matches(
            session,
            format=candidate.format,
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

    Mỗi chunk commit riêng cùng `result`/`heartbeat_at`. Không có câu hỏi nào được
    tạo ở đây: admin phải commit candidate qua API duyệt. Một chunk sai schema hai
    lần làm job thất bại, nhưng candidate của các chunk trước được giữ và gắn điểm trùng.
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
    plan = split_groups(params.groups, len(chunks))
    drafts = await _stored_concepts(session, job.id)
    generated = 0
    duplicate_in_job = 0
    try:
        for chunk, groups in zip(chunks, plan, strict=True):
            if not groups:
                continue
            produced = await generate_chunk(
                llm, topic_name=topic.name, chunk=chunk, groups=groups
            )
            for entry in produced:
                key = concept_key(entry.title)
                draft = drafts.setdefault(key, (entry.title, entry.summary))
                for question in entry.questions:
                    if await _insert_candidate(
                        session, job_id=job.id, draft=draft, key=key, question=question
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
    except LlmError as exc:
        # The failing call happens before this chunk inserts anything and every
        # earlier chunk is already committed, so there is nothing to roll back
        # (a rollback would also expire `job` and break the lazy load below).
        if settings is not None:
            await annotate_candidates(
                session, job, embedder=embedder, settings=settings
            )
        raise GenerationError(str(exc)) from exc

    if settings is not None:
        await annotate_candidates(session, job, embedder=embedder, settings=settings)
    job.result = {
        "generated": generated,
        "duplicate_in_job": duplicate_in_job,
        "chunks_failed": 0,
    }
    await session.commit()
    return dict(job.result)
```

Cập nhật import đầu `generation.py`: `from app.llm import GeneratedQuestion, JsonLlm, LlmError, generate_chunk`.

Trong `backend/app/admin/jobs.py:104-111` đổi câu báo lỗi (assert `"giới hạn"` của test vẫn khớp):

```python
    if body.params.total > settings.max_job_items:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Tổng số câu {body.params.total} vượt giới hạn "
                f"{settings.max_job_items} mỗi job"
            ),
        )
```

- [ ] **Step 5: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_generation.py tests/test_dedupe_formats.py tests/test_jobs_api.py tests/test_generation_runner.py tests/test_generation_params.py tests/test_llm.py -q`
Expected: PASS. Test `test_a_chunk_that_fails_twice...` xác nhận `rows[0].blocking is True` (candidate `a?` trùng câu seed cùng format).

- [ ] **Step 6: Commit**

```bash
git add backend/app/generation.py backend/app/dedupe.py backend/app/admin/jobs.py \
  backend/tests/test_generation.py backend/tests/test_generation_runner.py \
  backend/tests/test_jobs_api.py backend/tests/test_dedupe_formats.py
git commit -m "feat(pipeline): generate concepts per chunk and dedupe per format"
```

---

### Task 5: API candidates và commit theo concept

**Files:**
- Modify (thay toàn bộ): `backend/app/admin/candidates.py`
- Modify (thay toàn bộ): `backend/tests/test_candidates_api.py`
- Modify (sinh lại): `docs/architecture/openapi.json`, `web/src/api/schema.d.ts`

**Interfaces:**
- Consumes: `GenerationCandidate` (Task 1); `find_matches(db, *, format, topic_id, key, content_hash_value, embedding, exclude_question_id=None, settings)` và `Match.as_dict()` (Task 4); `app.content.parse_content`, `content_hash`, `content_key`, `Format`, `Level`, `MasteryLevel` (bước 3); models `Concept(topic_id, title, summary)` và `Question(topic_id, concept_id, mastery_level, format, level, content, status, source_id, content_hash, content_key, embedding)` (bước 3); `tests.seed_pipeline.add_candidate(app, job_id, **overrides)`, `seed_question(...)` (Task 1); `tests.test_migrations.load_migration`.
- Produces (Task 6-8 và web dùng qua OpenAPI):
  - `GET /api/admin/jobs/{id}/candidates` → `list[CandidateOut]`; `CandidateOut {id, job_id, format, mastery_level, level, concept_title, concept_summary, concept_key, content, content_hash, status, similar: list[SimilarOut], similarity, blocking, question_id}`; `SimilarOut {question_id, topic_id, topic_name, level, format, title, status, similarity, source, same_topic, blocking}`.
  - `PATCH /api/admin/jobs/{id}/candidates/{cid}` body `CandidatePatch {level?, mastery_level?, content?}` → `CandidateOut` (format không đổi được ở đây; đổi format đi qua commit).
  - `POST /api/admin/jobs/{id}/commit` body `CommitIn {publish: bool = false, concepts: list[CommitConcept] (≥1)}`; `CommitConcept {concept: ConceptRef, questions: list[CommitQuestion]}`; `ConceptRef {id?: int, title?: str, summary: str = ""}` (đúng một trong `id` hoặc `title`); `CommitQuestion {candidate_id, include = true, format?, mastery_level?, level?, content?, force = false}`.
  - `CommitOut {saved: int, skipped: list[SkippedOut {candidate_id, reason, question_id?}], questions: list[CommittedQuestionOut], concepts_created: int}`; `CommittedQuestionOut {id, topic_id, concept_id, format, mastery_level, level, content, status, content_hash, source_id, created_at, updated_at}`.
  - Lỗi: 404 job không có; 409 job chưa `succeeded`; 422 concept id không tồn tại hoặc thuộc topic khác job, content sai schema, hoặc cảnh báo tương tự thiếu `force` (`detail = {message, candidate_id, matches}`).

- [ ] **Step 1: Viết test thất bại** — thay toàn bộ `backend/tests/test_candidates_api.py`:

```python
from sqlalchemy import func, select

from app.clock import utcnow
from app.models import Concept, GenerationCandidate, GenerationJob, Question
from tests.seed_pipeline import add_candidate, seed_question
from tests.test_migrations import load_migration

FLASHCARD = {"front": "Lãi kép là gì?", "back": "Lãi tính trên cả lãi cộng dồn."}
MCQ = {
    "prompt": "Lãi kép tính trên gì?",
    "options": ["gốc", "gốc và lãi"],
    "answer": "gốc và lãi",
    "explanation": "Cộng dồn.",
}
DEFAULT = [
    {"format": "flashcard", "content": FLASHCARD, "concept_summary": "Lãi trên lãi."},
    {"format": "mcq", "mastery_level": 2, "level": "medium", "content": MCQ},
]


async def _seed_job(app, make_topic, make_source, make_job, *, status="succeeded", candidates=None):
    topic = await make_topic("Tài chính")
    job = await make_job(source_id=(await make_source()).id, topic_id=topic.id)
    async with app.state.sessionmaker() as session:
        stored = await session.get(GenerationJob, job.id)
        stored.status = status
        stored.finished_at = utcnow() if status == "succeeded" else None
        await session.commit()
    rows = [
        await add_candidate(app, job.id, **fields)
        for fields in (DEFAULT if candidates is None else candidates)
    ]
    return job, topic, rows


def _body(rows, *, concept=None, publish=False, **entry):
    concept = concept or {"title": "Lãi kép", "summary": "Lãi trên lãi."}
    return {
        "publish": publish,
        "concepts": [
            {
                "concept": concept,
                "questions": [
                    {"candidate_id": row.id, "include": True, **entry} for row in rows
                ],
            }
        ],
    }


async def _count(app, model):
    async with app.state.sessionmaker() as session:
        return await session.scalar(select(func.count()).select_from(model))


async def _first(admin_client, job_id):
    response = await admin_client.get(f"/api/admin/jobs/{job_id}/candidates")
    assert response.status_code == 200
    return response.json()[0]


async def test_list_candidates_exposes_the_concept_draft(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, _ = await _seed_job(app, make_topic, make_source, make_job)

    candidates = (await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")).json()

    first = candidates[0]
    assert (first["format"], first["mastery_level"], first["level"]) == ("flashcard", 1, "easy")
    assert first["concept_title"] == "Lãi kép" and first["concept_summary"] == "Lãi trên lãi."
    assert len(first["concept_key"]) == 64 and first["question_id"] is None
    assert candidates[0]["concept_key"] == candidates[1]["concept_key"]
    detail = (await admin_client.get(f"/api/admin/jobs/{job.id}")).json()
    assert detail["candidate_count"] == 2


async def test_listing_a_migrated_candidate_with_legacy_similar_rows(
    admin_client, app, make_topic, make_source, make_job
):
    migration = load_migration("0012_candidate_concepts")
    legacy = [
        {
            "item_id": 7,
            "topic_id": 1,
            "topic_name": "T",
            "level": "easy",
            "kind": "question",
            "title": "2 + 2 bằng mấy?",
            "status": "published",
            "similarity": 0.95,
            "source": "embedding",
            "same_topic": True,
            "blocking": False,
        }
    ]
    job, _, _ = await _seed_job(
        app,
        make_topic,
        make_source,
        make_job,
        candidates=[{"format": "mcq", "mastery_level": 2, "content": MCQ,
                     "similar": migration._similar(legacy), "similarity": 0.95}],
    )

    response = await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")

    assert response.status_code == 200
    similar = response.json()[0]["similar"][0]
    assert (similar["question_id"], similar["format"]) == (7, "mcq")


async def test_patch_rejects_invalid_content_and_mastery(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, _ = await _seed_job(app, make_topic, make_source, make_job)
    url = f"/api/admin/jobs/{job.id}/candidates/{(await _first(admin_client, job.id))['id']}"

    assert (await admin_client.patch(url, json={"content": {"front": "", "back": "x"}})).status_code == 422
    assert (await admin_client.patch(url, json={"mastery_level": 5})).status_code == 422


async def test_patch_recomputes_hash_and_keeps_the_format(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(app, make_topic, make_source, make_job)
    before = await _first(admin_client, job.id)

    response = await admin_client.patch(
        f"/api/admin/jobs/{job.id}/candidates/{rows[0].id}",
        json={"content": {**FLASHCARD, "front": "Lãi kép nghĩa là gì?"}, "level": "hard", "mastery_level": 2},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["content_hash"] != before["content_hash"]
    assert (body["format"], body["level"], body["mastery_level"]) == ("flashcard", "hard", 2)


async def test_delete_hides_the_candidate_from_the_default_list(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(app, make_topic, make_source, make_job)

    response = await admin_client.delete(f"/api/admin/jobs/{job.id}/candidates/{rows[0].id}")

    assert response.status_code == 204
    remaining = (await admin_client.get(f"/api/admin/jobs/{job.id}/candidates")).json()
    assert [c["id"] for c in remaining] == [rows[1].id]


async def test_commit_creates_one_concept_with_draft_questions(
    admin_client, app, make_topic, make_source, make_job
):
    job, topic, rows = await _seed_job(app, make_topic, make_source, make_job)

    response = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=_body(rows))

    assert response.status_code == 200
    body = response.json()
    assert (body["saved"], body["concepts_created"], body["skipped"]) == (2, 1, [])
    async with app.state.sessionmaker() as session:
        concept = (await session.execute(select(Concept))).scalar_one()
        questions = list((await session.execute(select(Question).order_by(Question.id))).scalars())
        candidates = list((await session.execute(select(GenerationCandidate).order_by(GenerationCandidate.id))).scalars())
    assert (concept.topic_id, concept.title, concept.summary) == (topic.id, "Lãi kép", "Lãi trên lãi.")
    assert [(q.concept_id, q.format, q.mastery_level, q.status) for q in questions] == [
        (concept.id, "flashcard", 1, "draft"),
        (concept.id, "mcq", 2, "draft"),
    ]
    assert {q.source_id for q in questions} == {job.source_id}
    assert [(c.status, c.question_id) for c in candidates] == [("saved", questions[0].id), ("saved", questions[1].id)]
    assert [q["id"] for q in body["questions"]] == [q.id for q in questions]


async def test_commit_into_an_existing_concept_creates_no_new_one(
    admin_client, app, make_topic, make_source, make_job
):
    job, topic, rows = await _seed_job(app, make_topic, make_source, make_job)
    other = await seed_question(
        app, topic_id=topic.id, format="flashcard", content={"front": "Khác", "back": "x"}
    )

    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json=_body(rows, concept={"id": other.concept_id}),
    )

    assert response.status_code == 200
    assert response.json()["concepts_created"] == 0
    assert await _count(app, Concept) == 1
    async with app.state.sessionmaker() as session:
        in_concept = await session.scalar(
            select(func.count()).select_from(Question).where(Question.concept_id == other.concept_id)
        )
    assert in_concept == 3


async def test_commit_rejects_a_concept_of_another_topic_and_saves_nothing(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(app, make_topic, make_source, make_job)
    elsewhere = await make_topic("Đầu tư")
    foreign = await seed_question(
        app, topic_id=elsewhere.id, format="flashcard", content={"front": "Khác", "back": "x"}
    )

    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit", json=_body(rows, concept={"id": foreign.concept_id})
    )
    missing = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit", json=_body(rows, concept={"id": 99999})
    )

    assert response.status_code == 422 and missing.status_code == 422
    assert await _count(app, Question) == 1
    async with app.state.sessionmaker() as session:
        statuses = {c.status for c in (await session.execute(select(GenerationCandidate))).scalars()}
    assert statuses == {"pending"}


async def test_a_concept_needs_exactly_one_of_id_or_title(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(app, make_topic, make_source, make_job)

    for concept in ({}, {"id": 1, "title": "x"}, {"title": "   "}):
        response = await admin_client.post(
            f"/api/admin/jobs/{job.id}/commit", json=_body(rows, concept=concept)
        )
        assert response.status_code == 422, concept


async def test_a_second_commit_is_idempotent_and_creates_no_empty_concept(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(app, make_topic, make_source, make_job)
    payload = _body(rows)
    first = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)

    second = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)

    assert first.json()["saved"] == 2
    assert second.status_code == 200
    assert (second.json()["saved"], second.json()["concepts_created"], second.json()["skipped"]) == (0, 0, [])
    assert await _count(app, Concept) == 1
    assert await _count(app, Question) == 2


async def test_a_new_concept_is_not_created_when_every_question_is_a_duplicate(
    admin_client, app, make_topic, make_source, make_job
):
    job, topic, rows = await _seed_job(
        app, make_topic, make_source, make_job, candidates=[{"format": "flashcard", "content": FLASHCARD}]
    )
    existing = await seed_question(app, topic_id=topic.id, format="flashcard", content=FLASHCARD)

    response = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=_body(rows))

    assert response.status_code == 200
    body = response.json()
    assert (body["saved"], body["concepts_created"]) == (0, 0)
    assert body["skipped"] == [{"candidate_id": rows[0].id, "reason": "duplicate", "question_id": existing.id}]
    assert await _count(app, Concept) == 1
    assert await _count(app, Question) == 1


async def test_publish_applies_only_to_the_questions_just_committed(
    admin_client, app, make_topic, make_source, make_job
):
    job, topic, rows = await _seed_job(app, make_topic, make_source, make_job)
    draft = await seed_question(
        app, topic_id=topic.id, format="flashcard", content={"front": "Nháp", "back": "x"}, status="draft"
    )

    response = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=_body(rows, publish=True))

    assert {q["status"] for q in response.json()["questions"]} == {"published"}
    async with app.state.sessionmaker() as session:
        assert (await session.get(Question, draft.id)).status == "draft"


async def test_cross_topic_duplicate_needs_force(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(
        app, make_topic, make_source, make_job, candidates=[{"format": "flashcard", "content": FLASHCARD}]
    )
    elsewhere = await make_topic("Đầu tư")
    await seed_question(app, topic_id=elsewhere.id, format="flashcard", content=FLASHCARD)

    blocked = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=_body(rows))
    forced = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=_body(rows, force=True))

    assert blocked.status_code == 422
    assert blocked.json()["detail"]["candidate_id"] == rows[0].id
    assert blocked.json()["detail"]["matches"][0]["same_topic"] is False
    assert (forced.status_code, forced.json()["saved"]) == (200, 1)


async def test_edits_in_the_commit_body_override_the_candidate(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(
        app, make_topic, make_source, make_job, candidates=[{"format": "flashcard", "content": FLASHCARD}]
    )
    edited = {
        "prompt": "Giải thích lãi kép.",
        "reference_answer": "Lãi sinh lãi.",
        "key_points": ["gốc", "lãi"],
        "explanation": "",
    }

    response = await admin_client.post(
        f"/api/admin/jobs/{job.id}/commit",
        json=_body(rows, format="short_answer", mastery_level=3, level="hard", content=edited),
    )

    assert response.status_code == 200
    question = response.json()["questions"][0]
    assert (question["format"], question["mastery_level"], question["level"]) == ("short_answer", 3, "hard")
    assert question["content"]["key_points"] == ["gốc", "lãi"]


async def test_one_invalid_question_rolls_back_the_whole_commit(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(app, make_topic, make_source, make_job)
    payload = _body(rows)
    payload["concepts"][0]["questions"][1]["content"] = {**MCQ, "answer": "9"}

    response = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)

    assert response.status_code == 422
    assert await _count(app, Concept) == 0
    assert await _count(app, Question) == 0


async def test_excluded_candidates_are_discarded_and_unknown_ids_reported(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(app, make_topic, make_source, make_job)
    payload = _body(rows[:1])
    payload["concepts"][0]["questions"] += [
        {"candidate_id": rows[1].id, "include": False},
        {"candidate_id": 99999, "include": True},
    ]

    response = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=payload)

    body = response.json()
    assert body["saved"] == 1
    assert body["skipped"] == [{"candidate_id": 99999, "reason": "missing", "question_id": None}]
    async with app.state.sessionmaker() as session:
        assert (await session.get(GenerationCandidate, rows[1].id)).status == "discarded"


async def test_commit_requires_a_finished_job(
    admin_client, app, make_topic, make_source, make_job
):
    job, _, rows = await _seed_job(app, make_topic, make_source, make_job, status="running")

    response = await admin_client.post(f"/api/admin/jobs/{job.id}/commit", json=_body(rows))

    assert response.status_code == 409
    assert await _count(app, Question) == 0
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `cd backend && uv run pytest tests/test_candidates_api.py -q`
Expected: FAIL. `app/admin/candidates.py` còn dùng `Item`, `candidate.kind`, nên ngay lúc import (`ImportError: cannot import name 'Item'`) hoặc 422 vì body `concepts` chưa được nhận.

- [ ] **Step 3: Viết router** — thay toàn bộ `backend/app/admin/candidates.py`:

```python
"""Duyệt candidate: sửa, bỏ và commit thành concept + question."""

from datetime import datetime
from typing import Any, Literal, Self

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import require_admin
from app.clock import utcnow
from app.config import Settings
from app.content import (
    Format,
    Level,
    MasteryLevel,
    content_hash,
    parse_content,
)
from app.content import content_key as build_content_key
from app.db import get_db
from app.dedupe import find_matches
from app.embeddings import EmbeddingError
from app.models import Concept, GenerationCandidate, GenerationJob, Question

router = APIRouter(
    prefix="/api/admin/jobs", tags=["admin"], dependencies=[Depends(require_admin)]
)

CandidateStatus = Literal["pending", "saved", "discarded"]


class SimilarOut(BaseModel):
    question_id: int
    topic_id: int
    topic_name: str
    level: str
    format: str
    title: str
    status: str
    similarity: float
    source: str
    same_topic: bool
    blocking: bool


class CandidateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    job_id: int
    format: str
    mastery_level: int
    level: str
    concept_title: str
    concept_summary: str
    concept_key: str
    content: dict[str, Any]
    content_hash: str
    status: str
    similar: list[SimilarOut]
    similarity: float | None
    blocking: bool
    question_id: int | None


class CandidatePatch(BaseModel):
    level: Level | None = None
    mastery_level: MasteryLevel | None = None
    content: dict[str, Any] | None = None


class ConceptRef(BaseModel):
    """Concept có sẵn (`id`) hoặc concept mới (`title` + `summary`)."""

    id: int | None = None
    title: str | None = Field(default=None, max_length=200)
    summary: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def _exactly_one_of_id_or_title(self) -> Self:
        if self.title is not None:
            self.title = self.title.strip()
        if (self.id is None) == (not self.title):
            raise ValueError("concept needs exactly one of id or a non-empty title")
        return self


class CommitQuestion(BaseModel):
    candidate_id: int
    include: bool = True
    format: Format | None = None
    mastery_level: MasteryLevel | None = None
    level: Level | None = None
    content: dict[str, Any] | None = None
    force: bool = False


class CommitConcept(BaseModel):
    concept: ConceptRef
    questions: list[CommitQuestion]


class CommitIn(BaseModel):
    publish: bool = False
    concepts: list[CommitConcept] = Field(min_length=1)


class SkippedOut(BaseModel):
    candidate_id: int
    reason: str
    question_id: int | None = None


class CommittedQuestionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    topic_id: int
    concept_id: int
    format: str
    mastery_level: int
    level: str
    content: dict[str, Any]
    status: str
    content_hash: str
    source_id: int | None
    created_at: datetime
    updated_at: datetime


class CommitOut(BaseModel):
    saved: int
    skipped: list[SkippedOut]
    questions: list[CommittedQuestionOut]
    concepts_created: int


def _validated(fmt: str, raw: dict[str, Any]) -> Any:
    try:
        return parse_content(fmt, raw)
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


async def _get_job(db: AsyncSession, job_id: int) -> GenerationJob:
    job = await db.get(GenerationJob, job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


async def _embedding_or_none(request: Request, texts: list[str]) -> list[float] | None:
    embedder = getattr(request.app.state, "embedder", None)
    if embedder is None or not texts:
        return None
    try:
        return (await embedder.embed(texts))[0]
    except EmbeddingError:
        return None


async def _annotate(
    db: AsyncSession,
    candidate: GenerationCandidate,
    *,
    job: GenerationJob,
    settings: Settings,
) -> None:
    matches = await find_matches(
        db,
        format=candidate.format,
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


@router.get("/{job_id}/candidates", response_model=list[CandidateOut])
async def list_candidates(
    job_id: int,
    status: CandidateStatus | None = None,
    db: AsyncSession = Depends(get_db),
) -> list[GenerationCandidate]:
    await _get_job(db, job_id)
    statement = (
        select(GenerationCandidate)
        .where(GenerationCandidate.job_id == job_id)
        .order_by(GenerationCandidate.id)
    )
    if status is None:
        statement = statement.where(GenerationCandidate.status != "discarded")
    else:
        statement = statement.where(GenerationCandidate.status == status)
    return list((await db.execute(statement)).scalars())


@router.patch("/{job_id}/candidates/{candidate_id}", response_model=CandidateOut)
async def patch_candidate(
    job_id: int,
    candidate_id: int,
    body: CandidatePatch,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> GenerationCandidate:
    job = await _get_job(db, job_id)
    candidate = await db.get(GenerationCandidate, candidate_id)
    if candidate is None or candidate.job_id != job_id:
        raise HTTPException(status_code=404, detail="Candidate not found")
    if candidate.status != "pending":
        raise HTTPException(status_code=409, detail="Candidate already reviewed")

    if body.level is not None:
        candidate.level = body.level
    if body.mastery_level is not None:
        candidate.mastery_level = body.mastery_level
    if body.content is not None:
        parsed = _validated(candidate.format, body.content)
        candidate.content = parsed.model_dump()
        candidate.content_key = build_content_key(candidate.format, parsed)
        candidate.content_hash = content_hash(candidate.format, parsed)
        candidate.embedding = await _embedding_or_none(request, [candidate.content_key])
    await _annotate(db, candidate, job=job, settings=request.app.state.settings)
    await db.commit()
    await db.refresh(candidate)
    return candidate


@router.delete("/{job_id}/candidates/{candidate_id}", status_code=204)
async def discard_candidate(
    job_id: int, candidate_id: int, db: AsyncSession = Depends(get_db)
) -> Response:
    await _get_job(db, job_id)
    candidate = await db.get(GenerationCandidate, candidate_id)
    if candidate is None or candidate.job_id != job_id:
        raise HTTPException(status_code=404, detail="Candidate not found")
    if candidate.status == "saved":
        raise HTTPException(status_code=409, detail="Candidate already saved")
    candidate.status = "discarded"
    await db.commit()
    return Response(status_code=204)


async def _existing_concepts(
    db: AsyncSession, body: CommitIn, job: GenerationJob
) -> dict[int, Concept]:
    """Mọi concept có sẵn được nhắc tới phải tồn tại và thuộc topic của job."""
    found: dict[int, Concept] = {}
    for group in body.concepts:
        concept_id = group.concept.id
        if concept_id is None or concept_id in found:
            continue
        concept = await db.get(Concept, concept_id)
        if concept is None or concept.topic_id != job.topic_id:
            raise HTTPException(
                status_code=422,
                detail=f"Concept {concept_id} không thuộc chủ đề của job",
            )
        found[concept_id] = concept
    return found


@router.post("/{job_id}/commit", response_model=CommitOut)
async def commit(
    job_id: int,
    body: CommitIn,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> CommitOut:
    job = await _get_job(db, job_id)
    if job.status != "succeeded":
        raise HTTPException(status_code=409, detail="Job has not finished generating")
    settings: Settings = request.app.state.settings

    candidates = {
        candidate.id: candidate
        for candidate in (
            await db.execute(
                select(GenerationCandidate).where(GenerationCandidate.job_id == job_id)
            )
        ).scalars()
    }
    existing = await _existing_concepts(db, body, job)
    saved = 0
    concepts_created = 0
    skipped: list[SkippedOut] = []
    created: list[Question] = []

    for group in body.concepts:
        concept = existing.get(group.concept.id) if group.concept.id else None
        new_concept = False
        saved_here = 0

        for entry in group.questions:
            candidate = candidates.get(entry.candidate_id)
            if candidate is None:
                skipped.append(
                    SkippedOut(candidate_id=entry.candidate_id, reason="missing")
                )
                continue
            if not entry.include:
                if candidate.status == "pending":
                    candidate.status = "discarded"
                continue
            if candidate.status == "saved":
                continue

            fmt = entry.format or candidate.format
            parsed = _validated(fmt, entry.content or candidate.content)
            key = build_content_key(fmt, parsed)
            digest = content_hash(fmt, parsed)
            vector = candidate.embedding
            if entry.content is not None or fmt != candidate.format:
                vector = await _embedding_or_none(request, [key])

            matches = await find_matches(
                db,
                format=fmt,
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

            if concept is None:
                # Created on the first question that is really inserted, so a
                # group whose questions are all duplicates leaves no empty concept.
                concept = Concept(
                    topic_id=job.topic_id,
                    title=group.concept.title or "",
                    summary=group.concept.summary,
                )
                db.add(concept)
                await db.flush()
                new_concept = True

            statement = (
                pg_insert(Question)
                .values(
                    topic_id=job.topic_id,
                    concept_id=concept.id,
                    mastery_level=entry.mastery_level or candidate.mastery_level,
                    format=fmt,
                    level=entry.level or candidate.level,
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
                candidate.status = "discarded"
                skipped.append(
                    SkippedOut(candidate_id=candidate.id, reason="duplicate")
                )
                continue
            candidate.status = "saved"
            candidate.question_id = question.id
            saved += 1
            saved_here += 1
            created.append(question)

        if new_concept and concept is not None:
            if saved_here == 0:
                # Lost every insert to a concurrent commit: no empty concept.
                await db.delete(concept)
            else:
                concepts_created += 1

    job.reviewed_at = job.reviewed_at or utcnow()
    await db.commit()
    for question in created:
        await db.refresh(question)
    return CommitOut(
        saved=saved,
        skipped=skipped,
        questions=[CommittedQuestionOut.model_validate(q) for q in created],
        concepts_created=concepts_created,
    )
```

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `cd backend && uv run pytest tests/test_candidates_api.py tests/test_generation.py tests/test_jobs_api.py -q`
Expected: PASS.

- [ ] **Step 5: Sinh lại hợp đồng API**

Run: `make openapi && pnpm --dir web run gen:api`
Expected: `docs/architecture/openapi.json` và `web/src/api/schema.d.ts` đổi: `JobCreate.params` có `groups`, `CandidateOut` có `format/mastery_level/concept_*/question_id`, `CommitIn.concepts`, `CommitOut.concepts_created`/`questions`. `pnpm --dir web run check:contract` vẫn xanh (không đổi đường dẫn). `pnpm --dir web run typecheck` **đỏ** ở `JobForm.tsx`, `ReviewModal.tsx`, `CandidateEditor.tsx`, `lib/candidates.ts`: Task 6-8 sửa; không deploy giữa Task 5 và Task 8.

- [ ] **Step 6: Chạy check backend**

Run: `make check-backend`
Expected: ruff + mypy xanh trên toàn backend. Nếu mypy báo `find_matches` thiếu `format=` ở caller của bước 3 (admin questions), sửa caller theo Task 4 Step 3.

- [ ] **Step 7: Commit**

```bash
git add backend/app/admin/candidates.py backend/tests/test_candidates_api.py \
  docs/architecture/openapi.json web/src/api/schema.d.ts
git commit -m "feat(pipeline): review and commit candidates by concept"
```

---

### Task 6: `lib/jobGroups.ts` và `JobForm` bảng nhóm

**Files:**
- Create: `web/src/lib/jobGroups.ts`, `web/src/lib/jobGroups.test.ts`
- Modify: `web/src/lib/jobs.ts:54-62` (`requestedTotal` đọc `params.groups`), `web/src/lib/jobs.test.ts:44` (`params` mẫu)
- Modify (thay toàn bộ): `web/src/components/admin/JobForm.tsx`

**Interfaces:**
- Consumes: `web/src/api/types.ts` `JobCreate` (sinh lại ở Task 5: `params.groups`); `web/src/lib/levels.ts` `LEVELS`, `Level`; `web/src/lib/numbers.ts` `parseWhole`; `adminApi.createJob`, `adminApi.topics`, `qk` (đã có); `docs/architecture/openapi.json` (schema `GenerationGroup` do Task 5 xuất).
- Produces (Task 7 dùng):
  - `FORMATS: readonly ["flashcard","vocab","mcq","true_false","short_answer","scenario"]`, `type GroupFormat`, `FORMAT_LABELS: Record<GroupFormat, string>`.
  - `MASTERY_LEVELS: readonly [1,2,3,4]`, `type Mastery`, `MASTERY_LABELS: Record<Mastery, string>`.
  - `MAX_GROUP_COUNT = 50`, `MAX_JOB_QUESTIONS = 50`.
  - `interface GroupRow { key: number; format: GroupFormat; mastery: Mastery; level: Level; count: string }`.
  - `interface GroupPayload { format: GroupFormat; mastery_level: Mastery; level: Level; count: number }`.
  - `FULL_SET_PRESET: readonly GroupPayload[]` (đúng bảng spec), `presetRows(): GroupRow[]` (key 1..4), `newRow(key: number): GroupRow`.
  - `interface GroupsCheck { payload: GroupPayload[]; total: number; rowErrors: Record<number, string>; error: string | null; ok: boolean }`, `validateGroups(rows: readonly GroupRow[], maxTotal?: number): GroupsCheck`.
  - `JobForm` props không đổi: `{ source: { id: number; chars: number; preview?: string }; onCreated: (jobId: number) => void }`.

- [ ] **Step 1: Viết test thất bại** — tạo `web/src/lib/jobGroups.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FORMATS,
  FULL_SET_PRESET,
  MASTERY_LEVELS,
  MAX_GROUP_COUNT,
  MAX_JOB_QUESTIONS,
  newRow,
  presetRows,
  validateGroups,
  type GroupRow,
} from "./jobGroups";
import { LEVELS } from "./levels";

const row = (key: number, patch: Partial<GroupRow> = {}): GroupRow => ({
  key,
  format: "flashcard",
  mastery: 1,
  level: "easy",
  count: "1",
  ...patch,
});

describe("preset", () => {
  it("is exactly the full set from the spec", () => {
    expect(FULL_SET_PRESET).toEqual([
      { format: "flashcard", mastery_level: 1, level: "easy", count: 5 },
      { format: "mcq", mastery_level: 2, level: "medium", count: 5 },
      { format: "short_answer", mastery_level: 3, level: "medium", count: 3 },
      { format: "scenario", mastery_level: 4, level: "hard", count: 2 },
    ]);
  });

  it("fills the table with four valid rows totalling 15", () => {
    const check = validateGroups(presetRows());
    expect(check.ok).toBe(true);
    expect(check.total).toBe(15);
    expect(check.payload).toEqual(FULL_SET_PRESET);
  });
});

describe("validateGroups mirrors the backend rules", () => {
  it("needs at least one group", () => {
    const check = validateGroups([]);
    expect(check.ok).toBe(false);
    expect(check.error).toMatch(/ít nhất một nhóm/);
  });

  it.each(["", "0", "51", "-1", "2.5", "abc"])("rejects count %j on its row", (count) => {
    const check = validateGroups([row(1, { count })]);
    expect(check.ok).toBe(false);
    expect(check.rowErrors[1]).toMatch(/1\.\.50/);
  });

  it("accepts the boundary counts 1 and 50", () => {
    expect(validateGroups([row(1, { count: "1" })]).ok).toBe(true);
    expect(validateGroups([row(1, { count: "50" })]).ok).toBe(true);
  });

  it("flags the second row of a repeated (format, mastery, level) triple", () => {
    const check = validateGroups([row(1), row(2), row(3, { level: "hard" })]);
    expect(check.ok).toBe(false);
    expect(check.rowErrors).toEqual({ 2: expect.stringMatching(/Trùng/) });
  });

  it("allows the same format at another mastery level or difficulty", () => {
    expect(validateGroups([row(1), row(2, { mastery: 2 }), row(3, { level: "hard" })]).ok).toBe(true);
  });

  it("rejects a total above 50 without blaming a single row", () => {
    const check = validateGroups([
      row(1, { count: "30" }),
      row(2, { format: "mcq", mastery: 2, count: "21" }),
    ]);
    expect(check.ok).toBe(false);
    expect(check.total).toBe(51);
    expect(check.error).toMatch(/51/);
    expect(check.rowErrors).toEqual({});
  });

  it("honours a lower server limit", () => {
    const rows = [row(1, { count: "10" })];
    expect(validateGroups(rows, 10).ok).toBe(true);
    expect(validateGroups(rows, 9).ok).toBe(false);
  });

  it("starts a new row as a valid mcq group", () => {
    expect(validateGroups([newRow(7)]).ok).toBe(true);
  });
});

describe("constants stay in step with the API schema", () => {
  const schema = JSON.parse(
    readFileSync(new URL("../../../docs/architecture/openapi.json", import.meta.url), "utf8"),
  ).components.schemas as Record<string, any>;
  const name = Object.keys(schema).find((key) => key.startsWith("GenerationGroup"));
  const group = schema[name ?? ""]?.properties;

  it("exposes the GenerationGroup schema", () => {
    expect(name).toBeDefined();
  });

  it("uses the same formats, mastery levels, levels and count limits", () => {
    expect([...FORMATS]).toEqual(group.format.enum);
    expect([...MASTERY_LEVELS]).toEqual(group.mastery_level.enum);
    expect([...LEVELS]).toEqual(group.level.enum);
    expect(group.count.minimum).toBe(1);
    expect(group.count.maximum).toBe(MAX_GROUP_COUNT);
    expect(MAX_JOB_QUESTIONS).toBe(50);
  });
});
```

Trong `web/src/lib/jobs.test.ts` đổi `params` của `describe("progressOf")` (dòng 44):

```ts
  const params = {
    groups: [
      { format: "flashcard", mastery_level: 1, level: "easy", count: 20 },
      { format: "mcq", mastery_level: 2, level: "hard", count: 30 },
    ],
  };
```

và dòng `params: { levels: [] }` thành `params: { groups: [] }`.

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `pnpm --dir web exec vitest run src/lib/jobGroups.test.ts src/lib/jobs.test.ts`
Expected: FAIL. `jobGroups.test.ts` không import được `./jobGroups`; `jobs.test.ts` fail ở `progressOf` (`total` là 0 vì `requestedTotal` còn đọc `levels`).

- [ ] **Step 3: Viết code**

Tạo `web/src/lib/jobGroups.ts`:

```ts
import { LEVELS, type Level } from "./levels";
import { parseWhole } from "./numbers";

export const FORMATS = ["flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario"] as const;
export type GroupFormat = (typeof FORMATS)[number];

export const FORMAT_LABELS: Record<GroupFormat, string> = {
  flashcard: "Flashcard",
  vocab: "Từ vựng",
  mcq: "Trắc nghiệm",
  true_false: "Đúng / Sai",
  short_answer: "Trả lời ngắn",
  scenario: "Tình huống",
};

export const MASTERY_LEVELS = [1, 2, 3, 4] as const;
export type Mastery = (typeof MASTERY_LEVELS)[number];

export const MASTERY_LABELS: Record<Mastery, string> = {
  1: "1 · Nhận diện",
  2: "2 · Nhớ lại",
  3: "3 · Hiểu bản chất",
  4: "4 · Vận dụng",
};

// Same limits as backend/app/generation.py (GenerationGroup, JobParams).
export const MAX_GROUP_COUNT = 50;
export const MAX_JOB_QUESTIONS = 50;

/** One editable table row; `count` stays text so a half-typed number is not lost. */
export interface GroupRow {
  key: number;
  format: GroupFormat;
  mastery: Mastery;
  level: Level;
  count: string;
}

export interface GroupPayload {
  format: GroupFormat;
  mastery_level: Mastery;
  level: Level;
  count: number;
}

/** "Bộ đầy đủ" (spec 9.1): the default of Paste & Generate and the JobForm preset button. */
export const FULL_SET_PRESET: readonly GroupPayload[] = [
  { format: "flashcard", mastery_level: 1, level: "easy", count: 5 },
  { format: "mcq", mastery_level: 2, level: "medium", count: 5 },
  { format: "short_answer", mastery_level: 3, level: "medium", count: 3 },
  { format: "scenario", mastery_level: 4, level: "hard", count: 2 },
];

export function presetRows(): GroupRow[] {
  return FULL_SET_PRESET.map((group, index) => ({
    key: index + 1,
    format: group.format,
    mastery: group.mastery_level,
    level: group.level,
    count: String(group.count),
  }));
}

export function newRow(key: number): GroupRow {
  return { key, format: "mcq", mastery: 2, level: "medium", count: "5" };
}

export interface GroupsCheck {
  payload: GroupPayload[];
  total: number;
  rowErrors: Record<number, string>;
  error: string | null;
  ok: boolean;
}

export function validateGroups(rows: readonly GroupRow[], maxTotal: number = MAX_JOB_QUESTIONS): GroupsCheck {
  const payload: GroupPayload[] = [];
  const rowErrors: Record<number, string> = {};
  const seen = new Set<string>();
  let total = 0;
  for (const row of rows) {
    const count = parseWhole(row.count);
    if (count === null || count < 1 || count > MAX_GROUP_COUNT) {
      rowErrors[row.key] = `Số câu phải là số nguyên 1..${MAX_GROUP_COUNT}.`;
      continue;
    }
    total += count;
    const triple = `${row.format}|${row.mastery}|${row.level}`;
    if (seen.has(triple)) {
      rowErrors[row.key] = "Trùng (dạng, mức, độ khó) với một dòng phía trên.";
      continue;
    }
    seen.add(triple);
    payload.push({ format: row.format, mastery_level: row.mastery, level: row.level, count });
  }
  let error: string | null = null;
  if (rows.length === 0) error = "Cần ít nhất một nhóm.";
  else if (total > maxTotal) error = `Tổng ${total} câu vượt giới hạn ${maxTotal} mỗi job.`;
  return { payload, total, rowErrors, error, ok: error === null && Object.keys(rowErrors).length === 0 };
}

export { LEVELS };
```

Trong `web/src/lib/jobs.ts` thay `requestedTotal` (dòng 54-62):

```ts
/** Requested total from `params.groups`, tolerant of a malformed payload. */
export function requestedTotal(params: unknown): number {
  const groups = record(params)?.["groups"];
  if (!Array.isArray(groups)) return 0;
  return groups.reduce((sum, entry) => {
    const count = record(entry)?.["count"];
    return sum + (typeof count === "number" && count > 0 ? count : 0);
  }, 0);
}
```

Thay toàn bộ `web/src/components/admin/JobForm.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import {
  FORMATS,
  FORMAT_LABELS,
  LEVELS,
  MASTERY_LABELS,
  MASTERY_LEVELS,
  MAX_JOB_QUESTIONS,
  newRow,
  presetRows,
  validateGroups,
  type GroupFormat,
  type GroupRow,
  type Mastery,
} from "../../lib/jobGroups";
import type { Level } from "../../lib/levels";
import { Button } from "../ui/button";
import { Input, Select } from "../ui/field";
import { ErrorNote } from "../ui";
import { useToast } from "../ui/Toast";

export function JobForm({
  source,
  onCreated,
}: {
  source: { id: number; chars: number; preview?: string };
  onCreated: (jobId: number) => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [topicId, setTopicId] = useState("");
  const nextKey = useRef(2);
  const [rows, setRows] = useState<GroupRow[]>([newRow(1)]);
  const check = validateGroups(rows);

  const patch = (key: number, change: Partial<GroupRow>) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...change } : row)));

  const applyPreset = () => {
    const preset = presetRows();
    nextKey.current = preset.length + 1;
    setRows(preset);
  };

  const create = useMutation({
    mutationFn: () =>
      adminApi.createJob({
        source_id: source.id,
        topic_id: Number(topicId),
        params: { groups: check.payload },
      }),
    onSuccess: (job) => {
      toast.show(`Đã tạo job #${job.id}`);
      void client.invalidateQueries({ queryKey: qk.admin.jobs });
      onCreated(job.id);
    },
  });

  return (
    <section className="grid gap-3 rounded-lg border border-line bg-surface p-4">
      <div>
        <h2 className="text-sm font-semibold">Sinh từ nguồn #{source.id}</h2>
        <p className="text-[12px] text-muted">{source.chars.toLocaleString("vi-VN")} ký tự</p>
      </div>
      {source.preview ? (
        <p className="max-h-32 overflow-auto rounded-md bg-surface-2 p-2 text-[12px] text-muted">{source.preview}</p>
      ) : null}
      <label className="grid gap-1 text-[13px]">
        <span className="font-medium">Chủ đề</span>
        <Select value={topicId} onChange={(event) => setTopicId(event.target.value)}>
          <option value="">Chọn chủ đề</option>
          {topics.data?.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.name}
            </option>
          ))}
        </Select>
      </label>

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-medium">Nhóm câu hỏi</span>
          <Button size="sm" variant="secondary" onClick={applyPreset}>
            Bộ đầy đủ
          </Button>
        </div>
        {rows.map((row, index) => (
          <div key={row.key} className="grid gap-1 rounded-md border border-line p-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Select
                aria-label={`Dạng câu dòng ${index + 1}`}
                value={row.format}
                onChange={(event) => patch(row.key, { format: event.target.value as GroupFormat })}
              >
                {FORMATS.map((format) => (
                  <option key={format} value={format}>
                    {FORMAT_LABELS[format]}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={`Mức làm chủ dòng ${index + 1}`}
                value={row.mastery}
                onChange={(event) => patch(row.key, { mastery: Number(event.target.value) as Mastery })}
              >
                {MASTERY_LEVELS.map((mastery) => (
                  <option key={mastery} value={mastery}>
                    {MASTERY_LABELS[mastery]}
                  </option>
                ))}
              </Select>
              <Select
                aria-label={`Độ khó dòng ${index + 1}`}
                value={row.level}
                onChange={(event) => patch(row.key, { level: event.target.value as Level })}
              >
                {LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </Select>
              <div className="flex items-center gap-1">
                <Input
                  aria-label={`Số câu dòng ${index + 1}`}
                  className="h-8 min-h-8 text-[13px]"
                  inputMode="numeric"
                  value={row.count}
                  invalid={Boolean(check.rowErrors[row.key])}
                  onChange={(event) => patch(row.key, { count: event.target.value })}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Xoá dòng ${index + 1}`}
                  onClick={() => setRows((current) => current.filter((entry) => entry.key !== row.key))}
                >
                  ×
                </Button>
              </div>
            </div>
            {check.rowErrors[row.key] ? (
              <p role="alert" className="text-[12px] text-danger">
                {check.rowErrors[row.key]}
              </p>
            ) : null}
          </div>
        ))}
        <div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setRows((current) => [...current, newRow(nextKey.current)]);
              nextKey.current += 1;
            }}
          >
            + Thêm nhóm
          </Button>
        </div>
      </div>

      <p className="text-[12px] text-muted">
        Tổng {check.total} câu (tối đa {MAX_JOB_QUESTIONS} mỗi job). Kết quả vào job chờ duyệt, chưa vào kho câu hỏi.
      </p>
      {check.error ? (
        <p role="alert" className="text-[12px] text-danger">
          {check.error}
        </p>
      ) : null}
      <Button size="sm" disabled={!topicId || !check.ok} loading={create.isPending} onClick={() => create.mutate()}>
        Tạo job
      </Button>
      <ErrorNote error={create.error} />
    </section>
  );
}
```

Dòng cuối `export { LEVELS };` trong `jobGroups.ts` cho phép `JobForm` import `LEVELS` từ một chỗ; nếu muốn bỏ re-export thì import `LEVELS` từ `../../lib/levels` trong `JobForm` và xoá dòng đó, hai cách đều pass test.

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `pnpm --dir web exec vitest run src/lib/jobGroups.test.ts src/lib/jobs.test.ts && pnpm --dir web run typecheck`
Expected: Vitest PASS. `typecheck` còn lỗi ở `ReviewModal.tsx`, `CandidateEditor.tsx`, `lib/candidates.ts` (Task 8) nhưng **không** còn lỗi ở `JobForm.tsx`/`jobGroups.ts`/`jobs.ts`; kiểm bằng `pnpm --dir web run typecheck 2>&1 | grep -E "JobForm|jobGroups|lib/jobs"` không in gì.

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/jobGroups.ts web/src/lib/jobGroups.test.ts web/src/lib/jobs.ts \
  web/src/lib/jobs.test.ts web/src/components/admin/JobForm.tsx
git commit -m "feat(web): job groups table with full-set preset"
```

---

### Task 7: Paste & Generate

**Files:**
- Create: `web/src/lib/pasteGenerate.ts`, `web/src/lib/pasteGenerate.test.ts`
- Create: `web/src/components/admin/PasteGenerate.tsx`
- Modify: `web/src/pages/admin/Sources.tsx:188-200` (gắn `PasteGenerate` dưới `PageHeader`)

**Interfaces:**
- Consumes: `FULL_SET_PRESET`, `GroupPayload` (Task 6); `adminApi.sourceFromText(text) -> Source`, `adminApi.createJob(body) -> Job`, `adminApi.job(id) -> Job`, `adminApi.topics`, `qk.admin.topics`, `qk.admin.jobs`; `jobRefetchInterval(job)` từ `web/src/lib/jobs.ts`; `Job` type (có `status`, `candidate_count`, `error`).
- Produces:
  - `LAST_TOPIC_KEY = "quizz.admin.lastTopic"`.
  - `type TopicStorage = Pick<Storage, "getItem" | "setItem">`.
  - `readLastTopic(storage: TopicStorage | null, topicIds: readonly number[]) -> string` (id dạng chuỗi; `""` khi chưa lưu, hỏng, hoặc topic không còn).
  - `rememberTopic(storage: TopicStorage | null, topicId: number) -> void` (nuốt lỗi của storage).
  - `canGenerate(input: { text: string; topicId: string; busy: boolean }) -> boolean`.
  - `presetGroups() -> GroupPayload[]` (bản sao của `FULL_SET_PRESET`).
  - `type PasteOutcome = { kind: "waiting" } | { kind: "review" } | { kind: "empty" } | { kind: "failed"; message: string }`; `pasteOutcome(job: Pick<Job, "status" | "candidate_count" | "error">) -> PasteOutcome`.
  - Component `PasteGenerate({ onReview }: { onReview: (job: Job) => void })`.

Không thêm endpoint: component chỉ ghép `POST /api/admin/sources/text` rồi `POST /api/admin/jobs` với preset, poll job bằng `GET /api/admin/jobs/{id}`.

- [ ] **Step 1: Viết test thất bại** — tạo `web/src/lib/pasteGenerate.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { FULL_SET_PRESET } from "./jobGroups";
import {
  LAST_TOPIC_KEY,
  canGenerate,
  pasteOutcome,
  presetGroups,
  readLastTopic,
  rememberTopic,
  type TopicStorage,
} from "./pasteGenerate";

function memory(initial: Record<string, string> = {}): TopicStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe("remembered topic", () => {
  it("round-trips the last topic used", () => {
    const storage = memory();
    rememberTopic(storage, 7);
    expect(storage.data[LAST_TOPIC_KEY]).toBe("7");
    expect(readLastTopic(storage, [3, 7, 9])).toBe("7");
  });

  it("is empty before anything was stored", () => {
    expect(readLastTopic(memory(), [1, 2])).toBe("");
  });

  it("ignores a topic that was deleted since", () => {
    expect(readLastTopic(memory({ [LAST_TOPIC_KEY]: "7" }), [1, 2])).toBe("");
  });

  it.each(["abc", "", "7.5", "-1", "1e3"])("ignores a garbage value %j", (value) => {
    expect(readLastTopic(memory({ [LAST_TOPIC_KEY]: value }), [7, 1000])).toBe("");
  });

  it("works without any storage and never throws when the storage does", () => {
    const broken: TopicStorage = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(readLastTopic(null, [1])).toBe("");
    expect(readLastTopic(broken, [1])).toBe("");
    expect(() => rememberTopic(null, 1)).not.toThrow();
    expect(() => rememberTopic(broken, 1)).not.toThrow();
  });
});

describe("canGenerate", () => {
  it("needs pasted text, a topic and no request in flight", () => {
    expect(canGenerate({ text: "Lãi kép", topicId: "3", busy: false })).toBe(true);
    expect(canGenerate({ text: "   \n ", topicId: "3", busy: false })).toBe(false);
    expect(canGenerate({ text: "Lãi kép", topicId: "", busy: false })).toBe(false);
    expect(canGenerate({ text: "Lãi kép", topicId: "3", busy: true })).toBe(false);
  });
});

describe("presetGroups", () => {
  it("is the full set, as a copy callers may not corrupt", () => {
    const groups = presetGroups();
    expect(groups).toEqual(FULL_SET_PRESET);
    groups[0]!.count = 99;
    expect(FULL_SET_PRESET[0]!.count).toBe(5);
  });
});

describe("pasteOutcome", () => {
  it("keeps waiting while the job is queued or running", () => {
    expect(pasteOutcome({ status: "queued", candidate_count: 0, error: null })).toEqual({ kind: "waiting" });
    expect(pasteOutcome({ status: "running", candidate_count: 3, error: null })).toEqual({ kind: "waiting" });
  });

  it("opens the review when the job produced candidates", () => {
    expect(pasteOutcome({ status: "succeeded", candidate_count: 15, error: null })).toEqual({ kind: "review" });
  });

  it("does not open an empty review", () => {
    expect(pasteOutcome({ status: "succeeded", candidate_count: 0, error: null })).toEqual({ kind: "empty" });
  });

  it("reports why the job failed, with a fallback", () => {
    expect(pasteOutcome({ status: "failed", candidate_count: 2, error: "LLM timeout" })).toEqual({
      kind: "failed",
      message: "LLM timeout",
    });
    expect(pasteOutcome({ status: "failed", candidate_count: 0, error: null })).toEqual({
      kind: "failed",
      message: "không rõ",
    });
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `pnpm --dir web exec vitest run src/lib/pasteGenerate.test.ts`
Expected: FAIL, không import được `./pasteGenerate`.

- [ ] **Step 3: Viết code**

Tạo `web/src/lib/pasteGenerate.ts`:

```ts
import type { Job } from "../api/types";
import { FULL_SET_PRESET, type GroupPayload } from "./jobGroups";

export const LAST_TOPIC_KEY = "quizz.admin.lastTopic";

export type TopicStorage = Pick<Storage, "getItem" | "setItem">;

/** Last topic Paste & Generate used, as a select value; "" when unusable or deleted. */
export function readLastTopic(storage: TopicStorage | null, topicIds: readonly number[]): string {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(LAST_TOPIC_KEY) ?? null;
  } catch {
    return "";
  }
  if (raw === null || !/^\d+$/.test(raw)) return "";
  return topicIds.includes(Number(raw)) ? raw : "";
}

/** Best effort: private mode or a full quota must not block generating. */
export function rememberTopic(storage: TopicStorage | null, topicId: number): void {
  try {
    storage?.setItem(LAST_TOPIC_KEY, String(topicId));
  } catch {
    // ignored on purpose
  }
}

export function canGenerate(input: { text: string; topicId: string; busy: boolean }): boolean {
  return !input.busy && input.text.trim() !== "" && input.topicId !== "";
}

export function presetGroups(): GroupPayload[] {
  return FULL_SET_PRESET.map((group) => ({ ...group }));
}

export type PasteOutcome =
  | { kind: "waiting" }
  | { kind: "review" }
  | { kind: "empty" }
  | { kind: "failed"; message: string };

/** What the Paste & Generate box does with the job it is polling. */
export function pasteOutcome(job: Pick<Job, "status" | "candidate_count" | "error">): PasteOutcome {
  if (job.status === "queued" || job.status === "running") return { kind: "waiting" };
  if (job.status === "failed") return { kind: "failed", message: job.error ?? "không rõ" };
  return job.candidate_count > 0 ? { kind: "review" } : { kind: "empty" };
}
```

Tạo `web/src/components/admin/PasteGenerate.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { Job } from "../../api/types";
import { jobRefetchInterval } from "../../lib/jobs";
import { canGenerate, pasteOutcome, presetGroups, readLastTopic, rememberTopic } from "../../lib/pasteGenerate";
import { Button } from "../ui/button";
import { Select, Textarea } from "../ui/field";
import { ErrorNote } from "../ui";
import { useToast } from "../ui/Toast";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** Paste text, pick a topic, get the full-set job (spec 9.1) and land in the review. */
export function PasteGenerate({ onReview }: { onReview: (job: Job) => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [text, setText] = useState("");
  const [topicId, setTopicId] = useState("");
  const [jobId, setJobId] = useState<number | null>(null);
  const handled = useRef<number | null>(null);

  useEffect(() => {
    // Restore once, after topics load, and never override a choice already made.
    if (topics.data && topicId === "") {
      setTopicId(readLastTopic(storage(), topics.data.map((topic) => topic.id)));
    }
  }, [topics.data, topicId]);

  const start = useMutation({
    mutationFn: async () => {
      const source = await adminApi.sourceFromText(text);
      return adminApi.createJob({
        source_id: source.id,
        topic_id: Number(topicId),
        params: { groups: presetGroups() },
      });
    },
    onSuccess: (job) => {
      rememberTopic(storage(), Number(topicId));
      handled.current = null;
      setJobId(job.id);
      setText("");
      void client.invalidateQueries({ queryKey: qk.admin.sources });
      void client.invalidateQueries({ queryKey: qk.admin.jobs });
    },
  });

  const job = useQuery({
    queryKey: ["admin", "job", jobId],
    queryFn: () => adminApi.job(jobId as number),
    enabled: jobId !== null,
    refetchInterval: (query) => jobRefetchInterval(query.state.data),
    staleTime: 0,
  });

  const outcome = job.data ? pasteOutcome(job.data) : null;

  useEffect(() => {
    if (!job.data || !outcome || outcome.kind === "waiting" || handled.current === job.data.id) return;
    handled.current = job.data.id;
    void client.invalidateQueries({ queryKey: qk.admin.jobs });
    if (outcome.kind === "review") onReview(job.data);
    else if (outcome.kind === "empty") toast.show("Job xong nhưng không có câu nào để duyệt", "warn");
    else toast.show(`Job lỗi: ${outcome.message}`, "danger");
  }, [job.data, outcome, client, onReview, toast]);

  const waiting = jobId !== null && (outcome === null || outcome.kind === "waiting");
  const busy = start.isPending || waiting;

  return (
    <section className="grid gap-3 rounded-lg border border-line bg-surface p-4" aria-label="Paste & Generate">
      <div>
        <h2 className="text-sm font-semibold">Paste &amp; Generate</h2>
        <p className="text-[12px] text-muted">
          Dán văn bản, chọn chủ đề: sinh bộ đầy đủ (5 flashcard, 5 trắc nghiệm, 3 trả lời ngắn, 2 tình huống) rồi mở màn duyệt.
        </p>
      </div>
      <Textarea
        aria-label="Văn bản dán"
        className="min-h-28"
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="Dán đoạn văn bản cần học…"
      />
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Chủ đề của văn bản dán</span>
          <Select value={topicId} onChange={(event) => setTopicId(event.target.value)}>
            <option value="">Chọn chủ đề</option>
            {topics.data?.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name}
              </option>
            ))}
          </Select>
        </label>
        <Button
          size="sm"
          disabled={!canGenerate({ text, topicId, busy })}
          loading={busy}
          onClick={() => start.mutate()}
        >
          Dán &amp; sinh
        </Button>
        {waiting ? (
          <span role="status" className="text-[12px] text-muted">
            Đang sinh job #{jobId}…
          </span>
        ) : null}
      </div>
      <ErrorNote error={start.error ?? job.error} />
    </section>
  );
}
```

Trong `web/src/pages/admin/Sources.tsx` thêm import cạnh các import component admin:

```tsx
import { PasteGenerate } from "../../components/admin/PasteGenerate";
```

và chèn ngay sau thẻ `PageHeader` (dòng 190-198):

```tsx
      <PasteGenerate onReview={setReviewJob} />
```

Nếu job đã `succeeded` do `useEffect` tự mở của trang (dòng 64-76) bắt trước, `setReviewJob` chạy hai lần với cùng job; modal chỉ mở một lần vì cùng `open`.

- [ ] **Step 4: Chạy test, xác nhận pass**

Run: `pnpm --dir web exec vitest run src/lib/pasteGenerate.test.ts src/lib/jobGroups.test.ts`
Expected: PASS. (`pnpm --dir web run typecheck` vẫn đỏ ở `ReviewModal`/`CandidateEditor`/`lib/candidates.ts`, chờ Task 8.)

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/pasteGenerate.ts web/src/lib/pasteGenerate.test.ts \
  web/src/components/admin/PasteGenerate.tsx web/src/pages/admin/Sources.tsx
git commit -m "feat(web): Paste & Generate box with remembered topic"
```

---

### Task 8: `ReviewModal` nhóm theo concept

**Files:**
- Modify (thay toàn bộ): `web/src/lib/candidates.ts`, `web/src/lib/candidates.test.ts`
- Create: `web/src/components/admin/ConceptPicker.tsx`
- Modify (thay toàn bộ): `web/src/components/admin/ReviewModal.tsx`, `web/src/components/admin/CandidateEditor.tsx`

**Interfaces:**
- Consumes:
  - `Candidate`, `CommitBody`, `CommitResult` (`web/src/api/types.ts`, suy từ schema đã sinh lại ở Task 5); `adminApi.candidates(jobId)`, `adminApi.patchCandidate(jobId, candidateId, body)`, `adminApi.discardCandidate`, `adminApi.commitJob(jobId, body)`; `api` từ `web/src/api/client.ts`; `ApiError` (`.status`, `.detail`) từ `web/src/api/errors.ts`; `Level`, `LEVELS`.
  - Từ bước 3 (hợp đồng roadmap: `QuestionEditor`, `QuestionDrawer`, `lib/questionForm.ts`). **Hình dạng prop không nằm trong roadmap**, plan này giả định `QuestionEditor` giữ prop của `ItemEditor` hiện tại (`web/src/components/admin/ItemEditor.tsx:36-61`) với `item`→`question`, `excludeItemId`→`excludeQuestionId`, `onOpenItem`→`onOpenQuestion`, thêm `initialMastery?: number`, `onDraft?: (level, mastery, content) => void` và `saveOverride` nhận `{level, mastery_level, content, force}`; `QuestionDrawer` giữ prop của `ItemDrawer` (`questionId`, `onClose`, `onOpenQuestion`). Step 0 dưới đây buộc đối chiếu trước khi viết; nếu khác thì chỉ sửa `CandidateEditor.tsx` (bộ chuyển đổi duy nhất), không sửa `QuestionEditor`.
- Produces:
  - `lib/candidates.ts`: `CandidateDraft {mastery_level: number; level: Level; content: Record<string, unknown>}`; `ConceptGroup {key: string; title: string; summary: string; candidates: Candidate[]}`; `ConceptChoice = {mode: "new"; title: string; summary: string} | {mode: "existing"; id: number | null}`; `groupByConcept(candidates) -> ConceptGroup[]`; `defaultChoice(group) -> ConceptChoice`; `initialSelection(candidates) -> Set<number>`; `setGroupSelected(selected, group, checked) -> Set<number>`; `groupState(group, selected) -> "all" | "some" | "none"`; `selectAll(candidates) -> Set<number>`; `excludeBlocking(selected, candidates) -> Set<number>`; `buildCommitConcepts(groups, choices, selected, forced, drafts) -> CommitBody["concepts"]`; `commitProblems(groups, choices, selected) -> string[]`; `candidateTitle(candidate) -> string`; `similarCandidateId(detail: unknown) -> number | null`.
  - `ConceptPicker({ topicId, group, choice, onChange })`.
  - `ReviewModal({ job, open, onClose })` (prop không đổi).

- [ ] **Step 0: Đối chiếu bước 3**

Run: `grep -n "export function QuestionEditor" -A 30 web/src/components/admin/QuestionEditor.tsx | head -60; grep -n "export function QuestionDrawer" -A 12 web/src/components/admin/QuestionDrawer.tsx`
Expected: in ra prop thực tế. So với giả định ở **Consumes**; chỉ khác tên thì sửa phần `<QuestionEditor …/>` và `<QuestionDrawer …/>` trong code Step 3 bên dưới cho khớp, giữ nguyên mọi hàm trong `lib/candidates.ts`.

- [ ] **Step 1: Viết test thất bại** — thay toàn bộ `web/src/lib/candidates.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { Candidate } from "../api/types";
import {
  buildCommitConcepts,
  candidateTitle,
  commitProblems,
  defaultChoice,
  excludeBlocking,
  groupByConcept,
  groupState,
  initialSelection,
  selectAll,
  setGroupSelected,
  similarCandidateId,
  type CandidateDraft,
  type ConceptChoice,
} from "./candidates";

function candidate(id: number, key: string, patch: Partial<Candidate> = {}): Candidate {
  return {
    id,
    job_id: 1,
    format: "flashcard",
    mastery_level: 1,
    level: "easy",
    concept_title: `Concept ${key}`,
    concept_summary: `Tóm tắt ${key}`,
    concept_key: key,
    content: { front: `Câu ${id}`, back: "x" },
    content_hash: `h${id}`,
    status: "pending",
    similar: [],
    similarity: null,
    blocking: false,
    question_id: null,
    ...patch,
  } as Candidate;
}

const list = [
  candidate(1, "a"),
  candidate(2, "b"),
  candidate(3, "a", { format: "mcq", mastery_level: 2 }),
  candidate(4, "a", { blocking: true }),
];

describe("groupByConcept", () => {
  it("groups by concept_key in first-seen order, keeping the first title and summary", () => {
    const groups = groupByConcept([
      candidate(1, "a", { concept_title: "Lãi kép" }),
      candidate(2, "b"),
      candidate(3, "a", { concept_title: "lãi  kép (bản khác)" }),
    ]);

    expect(groups.map((g) => [g.key, g.title, g.candidates.map((c) => c.id)])).toEqual([
      ["a", "Lãi kép", [1, 3]],
      ["b", "Concept b", [2]],
    ]);
  });

  it("returns nothing for no candidates", () => {
    expect(groupByConcept([])).toEqual([]);
  });
});

describe("selection", () => {
  it("starts with every pending, non-duplicate candidate selected", () => {
    const withSaved = [...list, candidate(5, "b", { status: "saved" })];
    expect([...initialSelection(withSaved)].sort()).toEqual([1, 2, 3]);
  });

  it("selects or clears one concept without touching the others", () => {
    const groups = groupByConcept(list);
    const cleared = setGroupSelected(new Set([1, 2, 3]), groups[0]!, false);
    expect([...cleared]).toEqual([2]);
    const filled = setGroupSelected(cleared, groups[0]!, true);
    expect([...filled].sort()).toEqual([1, 2, 3, 4]);
  });

  it("reports all, some or none for a concept header checkbox", () => {
    const group = groupByConcept(list)[0]!;
    expect(groupState(group, new Set([1, 3, 4]))).toBe("all");
    expect(groupState(group, new Set([1]))).toBe("some");
    expect(groupState(group, new Set([2]))).toBe("none");
  });

  it("bulk include selects every pending candidate and bulk exclude drops the duplicates", () => {
    expect([...selectAll(list)].sort()).toEqual([1, 2, 3, 4]);
    expect([...excludeBlocking(new Set([1, 2, 3, 4]), list)].sort()).toEqual([1, 2, 3]);
  });
});

describe("buildCommitConcepts", () => {
  const groups = groupByConcept(list);

  it("sends a new concept with its questions and the include flags", () => {
    const body = buildCommitConcepts(groups, new Map(), new Set([1, 3]), new Set(), new Map());

    expect(body).toEqual([
      {
        concept: { title: "Concept a", summary: "Tóm tắt a" },
        questions: [
          { candidate_id: 1, include: true, force: false },
          { candidate_id: 3, include: true, force: false },
          { candidate_id: 4, include: false, force: false },
        ],
      },
      {
        concept: { title: "Concept b", summary: "Tóm tắt b" },
        questions: [{ candidate_id: 2, include: false, force: false }],
      },
    ]);
  });

  it("sends the edited title and summary, trimmed", () => {
    const choices = new Map<string, ConceptChoice>([
      ["a", { mode: "new", title: "  Lãi kép  ", summary: "Lãi trên lãi" }],
    ]);

    const body = buildCommitConcepts(groups, choices, new Set([1]), new Set(), new Map());

    expect(body[0]!.concept).toEqual({ title: "Lãi kép", summary: "Lãi trên lãi" });
  });

  it("points at an existing concept by id and drops the draft title", () => {
    const choices = new Map<string, ConceptChoice>([["a", { mode: "existing", id: 12 }]]);

    const body = buildCommitConcepts(groups, choices, new Set([1]), new Set(), new Map());

    expect(body[0]!.concept).toEqual({ id: 12 });
  });

  it("falls back to the draft title when an unselected concept was left blank", () => {
    const choices = new Map<string, ConceptChoice>([["b", { mode: "new", title: "   ", summary: "" }]]);

    const body = buildCommitConcepts(groups, choices, new Set([1]), new Set(), new Map());

    expect(body[1]!.concept).toEqual({ title: "Concept b", summary: "" });
  });

  it("carries an unsaved edit and a force flag so Lưu does not drop them", () => {
    const drafts = new Map<number, CandidateDraft>([
      [3, { mastery_level: 3, level: "hard", content: { prompt: "sửa" } }],
    ]);

    const body = buildCommitConcepts(groups, new Map(), new Set([1, 3]), new Set([3]), drafts);

    expect(body[0]!.questions[1]).toEqual({
      candidate_id: 3,
      include: true,
      force: true,
      mastery_level: 3,
      level: "hard",
      content: { prompt: "sửa" },
    });
  });

  it("leaves already saved candidates out of the payload", () => {
    const body = buildCommitConcepts(
      groupByConcept([candidate(1, "a"), candidate(2, "a", { status: "saved" })]),
      new Map(),
      new Set([1]),
      new Set(),
      new Map(),
    );

    expect(body[0]!.questions.map((q) => q.candidate_id)).toEqual([1]);
  });
});

describe("commitProblems", () => {
  const groups = groupByConcept(list);

  it("accepts the defaults", () => {
    expect(commitProblems(groups, new Map(), new Set([1, 2]))).toEqual([]);
  });

  it("asks for a title only for a new concept that has selected questions", () => {
    const blank = new Map<string, ConceptChoice>([
      ["a", { mode: "new", title: " ", summary: "" }],
      ["b", { mode: "new", title: " ", summary: "" }],
    ]);

    expect(commitProblems(groups, blank, new Set([1]))).toEqual(['Concept "Concept a" cần có tên.']);
  });

  it("rejects an over-long title or summary", () => {
    const long = new Map<string, ConceptChoice>([
      ["a", { mode: "new", title: "x".repeat(201), summary: "" }],
      ["b", { mode: "new", title: "ok", summary: "y".repeat(2001) }],
    ]);

    expect(commitProblems(groups, long, new Set([1, 2]))).toEqual([
      'Tên concept "Concept a" dài quá 200 ký tự.',
      'Tóm tắt concept "Concept b" dài quá 2000 ký tự.',
    ]);
  });

  it("asks to pick a concept when 'existing' has no selection yet", () => {
    const pending = new Map<string, ConceptChoice>([["a", { mode: "existing", id: null }]]);

    expect(commitProblems(groups, pending, new Set([1]))).toEqual([
      'Chọn concept có sẵn cho "Concept a".',
    ]);
  });
});

describe("defaultChoice", () => {
  it("starts as a new concept named after the draft", () => {
    expect(defaultChoice(groupByConcept(list)[0]!)).toEqual({
      mode: "new",
      title: "Concept a",
      summary: "Tóm tắt a",
    });
  });
});

describe("candidateTitle", () => {
  it.each([
    [{ format: "flashcard", content: { front: "Mặt trước" } }, "Mặt trước"],
    [{ format: "vocab", content: { word: "interest", part_of_speech: "noun" } }, "interest (noun)"],
    [{ format: "mcq", content: { prompt: "Hỏi?" } }, "Hỏi?"],
    [{ format: "true_false", content: { prompt: "Đúng?" } }, "Đúng?"],
    [{ format: "short_answer", content: { prompt: "Giải thích" } }, "Giải thích"],
    [{ format: "scenario", content: { situation: "Bạn có 10 triệu", prompt: "Làm gì?" } }, "Bạn có 10 triệu"],
  ])("titles %j", (partial, title) => {
    expect(candidateTitle(partial as Pick<Candidate, "format" | "content">)).toBe(title);
  });

  it("is empty for a malformed content instead of throwing", () => {
    expect(candidateTitle({ format: "mcq", content: {} })).toBe("");
  });
});

describe("similarCandidateId", () => {
  it("reads the candidate a 422 similar-question error is about", () => {
    expect(similarCandidateId({ message: "x", candidate_id: 9, matches: [{}] })).toBe(9);
  });

  it("ignores other 422 bodies", () => {
    expect(similarCandidateId("Invalid")).toBeNull();
    expect(similarCandidateId({ message: "Invalid content", errors: [] })).toBeNull();
    expect(similarCandidateId({ candidate_id: "9", matches: [] })).toBeNull();
    expect(similarCandidateId(null)).toBeNull();
  });
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `pnpm --dir web exec vitest run src/lib/candidates.test.ts`
Expected: FAIL, `groupByConcept is not a function` (hàm chưa có trong `lib/candidates.ts` cũ).

- [ ] **Step 3: Viết code**

Thay toàn bộ `web/src/lib/candidates.ts`:

```ts
import type { Candidate, CommitBody } from "../api/types";
import type { Level } from "./levels";

export interface CandidateDraft {
  mastery_level: number;
  level: Level;
  content: Record<string, unknown>;
}

export interface ConceptGroup {
  key: string;
  title: string;
  summary: string;
  candidates: Candidate[];
}

export type ConceptChoice =
  | { mode: "new"; title: string; summary: string }
  | { mode: "existing"; id: number | null };

const MAX_TITLE = 200;
const MAX_SUMMARY = 2000;

/** Candidates of one job grouped by `concept_key`; the first draft title and summary win. */
export function groupByConcept(candidates: readonly Candidate[]): ConceptGroup[] {
  const groups = new Map<string, ConceptGroup>();
  for (const candidate of candidates) {
    const group = groups.get(candidate.concept_key);
    if (group) group.candidates.push(candidate);
    else {
      groups.set(candidate.concept_key, {
        key: candidate.concept_key,
        title: candidate.concept_title,
        summary: candidate.concept_summary,
        candidates: [candidate],
      });
    }
  }
  return [...groups.values()];
}

export function defaultChoice(group: ConceptGroup): ConceptChoice {
  return { mode: "new", title: group.title, summary: group.summary };
}

const pending = (candidate: Candidate) => candidate.status === "pending";

export function initialSelection(candidates: readonly Candidate[]): Set<number> {
  return new Set(candidates.filter((c) => pending(c) && !c.blocking).map((c) => c.id));
}

export function selectAll(candidates: readonly Candidate[]): Set<number> {
  return new Set(candidates.filter(pending).map((c) => c.id));
}

export function excludeBlocking(selected: ReadonlySet<number>, candidates: readonly Candidate[]): Set<number> {
  const blocking = new Set(candidates.filter((c) => c.blocking).map((c) => c.id));
  return new Set([...selected].filter((id) => !blocking.has(id)));
}

export function setGroupSelected(selected: ReadonlySet<number>, group: ConceptGroup, checked: boolean): Set<number> {
  const next = new Set(selected);
  for (const candidate of group.candidates.filter(pending)) {
    if (checked) next.add(candidate.id);
    else next.delete(candidate.id);
  }
  return next;
}

export function groupState(group: ConceptGroup, selected: ReadonlySet<number>): "all" | "some" | "none" {
  const open = group.candidates.filter(pending);
  const chosen = open.filter((c) => selected.has(c.id)).length;
  if (chosen === 0) return "none";
  return chosen === open.length ? "all" : "some";
}

type CommitConcept = CommitBody["concepts"][number];

/**
 * One `concepts[]` entry per group. Every pending candidate is listed with its include
 * flag, so unticked ones are discarded server-side, and an unsaved edit travels in the
 * payload instead of being silently dropped.
 */
export function buildCommitConcepts(
  groups: readonly ConceptGroup[],
  choices: ReadonlyMap<string, ConceptChoice>,
  selected: ReadonlySet<number>,
  forced: ReadonlySet<number>,
  drafts: ReadonlyMap<number, CandidateDraft>,
): CommitConcept[] {
  return groups.map((group) => {
    const choice = choices.get(group.key) ?? defaultChoice(group);
    const concept: CommitConcept["concept"] =
      choice.mode === "existing" && choice.id !== null
        ? { id: choice.id }
        : {
            title: (choice.mode === "new" ? choice.title.trim() : "") || group.title,
            summary: choice.mode === "new" ? choice.summary.trim() : group.summary,
          };
    return {
      concept,
      questions: group.candidates.filter(pending).map((candidate) => {
        const draft = drafts.get(candidate.id);
        return {
          candidate_id: candidate.id,
          include: selected.has(candidate.id),
          force: forced.has(candidate.id),
          ...(draft ? { mastery_level: draft.mastery_level, level: draft.level, content: draft.content } : {}),
        } as CommitConcept["questions"][number];
      }),
    };
  });
}

/** Reasons Lưu must stay disabled; only concepts that will really receive questions count. */
export function commitProblems(
  groups: readonly ConceptGroup[],
  choices: ReadonlyMap<string, ConceptChoice>,
  selected: ReadonlySet<number>,
): string[] {
  const problems: string[] = [];
  for (const group of groups) {
    if (!group.candidates.some((c) => pending(c) && selected.has(c.id))) continue;
    const choice = choices.get(group.key) ?? defaultChoice(group);
    if (choice.mode === "existing") {
      if (choice.id === null) problems.push(`Chọn concept có sẵn cho "${group.title}".`);
      continue;
    }
    const title = choice.title.trim();
    if (title === "") problems.push(`Concept "${group.title}" cần có tên.`);
    else if (title.length > MAX_TITLE) problems.push(`Tên concept "${group.title}" dài quá ${MAX_TITLE} ký tự.`);
    if (choice.summary.trim().length > MAX_SUMMARY) {
      problems.push(`Tóm tắt concept "${group.title}" dài quá ${MAX_SUMMARY} ký tự.`);
    }
  }
  return problems;
}

function text(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

/** One-line title of a candidate question, by format. */
export function candidateTitle(candidate: Pick<Candidate, "format" | "content">): string {
  const { format, content } = candidate;
  if (format === "flashcard") return text(content, "front");
  if (format === "vocab") return `${text(content, "word")} (${text(content, "part_of_speech")})`;
  if (format === "scenario") return text(content, "situation");
  return text(content, "prompt");
}

/** Candidate id behind a 422 "similar questions" error, or null for any other 422. */
export function similarCandidateId(detail: unknown): number | null {
  if (typeof detail !== "object" || detail === null) return null;
  const { candidate_id: id, matches } = detail as { candidate_id?: unknown; matches?: unknown };
  return typeof id === "number" && Array.isArray(matches) ? id : null;
}
```

Test `commitProblems` ở trên dùng "Concept a"/"Concept b" làm `group.title` (lấy từ `concept_title` của candidate đầu tiên), khớp thông điệp trong code.

Tạo `web/src/components/admin/ConceptPicker.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { ConceptChoice, ConceptGroup } from "../../lib/candidates";
import { Input, Select, Textarea } from "../ui/field";

interface ConceptOption {
  id: number;
  title: string;
}

/** Name the concept a group of candidates will join: a new one or one already in the topic. */
export function ConceptPicker({
  topicId,
  group,
  choice,
  onChange,
}: {
  topicId: number;
  group: ConceptGroup;
  choice: ConceptChoice;
  onChange: (choice: ConceptChoice) => void;
}) {
  const options = useQuery({
    queryKey: ["admin", "concepts", "options", topicId],
    queryFn: () => api.get<ConceptOption[]>("/api/admin/concepts", { topic_id: topicId }),
  });

  return (
    <fieldset className="grid gap-2 rounded-md border border-line p-3">
      <legend className="px-1 text-[13px] font-medium">Concept: {group.title}</legend>
      <div className="flex gap-4 text-[13px]" role="radiogroup" aria-label="Chọn concept">
        <label className="flex items-center gap-1">
          <input
            type="radio"
            name={`concept-mode-${group.key}`}
            checked={choice.mode === "new"}
            onChange={() => onChange({ mode: "new", title: group.title, summary: group.summary })}
          />
          Tạo concept mới
        </label>
        <label className="flex items-center gap-1">
          <input
            type="radio"
            name={`concept-mode-${group.key}`}
            checked={choice.mode === "existing"}
            onChange={() => onChange({ mode: "existing", id: null })}
          />
          Dùng concept có sẵn
        </label>
      </div>
      {choice.mode === "new" ? (
        <>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Tên concept</span>
            <Input
              value={choice.title}
              invalid={choice.title.trim() === ""}
              onChange={(event) => onChange({ ...choice, title: event.target.value })}
            />
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Tóm tắt</span>
            <Textarea
              value={choice.summary}
              onChange={(event) => onChange({ ...choice, summary: event.target.value })}
            />
          </label>
        </>
      ) : (
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Concept trong chủ đề</span>
          <Select
            value={choice.id ?? ""}
            onChange={(event) =>
              onChange({ mode: "existing", id: event.target.value === "" ? null : Number(event.target.value) })
            }
          >
            <option value="">Chọn concept</option>
            {options.data?.map((option) => (
              <option key={option.id} value={option.id}>
                {option.title}
              </option>
            ))}
          </Select>
        </label>
      )}
    </fieldset>
  );
}
```

Thay toàn bộ `web/src/components/admin/CandidateEditor.tsx`:

```tsx
import { adminApi } from "../../api/endpoints";
import type { AdminQuestion, Candidate } from "../../api/types";
import type { CandidateDraft } from "../../lib/candidates";
import type { Level } from "../../lib/levels";
import { QuestionEditor } from "./QuestionEditor";

function asQuestion(candidate: Candidate, topicId: number): AdminQuestion {
  const now = new Date().toISOString();
  return {
    id: candidate.id,
    topic_id: topicId,
    concept_id: 0,
    format: candidate.format,
    mastery_level: candidate.mastery_level,
    level: candidate.level,
    content: candidate.content,
    status: candidate.status,
    content_hash: candidate.content_hash,
    source_id: null,
    created_at: now,
    updated_at: now,
  } as AdminQuestion;
}

/** The step-3 question form, saving to a candidate (PATCH) instead of a question. */
export function CandidateEditor({
  jobId,
  topicId,
  candidate,
  onSaved,
  onDiscard,
  draft,
  onDraft,
  onOpenQuestion,
}: {
  jobId: number;
  topicId: number;
  candidate: Candidate;
  onSaved: (candidate: Candidate) => void;
  onDiscard: () => void;
  draft?: CandidateDraft;
  onDraft?: (draft: CandidateDraft) => void;
  onOpenQuestion?: (questionId: number) => void;
}) {
  return (
    <QuestionEditor
      key={candidate.id}
      question={asQuestion(candidate, topicId)}
      excludeQuestionId={null}
      savedMessage="Đã lưu bản nháp"
      onDiscard={onDiscard}
      onOpenQuestion={onOpenQuestion}
      initialLevel={draft?.level as Level | undefined}
      initialMastery={draft?.mastery_level}
      initialContent={draft?.content}
      onDraft={onDraft ? (level, mastery, content) => onDraft({ level, mastery_level: mastery, content }) : undefined}
      saveOverride={async ({ level, mastery_level, content }) => {
        const next = await adminApi.patchCandidate(jobId, candidate.id, { level, mastery_level, content });
        return next as unknown as AdminQuestion;
      }}
      onSaved={(next) => onSaved(next as unknown as Candidate)}
    />
  );
}
```

Thay toàn bộ `web/src/components/admin/ReviewModal.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminApi } from "../../api/endpoints";
import { ApiError, messageFor } from "../../api/errors";
import type { Candidate, Job } from "../../api/types";
import {
  buildCommitConcepts,
  candidateTitle,
  commitProblems,
  defaultChoice,
  excludeBlocking,
  groupByConcept,
  groupState,
  initialSelection,
  selectAll,
  setGroupSelected,
  similarCandidateId,
  type CandidateDraft,
  type ConceptChoice,
} from "../../lib/candidates";
import { FORMAT_LABELS, type GroupFormat } from "../../lib/jobGroups";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Modal } from "../ui/Modal";
import { useToast } from "../ui/Toast";
import { useConfirm } from "../ui/Confirm";
import { CandidateEditor } from "./CandidateEditor";
import { ConceptPicker } from "./ConceptPicker";
import { EmptyState } from "./EmptyState";
import { QuestionDrawer } from "./QuestionDrawer";

export function ReviewModal({
  job,
  open,
  onClose,
}: {
  job: Job | null;
  open: boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const jobId = job?.id ?? 0;
  const query = useQuery({
    queryKey: ["admin", "candidates", jobId],
    queryFn: () => adminApi.candidates(jobId),
    enabled: open && job !== null,
  });
  const [publish, setPublish] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [forced, setForced] = useState<Set<number>>(new Set());
  const [activeId, setActiveId] = useState<number | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [drafts, setDrafts] = useState<Map<number, CandidateDraft>>(new Map());
  const [choices, setChoices] = useState<Map<string, ConceptChoice>>(new Map());
  const [viewQuestionId, setViewQuestionId] = useState<number | null>(null);
  const initialized = useRef(false);

  const candidates = useMemo(() => query.data ?? [], [query.data]);
  const groups = useMemo(() => groupByConcept(candidates), [candidates]);
  const active = candidates.find((candidate) => candidate.id === activeId) ?? candidates[0] ?? null;
  const activeGroup = groups.find((group) => group.candidates.some((c) => c.id === active?.id)) ?? null;
  const problems = commitProblems(groups, choices, selected);

  useEffect(() => {
    // Seed once per open. Editing a candidate replaces query data and must not wipe
    // the boxes the admin already ticked or the concept names already typed.
    if (!open) {
      initialized.current = false;
      return;
    }
    if (!query.data || initialized.current) return;
    initialized.current = true;
    const seeded = groupByConcept(query.data);
    setSelected(initialSelection(query.data));
    setActiveId(query.data.find((candidate) => !candidate.blocking)?.id ?? query.data[0]?.id ?? null);
    setPublish(false);
    setForced(new Set());
    setDrafts(new Map());
    setChoices(new Map(seeded.map((group) => [group.key, defaultChoice(group)])));
  }, [open, query.data]);

  const rememberDraft = useCallback((id: number, draft: CandidateDraft) => {
    setDrafts((current) => new Map(current).set(id, draft));
  }, []);

  const commit = useMutation({
    mutationFn: (forcedIds: ReadonlySet<number>) =>
      adminApi.commitJob(jobId, {
        publish,
        concepts: buildCommitConcepts(groups, choices, selected, forcedIds, drafts),
      }),
    onSuccess: (result) => {
      const parts = [`Đã lưu ${result.saved} câu`];
      if (result.concepts_created > 0) parts.push(`${result.concepts_created} concept mới`);
      if (result.skipped.length > 0) parts.push(`bỏ ${result.skipped.length} câu trùng`);
      toast.show(parts.join(", "), result.skipped.length > 0 ? "warn" : "ok");
      void client.invalidateQueries({ queryKey: ["admin"] });
      onClose();
    },
    onError: (error) => {
      const id = error instanceof ApiError && error.status === 422 ? similarCandidateId(error.detail) : null;
      if (id !== null) {
        setForced((current) => new Set(current).add(id));
        setActiveId(id);
        toast.show("Có câu tương tự câu đã có. Xem lại rồi bấm Lưu lần nữa để giữ.", "warn");
        return;
      }
      toast.show(messageFor(error), "danger");
    },
  });

  const discard = async () => {
    if (!active) return;
    const ok = await confirm({
      title: `Bỏ bản nháp #${active.id}?`,
      body: candidateTitle(active),
      confirmLabel: "Bỏ câu",
      tone: "danger",
    });
    if (!ok) return;
    setDiscarding(true);
    try {
      await adminApi.discardCandidate(jobId, active.id);
      setSelected((current) => {
        const next = new Set(current);
        next.delete(active.id);
        return next;
      });
      toast.show("Đã bỏ bản nháp", "muted");
      await client.invalidateQueries({ queryKey: ["admin", "candidates", jobId] });
    } catch (error) {
      toast.show(messageFor(error), "danger");
    } finally {
      setDiscarding(false);
    }
  };

  const toggle = (candidate: Candidate, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(candidate.id);
      else next.delete(candidate.id);
      return next;
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Duyệt job #${jobId}`}
      footer={
        <>
          <label className="mr-auto flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={publish} onChange={(event) => setPublish(event.target.checked)} />
            Xuất bản ngay
          </label>
          <Button size="sm" variant="secondary" onClick={onClose}>
            Đóng
          </Button>
          <Button
            size="sm"
            disabled={selected.size === 0 || commit.isPending || candidates.length === 0 || problems.length > 0}
            loading={commit.isPending}
            onClick={() => commit.mutate(forced)}
          >
            Lưu {selected.size} câu
          </Button>
        </>
      }
    >
      {query.isPending ? <p role="status" className="p-6 text-center text-muted">Đang tải bản nháp…</p> : null}
      {query.error ? <p role="alert" className="text-danger">{messageFor(query.error)}</p> : null}
      {query.data && candidates.length === 0 ? (
        <EmptyState title="Không còn câu nào" body="Tất cả candidate đã được xử lý." />
      ) : null}
      <div className="grid h-[70vh] grid-cols-[400px_1fr] gap-4">
        <div className="grid min-h-0 grid-rows-[auto_1fr] gap-2 border-r border-line pr-2">
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant="secondary" onClick={() => setSelected(selectAll(candidates))}>
              Chọn tất cả
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setSelected(new Set())}>
              Bỏ chọn tất cả
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setSelected(excludeBlocking(selected, candidates))}>
              Bỏ câu trùng
            </Button>
          </div>
          <div className="overflow-auto">
            {groups.map((group) => {
              const state = groupState(group, selected);
              return (
                <section key={group.key} aria-label={`Concept ${group.title}`} className="mb-3">
                  <header className="flex items-center gap-2 border-b border-line bg-surface-2 p-2">
                    <input
                      type="checkbox"
                      aria-label={`Chọn cả concept ${group.title}`}
                      checked={state === "all"}
                      ref={(element) => {
                        if (element) element.indeterminate = state === "some";
                      }}
                      onChange={(event) => setSelected(setGroupSelected(selected, group, event.target.checked))}
                      className="h-4 w-4"
                    />
                    <button
                      type="button"
                      className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold"
                      onClick={() => setActiveId(group.candidates[0]?.id ?? null)}
                    >
                      {choices.get(group.key)?.mode === "new" ? (choices.get(group.key) as { title: string }).title || group.title : group.title}
                    </button>
                    <span className="text-[12px] text-muted">{group.candidates.length} câu</span>
                  </header>
                  <ol>
                    {group.candidates.map((candidate) => {
                      const similar = candidate.similar?.[0];
                      return (
                        <li
                          key={candidate.id}
                          className={`flex items-start gap-2 border-b border-line p-2 pl-6 ${active?.id === candidate.id ? "bg-accent-soft" : ""}`}
                        >
                          <input
                            type="checkbox"
                            aria-label={`Chọn câu ${candidate.id}`}
                            checked={selected.has(candidate.id)}
                            disabled={candidate.status !== "pending"}
                            onChange={(event) => toggle(candidate, event.target.checked)}
                            className="mt-1 h-4 w-4"
                          />
                          <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setActiveId(candidate.id)}>
                            <span className="flex flex-wrap items-center gap-1 text-[12px] text-muted">
                              #{candidate.id}
                              <Badge tone="muted">{FORMAT_LABELS[candidate.format as GroupFormat] ?? candidate.format}</Badge>
                              <Badge tone="muted">L{candidate.mastery_level}</Badge>
                              <Badge tone="muted">{candidate.level}</Badge>
                              {candidate.status === "saved" ? <Badge tone="ok">Đã lưu</Badge> : null}
                              {candidate.blocking ? (
                                <Badge tone="danger">Trùng câu đã có</Badge>
                              ) : similar ? (
                                <Badge tone="warn">Giống {Math.round(similar.similarity * 100)}%</Badge>
                              ) : null}
                            </span>
                            <span className="block truncate">{candidateTitle(candidate)}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              );
            })}
          </div>
        </div>
        <div className="grid content-start gap-3 overflow-auto" aria-busy={discarding}>
          {activeGroup && job ? (
            <ConceptPicker
              topicId={job.topic_id}
              group={activeGroup}
              choice={choices.get(activeGroup.key) ?? defaultChoice(activeGroup)}
              onChange={(choice) => setChoices((current) => new Map(current).set(activeGroup.key, choice))}
            />
          ) : null}
          {active && job ? (
            <CandidateEditor
              jobId={job.id}
              topicId={job.topic_id}
              candidate={active}
              draft={drafts.get(active.id)}
              onDraft={(draft) => rememberDraft(active.id, draft)}
              onOpenQuestion={setViewQuestionId}
              onDiscard={() => void discard()}
              onSaved={(next) => {
                client.setQueryData(["admin", "candidates", jobId], (old: Candidate[] | undefined) =>
                  old?.map((candidate) => (candidate.id === next.id ? next : candidate)) ?? old,
                );
              }}
            />
          ) : null}
        </div>
      </div>
      {problems.length > 0 ? (
        <ul role="alert" className="mt-2 list-disc pl-5 text-[12px] text-danger">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      {commit.error && similarCandidateId((commit.error as ApiError).detail) === null ? (
        <p role="alert" className="mt-2 text-[12px] text-danger">{messageFor(commit.error)}</p>
      ) : null}
      <QuestionDrawer
        questionId={viewQuestionId}
        onClose={() => setViewQuestionId(null)}
        onOpenQuestion={setViewQuestionId}
      />
    </Modal>
  );
}
```

Trong `ReviewModal`, dòng header concept hiển thị tên đang sửa: biểu thức lồng `choices.get(group.key)?.mode === "new" ? … : group.title` nên tách thành hàm cục bộ cho dễ đọc; code ở trên đúng nhưng nếu `pnpm run typecheck` phàn nàn về ép kiểu, thay bằng:

```tsx
const shown = (key: string, fallback: string) => {
  const choice = choices.get(key);
  return choice?.mode === "new" && choice.title.trim() !== "" ? choice.title : fallback;
};
```

và dùng `{shown(group.key, group.title)}`.

- [ ] **Step 4: Chạy test và typecheck, xác nhận pass**

Run: `pnpm --dir web exec vitest run src/lib/candidates.test.ts && pnpm --dir web run typecheck && pnpm --dir web test`
Expected: PASS toàn bộ; `typecheck` xanh (hết lỗi `ReviewModal`/`CandidateEditor`/`candidates.ts` từ Task 5-7).

- [ ] **Step 5: Commit**

```bash
git add web/src/lib/candidates.ts web/src/lib/candidates.test.ts \
  web/src/components/admin/ConceptPicker.tsx web/src/components/admin/CandidateEditor.tsx \
  web/src/components/admin/ReviewModal.tsx
git commit -m "feat(web): review AI candidates grouped by concept"
```

---

### Task 9: E2E với LLM giả

Hiện e2e **không** giả LLM: `web/e2e/admin-sources.spec.ts:20-26` chỉ kiểm job được nhận và có trạng thái, vì `make api` trỏ gateway vào `http://127.0.0.1:9/v1` (`Makefile:107`) và `deploy/docker-compose.yml:27-29` lấy gateway từ `deploy/.env`. Job nhiều format cần LLM trả đúng schema, nên task này thêm một gateway giả OpenAI-compatible chạy bằng Node; API được khởi động trỏ vào nó, spec nào cần nó thì tự bỏ qua khi không có.

**Files:**
- Create: `web/e2e/support/fake-llm.mjs`
- Modify: `Makefile:37-39` (`.PHONY`), `Makefile:46-54` (help), thêm target `fake-llm` sau target `web`
- Modify: `web/e2e/admin-sources.spec.ts` (thêm 3 test; test cũ giữ nguyên)
- Test: `web/e2e/admin-sources.spec.ts`

**Interfaces:**
- Consumes: `signInAsAdmin`, `test`, `expect`, `seed.topicId`, fixture `admin` (`APIRequestContext`) từ `web/e2e/fixtures.ts`; UI của Task 6-8 (`Bộ đầy đủ`, `Số câu dòng N`, `Dán & sinh`, `Văn bản dán`, `Chủ đề của văn bản dán`, dialog `Duyệt job #N`, region `Concept <title>`, `Tên concept`, `Chọn tất cả`, `Bỏ chọn tất cả`, nút `Lưu N câu`); `GET /api/admin/concepts?topic_id=` (bước 3) trả mảng có `title`.
- Produces: biến môi trường `E2E_FAKE_LLM` (đặt khi API chạy với gateway giả; spec dùng nó để quyết định bỏ qua), `FAKE_LLM_PORT` (mặc định `9101`), target `make fake-llm`.

- [ ] **Step 1: Viết test thất bại** — trong `web/e2e/admin-sources.spec.ts` đổi dòng import đầu và thêm vào cuối file:

```ts
import { expect, samplePdf, signInAsAdmin, test } from "./fixtures";
```

(giữ nguyên dòng đó) rồi thêm:

```ts
test("job form fills the full set preset and enforces the group rules", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/sources");
  await page.getByRole("button", { name: "Tạo nguồn" }).click();
  const drawer = page.getByRole("dialog", { name: "Tạo nguồn nội dung" });
  await drawer.getByLabel("Văn bản nguồn").fill(`${SENTENCE} Lãi kép là lãi tính trên lãi.`);
  await drawer.getByRole("button", { name: "Tạo nguồn" }).click();

  const form = page.locator("section").filter({ has: page.getByRole("heading", { name: /Sinh từ nguồn/ }) });
  await form.getByRole("button", { name: "Bộ đầy đủ" }).click();
  await expect(form.getByLabel("Số câu dòng 4", { exact: true })).toHaveValue("2");
  await expect(form.getByText("Tổng 15 câu")).toBeVisible();

  await form.getByLabel("Số câu dòng 1", { exact: true }).fill("51");
  await expect(form.getByRole("button", { name: "Tạo job" })).toBeDisabled();
  await expect(form.getByRole("alert").first()).toContainText("1..50");
});

test("Paste & Generate remembers the topic it was last used with", async ({ page, seed }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/sources");
  const box = page.getByRole("region", { name: "Paste & Generate" });
  await box.getByLabel("Văn bản dán").fill(`E2E-${Date.now().toString(36)} ${SENTENCE}`);
  await box.getByLabel("Chủ đề của văn bản dán").selectOption(String(seed.topicId));
  await box.getByRole("button", { name: "Dán & sinh" }).click();

  // Whether the job succeeds depends on the gateway; the topic is remembered once the job exists.
  await expect(page.getByTestId("job-status").first()).toHaveText(/^(Đang chờ|Đang chạy|Xong|Lỗi)/, {
    timeout: 15_000,
  });
  await page.reload();
  await expect(
    page.getByRole("region", { name: "Paste & Generate" }).getByLabel("Chủ đề của văn bản dán"),
  ).toHaveValue(String(seed.topicId));
});

test("Paste & Generate makes a full set and commits it grouped by concept", async ({ page, seed, admin }) => {
  test.skip(
    !process.env.E2E_FAKE_LLM,
    "needs the API started against `make fake-llm` (QUIZZ_LLM_BASE_URL=http://127.0.0.1:9101/v1) and E2E_FAKE_LLM=1",
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  const tag = `E2E-${Date.now().toString(36)}`;
  await signInAsAdmin(page);
  await page.goto("/admin/sources");

  const box = page.getByRole("region", { name: "Paste & Generate" });
  await box.getByLabel("Văn bản dán").fill(`${tag} Lãi kép là lãi tính trên cả gốc lẫn lãi đã cộng dồn.`);
  await box.getByLabel("Chủ đề của văn bản dán").selectOption(String(seed.topicId));
  await box.getByRole("button", { name: "Dán & sinh" }).click();

  // The job succeeds, so the review opens by itself: 15 questions in two concepts.
  const review = page.getByRole("dialog", { name: /Duyệt job #\d+/ });
  await expect(review).toBeVisible({ timeout: 30_000 });
  await expect(review.getByRole("region", { name: `Concept Lãi kép ${tag}` })).toBeVisible();
  await expect(review.getByRole("region", { name: `Concept Lạm phát ${tag}` })).toBeVisible();
  await expect(review.getByRole("button", { name: "Lưu 15 câu" })).toBeEnabled();

  // Bulk exclude, then include again; the saved count follows.
  await review.getByRole("button", { name: "Bỏ chọn tất cả" }).click();
  await expect(review.getByRole("button", { name: "Lưu 0 câu" })).toBeDisabled();
  await review.getByRole("button", { name: "Chọn tất cả" }).click();
  await expect(review.getByRole("button", { name: "Lưu 15 câu" })).toBeEnabled();

  // Rename the first concept before saving.
  await review.getByLabel("Tên concept").fill(`Lãi kép nâng cao ${tag}`);
  await review.getByRole("button", { name: "Lưu 15 câu" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đã lưu 15 câu, 2 concept mới" })).toBeVisible();

  const response = await admin.get(`/api/admin/concepts?topic_id=${seed.topicId}`);
  expect(response.ok()).toBeTruthy();
  const titles = ((await response.json()) as { title: string }[]).map((concept) => concept.title);
  expect(titles).toEqual(expect.arrayContaining([`Lãi kép nâng cao ${tag}`, `Lạm phát ${tag}`]));
});
```

- [ ] **Step 2: Chạy test, xác nhận fail**

Run: `E2E_ADMIN_USER=<admin> E2E_ADMIN_PASSWORD=<mật khẩu> make e2e E2E_ARGS="e2e/admin-sources.spec.ts"` (API đang chạy bằng `make api`; chưa có gateway giả).
Expected: test preset và test nhớ topic chạy được nhưng FAIL nếu Task 6-8 chưa xong; sau Task 6-8, hai test đó PASS và test thứ ba hiện "skipped" (không có `E2E_FAKE_LLM`). Bước này xác nhận hai test không cần LLM xanh và test thứ ba bị bỏ qua có chủ đích.

- [ ] **Step 3: Viết gateway giả** — tạo `web/e2e/support/fake-llm.mjs`:

```js
// Gateway OpenAI-compatible giả cho e2e: đọc các nhóm trong prompt của
// backend/app/llm.py (build_messages) rồi trả đúng số câu mỗi nhóm, chia vào hai concept.
//   node web/e2e/support/fake-llm.mjs     (hoặc: make fake-llm)
//   QUIZZ_LLM_BASE_URL=http://127.0.0.1:9101/v1 make api
//   E2E_FAKE_LLM=1 make e2e E2E_ARGS="e2e/admin-sources.spec.ts"
import { createServer } from "node:http";

const port = Number(process.env.FAKE_LLM_PORT ?? 9101);
const GROUP = /- (\w+), mastery_level (\d), level (\w+): tối đa (\d+) câu/g;

function contentFor(format, label) {
  switch (format) {
    case "flashcard":
      return { front: `Thẻ ${label}?`, back: `Đáp án ${label}` };
    case "vocab":
      return { word: `word-${label}`, part_of_speech: "noun", meaning: `nghĩa ${label}`, ipa: "", examples: [] };
    case "mcq":
      return {
        prompt: `Trắc nghiệm ${label}?`,
        options: ["Sai một", "Đúng", "Sai hai"],
        answer: "Đúng",
        explanation: `Vì ${label}`,
      };
    case "true_false":
      return { prompt: `Mệnh đề ${label}`, options: ["Đúng", "Sai"], answer: "Đúng", explanation: `Vì ${label}` };
    case "short_answer":
      return {
        prompt: `Giải thích ${label}`,
        reference_answer: `Đáp án mẫu ${label}`,
        key_points: ["ý một", "ý hai"],
        explanation: "",
      };
    default:
      return {
        situation: `Tình huống ${label}`,
        prompt: `Bạn làm gì với ${label}?`,
        reference_answer: `Đáp án mẫu ${label}`,
        key_points: ["ý một"],
        tradeoffs: ["đánh đổi một"],
        explanation: "",
      };
  }
}

export function buildReply(prompt) {
  const tag = /E2E-[a-z0-9]+/.exec(prompt)?.[0] ?? "E2E-none";
  const concepts = [
    { title: `Lãi kép ${tag}`, summary: "Lãi tính trên lãi.", questions: [] },
    { title: `Lạm phát ${tag}`, summary: "Giá chung tăng.", questions: [] },
  ];
  for (const [, format, mastery, level, count] of prompt.matchAll(GROUP)) {
    for (let n = 0; n < Number(count); n += 1) {
      concepts[n % 2].questions.push({
        format,
        mastery_level: Number(mastery),
        level,
        content: contentFor(format, `${tag}-${format}-${n}`),
      });
    }
  }
  return { concepts: concepts.filter((concept) => concept.questions.length > 0) };
}

const server = createServer((request, response) => {
  if (request.method !== "POST" || !request.url?.endsWith("/chat/completions")) {
    response.writeHead(404).end();
    return;
  }
  let raw = "";
  request.on("data", (chunk) => (raw += chunk));
  request.on("end", () => {
    const { messages = [] } = JSON.parse(raw || "{}");
    const prompt = messages.find((message) => message.role === "user")?.content ?? "";
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        id: "chatcmpl-fake",
        object: "chat.completion",
        created: 1,
        model: "fake",
        choices: [
          {
            index: 0,
            finish_reason: "stop",
            message: { role: "assistant", content: JSON.stringify(buildReply(prompt)) },
          },
        ],
      }),
    );
  });
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(port, "127.0.0.1", () => console.log(`fake-llm: http://127.0.0.1:${port}/v1`));
}
```

Trong `Makefile`: dòng 37-39 thêm `fake-llm` vào `.PHONY`; trong khối `help` thêm dòng

```make
	@echo "  make fake-llm      gateway LLM giả cho e2e (cổng 9101); API: QUIZZ_LLM_BASE_URL=http://127.0.0.1:9101/v1"
```

và thêm target ngay sau target `web:` (dòng 114-115):

```make
fake-llm:
	node web/e2e/support/fake-llm.mjs
```

- [ ] **Step 4: Chạy gateway giả, kiểm bằng một request**

Run: `node web/e2e/support/fake-llm.mjs & sleep 1; curl -s -X POST http://127.0.0.1:9101/v1/chat/completions -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"E2E-abc\n- flashcard, mastery_level 1, level easy: tối đa 5 câu\n- scenario, mastery_level 4, level hard: tối đa 2 câu"}]}' | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const c=JSON.parse(JSON.parse(s).choices[0].message.content).concepts;console.log(c.map(x=>x.title+":"+x.questions.length).join(" | "))})'; kill %1`
Expected: in `Lãi kép E2E-abc:4 | Lạm phát E2E-abc:3` (5 flashcard chia 3+2 và 2 scenario chia 1+1).

- [ ] **Step 5: Chạy e2e đầy đủ với gateway giả, xác nhận pass**

Run (ba terminal): `make fake-llm`; `QUIZZ_LLM_BASE_URL=http://127.0.0.1:9101/v1 make api`; `E2E_FAKE_LLM=1 E2E_ADMIN_USER=<admin> E2E_ADMIN_PASSWORD=<mật khẩu> make e2e E2E_ARGS="e2e/admin-sources.spec.ts"`
Expected: 5 test PASS (2 test cũ, preset, nhớ topic, Paste & Generate đầy đủ), không còn test bị bỏ qua. Nếu `Duyệt job` không mở sau 30 giây thì xem log `make api` để biết job `failed` vì sao (thường là `QUIZZ_LLM_BASE_URL` chưa trỏ vào gateway giả).

- [ ] **Step 6: Commit**

```bash
git add web/e2e/support/fake-llm.mjs web/e2e/admin-sources.spec.ts Makefile
git commit -m "test(e2e): fake LLM gateway and Paste & Generate flow"
```

---

### Task 10: Docs, hợp đồng, trạng thái bước và kiểm tra cuối

**Files:**
- Modify: `docs/architecture/ai-pipeline.md` (các mục Luồng, Prompt và schema, Chống trùng, Commit, Chạy lại và lỗi; dòng 3-4 và 11)
- Modify: `docs/huong-dan-su-dung.md:99-105` (mục 2 và 3 của quy trình admin)
- Modify: `docs/architecture/frontend.md:124`
- Modify: `docs/architecture/deploy.md` (mục smoke ~dòng 222-240: ghi chú LLM giả)
- Modify: `docs/README.md` (mục lục)
- Modify: `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` (dòng trạng thái bước 4)
- Modify: `web/scripts/check-contract.mjs:65` (câu nhắc "plans 2 and 3")

**Interfaces:** Consumes mọi thứ ở Task 1-9; Produces: không (tài liệu + trạng thái).

- [ ] **Step 1: Cập nhật `docs/architecture/ai-pipeline.md`**

Dòng 3-4 thay bằng:

```markdown
Nguồn: spec mục 9.1–9.2. Code: `backend/app/extract.py`, `chunking.py`, `llm.py`,
`embeddings.py`, `dedupe.py`, `generation.py`, `jobs.py`, `generation_runner.py`,
`admin/candidates.py`.
```

Thay mục `## Luồng` (dòng 6-20) bằng:

```markdown
## Luồng

1. Admin tạo nguồn: dán văn bản, tải PDF hoặc nhập URL. `api` trích văn bản ngay trong
   request và trả `preview` 500 ký tự.
2. Admin tạo job: chọn nguồn, chủ đề và **bảng nhóm** `{format, mastery_level, level, count}`
   (preset "bộ đầy đủ" điền sẵn). `api` ghi `generation_jobs` rồi trả ngay.
   **Paste & Generate** (trang Nguồn & sinh) gộp hai bước: dán văn bản → `POST
   /api/admin/sources/text` → `POST /api/admin/jobs` với preset → mở màn duyệt khi job xong.
3. Runner **trong process `api`** claim job, chia văn bản thành chunk, gọi LLM tuần tự và ghi
   `generation_candidates` (mỗi câu một dòng, kèm concept nháp). Không có question nào được
   tạo ở bước này.
4. Runner gắn embedding và điểm trùng cho candidate, rồi đánh job `succeeded`.
5. Admin poll job; khi xong, mở modal duyệt: candidate nhóm theo `concept_key`; sửa tên và
   tóm tắt concept, chọn concept có sẵn hoặc tạo mới, sửa/bỏ từng câu, chọn/bỏ hàng loạt.
6. `POST /api/admin/jobs/{id}/commit` mới ghi `concepts` và `questions` (mặc định `draft`,
   tuỳ chọn `published`).

Không có tiến trình nền riêng. Một instance `api` giữ advisory lock và chạy runner; instance
khác vẫn phục vụ request.

### Tham số job

```json
{"groups": [{"format": "flashcard", "mastery_level": 1, "level": "easy", "count": 5}]}
```

| Quy tắc | Giá trị |
|---|---|
| `format` | `flashcard`, `vocab`, `mcq`, `true_false`, `short_answer`, `scenario` |
| `mastery_level` | 1..4 |
| `level` | `easy`, `medium`, `hard`, `expert` |
| `count` | 1..50 mỗi nhóm; tổng ≤ 50 và ≤ `QUIZZ_MAX_JOB_ITEMS` |
| Trùng | không được lặp bộ ba `(format, mastery_level, level)` |

Preset "bộ đầy đủ": 5 `flashcard` L1 `easy`, 5 `mcq` L2 `medium`, 3 `short_answer` L3
`medium`, 2 `scenario` L4 `hard`. Job cũ `{kind, levels}` được migration `0012` dịch sang
`groups` (flashcard → flashcard L1, vocab → vocab L1, question → mcq L2, giữ số lượng từng level).
```

Thay mục `## Prompt và schema` (dòng 41-55) bằng:

```markdown
## Prompt và schema

Một lần gọi cho mỗi chunk. Prompt nêu chủ đề, danh sách nhóm (`format, mastery_level, level:
tối đa N câu`), thang level/mastery và schema `content` **chỉ của các format được yêu cầu**;
văn bản nguồn nằm giữa `<<<` và `>>>`. Client ép `response_format={"type": "json_object"}`;
nếu gateway trả 400 vì không hỗ trợ, thử lại một lần không kèm tham số rồi dựa vào prompt +
validate + retry.

Đầu ra:

```json
{"concepts": [{"title": "...", "summary": "...",
  "questions": [{"format": "mcq", "mastery_level": 2, "level": "medium", "content": {"...": "..."}}]}]}
```

- `content` validate bằng `parse_content(format, raw)`; câu vượt `count` của nhóm bị bỏ, concept
  mất hết câu thì bỏ; bộ ba `(format, mastery_level, level)` không được yêu cầu, sai schema hay
  `title` rỗng/quá 200 ký tự là lỗi.
- Lỗi thì retry một lần kèm lý do; sai nữa thì job `failed` với lý do đó, candidate của các
  chunk trước giữ nguyên (đã gắn điểm trùng).
- Chia chunk: mỗi nhóm chia `count` cho các chunk theo floor + phần dư dồn cho chunk đầu; nhóm
  có phần chia 0 bị bỏ khỏi chunk đó (5 câu qua 3 chunk → 2, 2, 1).
- Concept giữa các chunk gom theo `concept_key = sha256(fold(title))`; title/summary của lần
  xuất hiện đầu thắng, kể cả khi job bị reclaim và chạy lại.
```

Trong mục `## Chống trùng` đổi dòng bảng và câu cuối:

```markdown
| Hash chính xác | `(topic_id, content_hash)` | Trùng trong cùng topic: chặn |
| Cosine embedding | `questions.embedding <=> candidate.embedding`, cùng `format` | ≥ 0.97 cùng topic: chặn; ≥ 0.92: cảnh báo, cần `force` |
| Trigram | `similarity(questions.content_key, candidate.content_key)`, cùng `format` | Fallback khi không có embedding; ≥ 0.85 cảnh báo |
```

và `- Item \`archived\` vẫn tham gia so khớp.` thành `- Câu \`archived\` vẫn tham gia so khớp.`, `- \`content_key\` là \`fold()\` của prompt/front/word+POS: …` thành `- \`content_key\` theo format: \`flashcard\` → fold(front); \`vocab\` → fold(word)+POS; \`mcq\`/\`true_false\`/\`short_answer\` → fold(prompt); \`scenario\` → fold(situation)+fold(prompt). Cùng câu chữ ở format khác không bị coi là trùng.`

Thay mục `## Commit` (dòng 116-122) bằng:

```markdown
## Commit

`POST /api/admin/jobs/{id}/commit`:

```json
{"publish": false,
 "concepts": [{"concept": {"id": 12} , "questions": [{"candidate_id": 1, "include": true, "force": false}]},
              {"concept": {"title": "Lãi kép", "summary": "..."}, "questions": [{"candidate_id": 2, "include": true,
               "format": "short_answer", "mastery_level": 3, "level": "medium", "content": {"...": "..."}}]}]}
```

- Chỉ nhận job `succeeded` (409 nếu chưa); concept có sẵn phải thuộc chủ đề của job (422).
- Validate lại content theo format; chấm trùng lại lúc commit: trùng chính xác tự vào
  `skipped` (`reason: duplicate`, `question_id`), cảnh báo tương tự cần `force` (422 kèm
  `candidate_id` và `matches`).
- Một transaction: concept mới chỉ được tạo khi có ít nhất một câu thực sự được lưu; `questions`
  chèn `ON CONFLICT DO NOTHING`; candidate thành `saved` + `question_id` (hoặc `discarded`).
  Một câu sai làm cả commit rollback.
- Candidate đã `saved` bị bỏ qua, nên gọi lại không nhân đôi và không tạo concept rỗng.
- `publish=true` chỉ áp cho câu vừa commit; không có đường tự publish.
- Trả `{saved, skipped, questions, concepts_created}`.
```

Thay mục `## Chạy lại và lỗi` (dòng 124-129) bằng:

```markdown
## Chạy lại và lỗi

- LLM lỗi mạng/SDK: job `failed`, admin tạo job mới.
- Chunk sai schema: retry một lần kèm lỗi; vẫn sai thì job `failed`, candidate của các chunk
  trước vẫn còn trong DB để duyệt.
- Embeddings lỗi: log warning, candidate dùng trigram.
- Job `queued`/`running` lúc upgrade `0012` chạy lại với `params` đã dịch sang `groups`.
```

- [ ] **Step 2: Cập nhật hướng dẫn sử dụng, frontend, deploy, mục lục**

`docs/huong-dan-su-dung.md`: thay mục 2 và 3 (dòng 99-105) bằng:

```markdown
2. **Nguồn & sinh** (`/admin/sources`) — hai cách:
   - **Paste & Generate**: dán văn bản, chọn chủ đề (nhớ chủ đề lần trước), bấm **Dán & sinh**.
     Job dùng bộ đầy đủ (5 flashcard, 5 trắc nghiệm, 3 trả lời ngắn, 2 tình huống) và màn duyệt
     tự mở khi job xong.
   - **Từ nguồn có sẵn**: dán văn bản, nhập URL hoặc tải PDF (tối đa 20 MB, cần text layer,
     không OCR), bấm **Sinh** ở nguồn, chọn chủ đề rồi điền **bảng nhóm** (dạng câu × mức làm
     chủ × độ khó × số câu; tối đa 50 câu/job; nút **Bộ đầy đủ** điền sẵn).
   Job chạy ngay trong `api`; giao diện poll trạng thái.
3. **Duyệt kết quả** — modal nhóm câu theo **concept**: sửa tên/tóm tắt concept, chọn concept có
   sẵn trong chủ đề hoặc tạo mới, sửa từng câu bằng form theo dạng, bỏ câu không dùng, chọn/bỏ
   cả concept hoặc tất cả, rồi **Lưu**. Kết quả mặc định là `draft`; tick "Xuất bản ngay" nếu
   chắc chắn. Câu trùng câu đã có bị đánh dấu và bỏ chọn sẵn.
```

Thay `Trong giao diện **không có form tạo item thủ công** — item chỉ sinh ra từ job AI.` ở dòng 122 theo hiện trạng bước 3 (chỉ sửa nếu câu đó còn tồn tại sau bước 3; nếu bước 3 đã đổi thì giữ).

`docs/architecture/frontend.md:124` thay bằng:

```markdown
- Nguồn & sinh: `PasteGenerate` (dán → source → job preset → poll → mở `ReviewModal`, topic cuối lưu `localStorage`), `SourceDrawer` (text/URL/PDF) + `JobForm` (bảng nhóm, `lib/jobGroups.ts` khớp luật backend, nút "Bộ đầy đủ") + bảng job poll 2s. Job `succeeded` chưa duyệt tự mở `ReviewModal` một lần (ref giữ id đã mở). Modal hai cột: trái candidate nhóm theo `concept_key` (checkbox cả concept, chọn/bỏ hàng loạt), phải `ConceptPicker` (tên/tóm tắt hoặc concept có sẵn) và `CandidateEditor` (tái dùng `QuestionEditor`, PATCH candidate); commit gửi `concepts[]`, 422 "similar" chuyển câu đó sang `force` và yêu cầu bấm Lưu lần nữa.
```

`docs/architecture/deploy.md` (mục smoke, sau dòng 240) thêm đoạn:

```markdown
Spec `admin-sources` có một test sinh job nhiều format cần gateway LLM giả: chạy `make fake-llm`
(cổng 9101), khởi động API với `QUIZZ_LLM_BASE_URL=http://127.0.0.1:9101/v1` (compose: đặt biến
này trong `deploy/.env` thành địa chỉ host mà container `api` tới được) và truyền
`E2E_FAKE_LLM=1`. Không đặt biến thì test đó tự bỏ qua; các test còn lại không cần LLM.
```

`docs/README.md` thêm cuối mục lục:

```markdown
- [Plan: bước 4, AI sinh theo concept + Paste & Generate](plans/2026-12-23-ai-concept-pipeline.md)
```

`web/scripts/check-contract.mjs` không đổi `REQUIRED` (bước 4 không thêm route; các route job/candidate/commit/sources đã có trong danh sách), chỉ sửa dòng 65 vì nó nhắc kế hoạch cũ:

```js
  console.error("Run `make openapi` after the backend changes, then retry.");
```

- [ ] **Step 3: Kiểm tra toàn bộ**

Run: `make check && make test`
Expected: xanh. `check:api` xác nhận `schema.d.ts` khớp `openapi.json` mới (cả hai đã commit ở Task 5).

Run (API + gateway giả như Task 9 Step 5): `E2E_FAKE_LLM=1 E2E_ADMIN_USER=<admin> E2E_ADMIN_PASSWORD=<mật khẩu> make e2e E2E_ARGS="e2e/admin-sources.spec.ts"`
Expected: 5 test PASS. Chạy thêm `make e2e E2E_ARGS="e2e/admin-basic.spec.ts e2e/study.spec.ts"` (không cần gateway giả) để chắc luồng admin/học khác không vỡ.

- [ ] **Step 4: Commit tài liệu**

```bash
git add docs/architecture/ai-pipeline.md docs/huong-dan-su-dung.md docs/architecture/frontend.md \
  docs/architecture/deploy.md docs/README.md web/scripts/check-contract.mjs
git commit -m "docs(pipeline): AI pipeline by concept, Paste & Generate, fake LLM e2e"
```

- [ ] **Step 5: Đổi trạng thái bước 4 trong roadmap**

Lấy mã commit: `git rev-parse --short HEAD`. Trong `docs/plans/2026-12-23-knowledge-trainer-roadmap.md` dòng bảng bước 4 đổi cột cuối `chưa làm` thành `xong (\`<sha>\`)` với `<sha>` vừa lấy:

```markdown
| 4. AI sinh theo concept + Paste & Generate | [`2026-12-23-ai-concept-pipeline.md`](2026-12-23-ai-concept-pipeline.md) | `0012` | xong (`<sha>`) |
```

```bash
git add docs/plans/2026-12-23-knowledge-trainer-roadmap.md
git commit -m "docs(roadmap): mark step 4 (AI concept pipeline) done"
```

---

## Deploy

1. Backup DB theo `docs/huong-dan-chay-server.md` / `deploy/backup` **trước** `alembic upgrade head`: `0012` ghi đè `content`, `content_key`, `content_hash` của candidate và `params` của job; downgrade chỉ khôi phục schema (candidate `short_answer`/`scenario` bị xoá, job đang chờ chuyển `failed`).
2. Bước 1-3 phải đã lên (`alembic current` ≥ `0011`); sau đó deploy như thường lệ, `alembic upgrade head` chạy `0012`.
3. Smoke-check:
   - Job `queued`/`running` còn lại từ trước vẫn chạy được (không báo "Tham số job không hợp lệ").
   - Mở `/admin/sources`: bảng job cũ hiện tiến độ `done/total` đúng (từ `params.groups`); mở duyệt một job cũ còn candidate `pending`: candidate hiện đủ format/mastery/concept nháp, cảnh báo trùng vẫn hiện.
   - Paste & Generate với một đoạn văn bản ngắn và chủ đề thật: job `succeeded`, màn duyệt mở, gồm các concept và 15 câu (hoặc ít hơn nếu LLM trả ít); **Lưu** tạo concept + câu `draft`; bấm Lưu lần hai không nhân đôi.
   - Tải lại trang: ô chủ đề của Paste & Generate giữ chủ đề vừa dùng.
   - Gateway LLM thật phải trả được JSON schema concept; nếu job `failed` với lỗi sai schema hai lần, xem log `api` và thử lại với đoạn nguồn ngắn hơn.
