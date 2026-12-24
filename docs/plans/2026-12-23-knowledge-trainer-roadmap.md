# Personal Knowledge Trainer — lộ trình 6 bước và hợp đồng giữa các bước

**Spec:** [`docs/specs/2026-12-23-personal-knowledge-trainer-design.md`](../specs/2026-12-23-personal-knowledge-trainer-design.md)

Mỗi bước có plan riêng, deploy riêng, app dùng được ngay sau mỗi bước. Plan của bước sau
giả định bước trước đã xong **đúng như hợp đồng dưới đây**; lệch hợp đồng thì sửa plan
sau trước khi thực thi, không thêm shim.

| Bước | Plan | Migration | Trạng thái |
|---|---|---|---|
| 1. SM-2 → FSRS | [`2026-12-23-fsrs-scheduler.md`](2026-12-23-fsrs-scheduler.md) | `0009` | xong (`ff8153d`) |
| 2. Confidence + Blind Spots | [`2026-12-23-confidence-blind-spots.md`](2026-12-23-confidence-blind-spots.md) | `0010` | xong (`51fb209`) |
| 3. Concept-centric + câu mở tự chấm | [`2026-12-23-concept-centric.md`](2026-12-23-concept-centric.md) | `0011` | xong (`c2f88a4`) |
| 4. AI sinh theo concept + Paste & Generate | [`2026-12-23-ai-concept-pipeline.md`](2026-12-23-ai-concept-pipeline.md) | `0012` | chưa làm |
| 5. AI chấm gợi ý grade | [`2026-12-23-ai-grading.md`](2026-12-23-ai-grading.md) | không | chưa làm |
| 6. Planner ngân sách + insights đầy đủ | [`2026-12-23-daily-planner-insights.md`](2026-12-23-daily-planner-insights.md) | không | chưa làm |

```mermaid
flowchart LR
  S1[1 FSRS] --> S2[2 Confidence] --> S3[3 Concepts] --> S4[4 AI pipeline] --> S5[5 AI grading] --> S6[6 Planner]
```

## Quy ước chung (mọi bước)

- Nhánh làm việc riêng mỗi bước; mỗi task một commit; commit message kiểu
  `feat(scope): ...` như lịch sử repo.
- Backend: `make check-backend` + pytest các file liên quan sau mỗi task; test dùng Postgres
  thật (`backend/tests/conftest.py`), không mock DB.
- Sửa API: `make openapi && pnpm --dir web run gen:api`, cập nhật
  `web/scripts/check-contract.mjs` (`REQUIRED`), commit `docs/architecture/openapi.json`
  và `web/src/api/schema.d.ts` cùng commit với thay đổi hành vi.
- UI: `pnpm --dir web run typecheck && pnpm --dir web test` sau mỗi task UI; e2e liên quan
  (`make e2e E2E_ARGS="e2e/<file>.spec.ts"`) ở task cuối.
- Migration không import `app.*`; backup (`deploy/backup`) trước khi upgrade DB thật.
- Hết bước: `make check && make test` xanh, e2e liên quan xanh, docs cập nhật, dòng
  trạng thái trong bảng trên đổi thành "xong (`<sha>`)".

## Hợp đồng theo bước

Tên dưới đây là chuẩn. Plan nào dùng tên khác là lỗi plan.

### Sau bước 1 (đã có plan)

- `backend/app/srs.py`: `Grade = Literal["again","hard","good","easy"]`;
  `SrsState(due_at, state=1, step=0, stability=None, difficulty=None, last_review=None, reps=0, lapses=0)`;
  `new_state(now) -> SrsState`; `schedule(state, grade, now, *, scheduler=SCHEDULER) -> SrsState`.
- `review_states`: `user_id`, `item_id`, `due_at`, `state`, `step`, `stability`,
  `difficulty`, `last_review`, `reps`, `lapses`, `created_at`.
- `backend/app/reviews.py`: `apply_review(db, *, user_id, item_id, grade, context, now) -> ReviewState`
  (advisory lock `(user_id, item_id)`, FSRS, append `ReviewLog`).

### Sau bước 2

- Migration `0010_review_log_confidence`: `review_logs.confidence smallint NULL`,
  check `confidence between 1 and 4` (tên constraint `confidence`).
- `ReviewLog.confidence: Mapped[int | None]`.
- `backend/app/srs.py` thêm `Confidence = Literal[1, 2, 3, 4]`.
- `backend/app/content.py:item_title(kind, content) -> str` (chuyển từ `dedupe._title`),
  dùng bởi `insights.py` và `dedupe.py`; bước 3 thay bằng `question_title`.
- Phím tắt độ tự tin: `A`/`S`/`D`/`F` = 1..4 (`1`–`4` vẫn là phím chấm).
- Blind spot bỏ câu archived; accuracy topic vẫn tính attempt của câu archived.
- `apply_review(db, *, user_id, item_id, grade, context, now, confidence: int | None) -> ReviewState`
  (keyword bắt buộc; exam truyền `None`).
- `POST /api/review/answer` body `{item_id, grade, source, confidence}`; `confidence`
  bắt buộc (thiếu → 422).
- `backend/app/insights.py` (thuần + truy vấn):
  - `INSIGHTS_WINDOW_DAYS = 30`, `BLIND_SPOT_MIN_CONFIDENCE = 3`,
    `CONFIDENCE_INDEX = {1: 0, 2: 35, 3: 70, 4: 95}`, `ACCURACY_SOLID = 0.75`,
    `CONFIDENCE_SOLID = 70`.
  - `Assessment = Literal["Tương đối vững", "Thiếu tự tin", "Có dấu hiệu hiểu sai", "Cần củng cố", "Đang học"]`.
  - `def assess(accuracy: float | None, confidence_index: float | None) -> Assessment`
    (`None` → "Đang học").
  - `async def knowledge(db, *, user_id, now) -> KnowledgeReport` với dataclass
    `TopicInsight(topic_id, topic_name, attempts, accuracy, confidence_index, assessment)`,
    `BlindSpot(...)`, `KnowledgeReport(window_days, topics, blind_spots)`.
  - Topic xuất hiện nếu có ít nhất một câu published; accuracy/confidence chỉ tính
    attempt trong cửa sổ có `confidence IS NOT NULL`; không có → `None`, "Đang học".
- `GET /api/insights/knowledge` (router `backend/app/user/insights.py`) →
  `KnowledgeOut {window_days, topics: [TopicInsightOut], blind_spots: [BlindSpotOut]}`;
  bước 2: `BlindSpotOut {item_id, topic_id, topic_name, title, count, last_at, avg_confidence}`.
- Web: `web/src/lib/confidence.ts` (`CONFIDENCE_OPTIONS`, `confidenceForKey`),
  `web/src/components/ConfidencePicker.tsx`; `StudyCard` chặn lật/chọn tới khi có
  confidence; route `/stats` → `/insights` (trang `web/src/pages/user/Insights.tsx`, tab
  "Kiến thức"), biểu đồ hoạt động cũ chuyển vào đó.

### Sau bước 3

- Migration `0011_concepts_questions` (mục 5 spec, **trừ** bước 5.7 — candidate/job để
  bước 4): `concepts`, `ai_evaluations`; `items` → `questions` (+`concept_id`,
  `mastery_level`, `format`, bỏ `kind`, tính lại `content_key/hash`); `item_id` →
  `question_id` ở `review_states`, `exam_items`, `attempt_answers`; `review_logs` →
  `attempts` (+`answer`, `score`, `exam_attempt_id`, `grade` NULL được); `users`: bỏ
  `daily_new_limit`, thêm `daily_minutes=15`, `daily_new_concepts=5`, `busy_minutes=5`.
  `generation_candidates.kind` **giữ nguyên** ở bước 3.
- Models: `Concept`, `Question`, `ReviewState.question_id`, `Attempt`, `AiEvaluation`
  (file `backend/app/models/concept.py`, `question.py`, `review.py` chứa `ReviewState` +
  `Attempt` + `AiEvaluation`). `Item`, `ReviewLog` bị xoá.
- `backend/app/content.py`:
  `Format = Literal["flashcard","vocab","mcq","true_false","short_answer","scenario"]`,
  `OPEN_FORMATS = ("short_answer","scenario")`, `CHOICE_FORMATS = ("mcq","true_false")`,
  `MasteryLevel = Literal[1, 2, 3, 4]`, `Level`, `QuestionStatus`;
  models `FlashcardContent`, `VocabContent`, `ChoiceContent`, `ShortAnswerContent`,
  `ScenarioContent`; `parse_content(format, raw)`, `content_key(format, content)`,
  `content_hash(format, content)`, `public_content(format, content: dict) -> dict`
  (flashcard → `{front}`; vocab → `{word, part_of_speech}`; mcq/true_false →
  `{prompt, options}`; short_answer → `{prompt}`; scenario → `{situation, prompt}`),
  `question_title(format, content: dict) -> str` (≤200 ký tự),
  `legacy_format(kind, content: dict) -> Format`, `default_mastery(format) -> int`
  (flashcard/vocab 1, mcq/true_false 2, short_answer 3, scenario 4).
- `backend/app/reviews.py`: `update_review_state(db, *, user_id, question_id, grade, now) -> ReviewState`
  (lock + FSRS, không ghi attempt).
- `backend/app/attempts.py`:
  - `def grade_choice(content: ChoiceContent, answer: str) -> bool`.
  - `@dataclass AttemptResult(attempt: Attempt, question: Question, evaluation: AiEvaluation | None)`.
  - `async def record_attempt(db, *, user_id, question, context, confidence, answer, now, grade: Grade | None = None) -> AttemptResult`
    — choice: server chấm, grade `good`/`again`; flashcard/vocab: cần `grade`; mở:
    `grade=None`, chưa cập nhật lịch. Gọi `update_review_state` khi đã có grade.
  - `async def confirm_grade(db, *, user_id, attempt_id, grade, score: float | None, now) -> AttemptResult`
    — 404 không phải của user, 409 nếu `grade` đã có; ghi `AiEvaluation(source="human")`
    khi có `score`.
  - `async def latest_evaluation(db, attempt_id) -> AiEvaluation | None`.
- Exam API: `PublicItem.question_id` (thay `item_id`), `PUT /api/attempts/{attempt_id}/answers/{question_id}`,
  `ExamPatch.question_ids` (thay `item_ids`); mảng `items` và `item_count` giữ tên.
- `wrong_cards` nằm ở `backend/app/planner.py` cùng `QueueCard`; `reviews.py` chỉ còn
  `update_review_state` + `stats`.
- `AttemptOut.evaluation` luôn `null` ở `POST /api/study/attempts`; riêng `POST /grade`
  có `score` trả `evaluation` `source="human"` (không `null`).
- Study API: `POST /api/study/questions/{question_id}/reveal` → `{question_id, back}`
  (flashcard) hoặc `{question_id, meaning, ipa, examples}` (vocab);
  `POST /api/study/attempts` body `AttemptIn {question_id, context: "study"|"wrong_queue", confidence, answer?: str, text?: str, grade?: Grade}`
  → `AttemptOut` (mục 10 spec, `evaluation` luôn `null` ở bước 3);
  `POST /api/study/attempts/{attempt_id}/grade` body `{grade, score?}` → `AttemptOut`.
  `POST /api/review/answer` bị xoá; `web/src/api/types.ts` suy `Grade`, `ReviewSource`,
  `Confidence` từ body `/api/study/attempts`.
- `GET /api/study/queue?limit=&topic_id=&level=` vẫn trả **list** `QueueCardOut
  {question_id, concept_id, concept_title, topic_id, topic_name, format, mastery_level, level, content, is_new, due_at, reason}`,
  `reason ∈ {"due","next_level","new_concept"}`; `content` đã qua `public_content`.
  Hàm `backend/app/planner.py:build_queue(db, *, user, now, tz, limit, topic_id, level) -> list[QueueCard]`
  (thay `reviews.build_queue`), giới hạn concept mới theo `users.daily_new_concepts`,
  `introduced_concepts_today(db, user_id, now, tz) -> int`.
  `@dataclass(frozen=True) QueueCard(question: Question, concept_title: str, topic_name: str, due_at: datetime | None, is_new: bool, reason: str)`.
  `reason`: `due` = đến hạn; `next_level` = câu chưa làm của concept đã giới thiệu;
  `new_concept` = câu đầu của concept mới.
  `GET /api/review/wrong` trả cùng `QueueCardOut`.
- Insights: `BlindSpotOut {concept_id, concept_title, topic_id, topic_name, count, last_at, avg_confidence, question_ids}`.
- Admin: `/api/admin/concepts` (GET `?topic_id=&q=`, POST, GET/PATCH/DELETE `{id}`,
  POST `/merge {target_id, source_ids}`), `/api/admin/questions` (thay `/items`, cùng
  publish/archive/check-duplicate), body `QuestionIn {topic_id, concept_id?: int, concept?: {title, summary}, format, mastery_level, level, content}`;
  exam builder chỉ `mcq`/`true_false`; `UserAdminOut/UserPatch` dùng
  `daily_minutes`, `daily_new_concepts`, `busy_minutes`.
- Dedupe: `find_matches(db, *, format, topic_id, key, content_hash_value, embedding, exclude_question_id=None, settings)`;
  `Match` có `question_id`, `format` (thay `item_id`, `kind`); `/check-duplicate` và
  `SkippedOut` dùng `question_id`.
- `content_hash = sha256(f"{format}\n{content_key}")`; `ChoiceContent` không có `type`.
- Fixture test: `make_item` → `make_question(topic_id=..., format=..., content=..., mastery_level=..., status=..., concept_id=None)`
  (tự tạo concept khi thiếu `concept_id`).
- Web: `AdminQuestion = Res<"/api/admin/questions","get">[number]`; `QuestionEditor` giữ
  props của `ItemEditor` đổi tên `question`/`excludeQuestionId`/`onOpenQuestion` + `initialMastery`;
  `GET /api/admin/concepts` trả list có ít nhất `{id, title}`.
- Pipeline tạm ở bước 3: candidate vẫn có `kind`; commit cũ (`items[]`) tạo mỗi
  candidate một concept mới (title = `question_title`), `format = legacy_format`,
  `mastery_level = default_mastery`.
- Web: `QuestionEditor`, `QuestionTable`, `QuestionDrawer`, trang `/admin/questions`,
  `/admin/concepts`; `lib/questionForm.ts` (`validateContent(format, content)`);
  `StudyCard` theo format (flip + reveal, choice, open answer textarea + self-grade).

### Sau bước 4

- Migration `0012_candidate_concepts`: `generation_candidates` bỏ `kind`, thêm
  `format`, `mastery_level`, `concept_title`, `concept_summary`, `concept_key`,
  `question_id` (FK `questions` ON DELETE SET NULL); dịch `generation_jobs.params` cũ
  sang `{groups: [...]}`; tính lại hash.
- `backend/app/generation.py`: `GenerationGroup {format, mastery_level, level, count}`,
  `JobParams {groups}` (unique bộ ba, tổng ≤ 50), `FULL_SET_PRESET`, `concept_key(title) -> str`,
  `split_groups(groups, chunks) -> list[list[GenerationGroup]]`.
- `backend/app/llm.py`: `build_messages(*, topic_name, chunk, groups)`,
  `validate_response(data, groups) -> list[GeneratedConcept]`,
  `generate_chunk(llm, *, topic_name, chunk, groups) -> list[GeneratedConcept]`.
- Candidates API: `CandidateOut` thêm `format`, `mastery_level`, `concept_title`,
  `concept_summary`, `concept_key`, `question_id`; commit body theo mục 9.2 spec
  (`concepts[]`), `CommitOut {saved, skipped, questions, concepts_created}`.
- Web: `JobForm` bảng nhóm + preset; `PasteGenerate` trên `/admin/sources`; `ReviewModal`
  nhóm theo `concept_key`.

### Sau bước 5

- `backend/app/grading.py`: `GRADE_BANDS`, `suggested_grade(total) -> Grade`,
  `Criterion`, `Evaluation`, `async def grade_answer(llm, *, format, content, answer, timeout) -> Evaluation | None`.
- `Settings.grading_timeout_seconds: float = 20.0` (`QUIZZ_GRADING_TIMEOUT_SECONDS`).
- `app.state.grader: JsonLlm` (khởi tạo trong `create_app`, test thay bằng `FakeLlm`);
  fixture test mặc định dùng `UnavailableLlm` (mọi lời gọi raise `LlmError`).
- `backend/app/attempts.py: async def grade_open_attempt(db, *, result: AttemptResult, grader, timeout: float, model: str) -> AttemptResult`
  — gọi `grade_answer`, ghi `AiEvaluation(source="ai")`, trả `result` nguyên vẹn nếu
  lỗi/timeout/không phải câu mở.
- `QUIZZ_GRADING_TIMEOUT_SECONDS` có trong `deploy/.env.example`, `deploy/docker-compose.yml`,
  `docs/architecture/deploy.md`.
- `AttemptOut.evaluation`/`EvaluationOut` đã khai từ bước 3 (luôn `null`); bước 5 không
  tạo diff OpenAPI.
- E2E gateway giả `web/e2e/support/fake-llm.mjs` (tạo ở bước 4) có nhánh chấm rubric ở
  bước 5; chạy bằng `E2E_FAKE_LLM=1`.
- `POST /api/study/attempts` cho câu mở: commit attempt rồi gọi `grade_answer`; thành
  công ghi `AiEvaluation(source="ai")`, `AttemptOut.evaluation` có dữ liệu. Tổng điểm
  làm tròn 1 chữ số khi trả về.
- `OpenAnswerCard` props lấy từ `StudyCardProps` bước 3 (`card`, `busy`, `confidence`,
  `result`, `onSubmitText`, `onConfirm`); `RubricPanel` nằm trong
  `web/src/components/study/RubricPanel.tsx`; `GradeButtons` thêm `suggested?`.
- Web: `components/study/RubricPanel.tsx`, `lib/rubric.ts`.

### Sau bước 6

- `backend/app/mastery.py`: `concept_mastery(db, *, user_id, concept_ids) -> dict[int, int]`
  (dùng bởi `planner.py` và `insights.py`, tránh import vòng).
- `backend/app/planner.py`: `ESTIMATE_SECONDS`, `CROSS_CHECK_STREAK = 2`,
  `FORMAT_ORDER`, `PlanCandidate`, `DayPlan(budget_minutes, estimated_minutes, paused_new, cards)`,
  hàm thuần `select_plan(...)`, `interleave(cards)`, `async plan_day(db, *, user, now, tz, mode, limit, topic_id, level) -> DayPlan`,
  `DayPlan.cards: list[QueueCard]` (HTTP field `items`); cross-check = câu chưa làm ở mức
  cao hơn gần nhất, tối đa một câu mỗi concept mỗi ngày.
- `GET /api/study/queue?mode=normal|busy` trả object
  `{budget_minutes, estimated_minutes, paused_new, count, items}`; `reason` thêm
  `"cross_check"`.
- `KnowledgeOut.topics[].concepts: [{concept_id, title, mastery, has_blind_spot}]`.
- Web: thẻ kế hoạch Today + nút "Hôm nay bận", Insights hiện concept mastery.
