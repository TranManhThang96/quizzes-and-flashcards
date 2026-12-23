# Personal Knowledge Trainer: thiết kế mở rộng concept-centric

Ngày: 2026-12-23. Trạng thái: chờ chủ dự án duyệt bản viết.
Nguồn yêu cầu: `task2.md` (2026-12-23).
Thay thế các phần liên quan của
[spec 2026-11-02](2026-11-02-quizzes-and-flashcards-design.md) (mục 2, 6, 7, 8, 9, 11)
và [spec 2026-11-16](2026-11-16-platform-upgrade-design.md) (mục 4, 5, 6, 7 về item,
candidate và app học). Phần xác thực, nguồn AI, triển khai hạ tầng giữ nguyên trừ khi
ghi rõ dưới đây.

## 1. Mục tiêu

Nâng app từ luyện trắc nghiệm/flashcard thành **Personal Knowledge Trainer**:

- Mỗi kiến thức là một **concept**; một concept được kiểm tra bằng nhiều **hình thức
  câu hỏi** ở các **mức làm chủ** khác nhau (nhận diện, nhớ lại, hiểu bản chất, vận dụng).
- Người học chủ động **trả lời trước khi xem đáp án**, tự báo **độ tự tin** trước khi trả
  lời, nhận phản hồi AI cho câu tự luận/tình huống, và lịch ôn bằng **FSRS**.
- Hệ thống phát hiện **Blind Spots** (tự tin cao nhưng sai), đo độ chính xác/độ tự tin
  theo chủ đề, giới hạn khối lượng ôn tập hằng ngày để không biến việc học thành áp lực.
- Admin có thể sinh nội dung bằng AI theo cấu trúc concept → nhiều dạng câu, duyệt/sửa
  trước khi đưa vào kho, **và nhập tay** đầy đủ mà không phụ thuộc AI.
- Dữ liệu kiến thức và lịch sử hiện có được migrate; luồng học vẫn dùng được ngay sau khi
  triển khai (vẫn giữ nguyên tắc "sản phẩm phục vụ việc học trước khi hoàn thiện").

Tiêu chí thành công:

- Admin tạo concept và câu hỏi tay ở cả 6 định dạng, sửa đáp án tham chiếu/key points,
  duyệt candidate AI theo nhóm concept; một job AI sinh nhiều dạng câu cho cùng concept.
- Người học thấy kế hoạch ngày (ước tính phút, số câu, số concept mới), chọn độ tự tin
  trước khi lật đáp án / chọn đáp án / nhập câu trả lời; câu tự luận/tình huống được AI
  chấm theo rubric, LLM lỗi thì tự chấm được sau khi xem đáp án.
- Lịch ôn chạy FSRS theo từng câu hỏi; kiểm tra chéo chuyển lên câu mức cao hơn khi đã
  vững mức thấp; giới hạn phút/ngày và concept mới/ngày được thực thi ở server.
- Dashboard có Blind Spots, độ chính xác/độ tự tin theo chủ đề và báo cáo tuần có gợi ý
  theo luật.
- `make check`, `make test`, `make e2e` (các flow liên quan) xanh; OpenAPI và docs cập nhật
  trong cùng commit triển khai.

## 2. Quyết định đã chốt

| Chủ đề | Quyết định |
|---|---|
| Kiến trúc | Rewrite concept-centric: `concepts` + `questions`; clean cutover, không giữ mô hình `items` cũ |
| Sở hữu nội dung | Giữ admin-only: admin tạo/duyệt nội dung, người dùng chỉ học; admin nhập tay được đầy đủ |
| Khung công nghệ | Giữ FastAPI + SQLAlchemy async + Alembic + PostgreSQL/pgvector + React/Vite/PWA + Docker Compose |
| Migration dữ liệu cũ | Mỗi item cũ thành một concept riêng; admin gom sau |
| Hai trục cấp độ | Giữ `level` (độ khó easy..expert) và thêm `mastery_level` 1..5 (đợt này dùng 1..4) |
| Lịch sử trả lời | Một bảng `attempts` thay `review_logs`; `ai_evaluations` append-only cho rubric/ghi đè |
| FSRS | Thư viện chính thức `fsrs` (open-spaced-repetition, pin phiên bản 6.3.4); wrapper `schedule()` |
| Migration tiến độ | Replay attempts theo thời gian qua FSRS để dựng lại `review_states` |
| Độ tự tin | Bắt buộc trước khi xem đáp án với mọi lượt ôn/đề; 4 mức |
| Chấm tự luận | AI chấm rubric theo đáp án tham chiếu + key points; lỗi thì fallback tự chấm; sửa kết quả được |
| Kiểm tra chéo | Derived từ `review_states` + `attempts`; lịch vẫn theo từng câu hỏi |
| Giới hạn ngày | Server ước lượng giây/câu để lập kế hoạch; cấu hình theo user; ngày bận 5 phút; tạm dừng nạp mới khi tồn đọng |
| Đề kiểm tra | Giữ đề; chỉ nhận `mcq`/`true_false` tự chấm; lưu độ tự tin từng câu |
| Pipeline AI | Job nhận nhóm (format × mastery_level × level × count); LLM trả concept → nhiều câu; candidate lưu theo từng câu kèm concept nháp |
| Báo cáo tuần | Số liệu + gợi ý theo luật; chưa dùng AI viết nhận xét |
| Ngoài phạm vi | Voice/STT/TTS, trình bày mức 5, mock interview, English phase, YouTube, knowledge graph, marketplace, mobile native |

## 3. Kiến trúc

Giữ nguyên hạ tầng, container và luồng xác thực/SSRF/backup của các spec trước. Thay đổi
lớn nhất nằm ở mô hình dữ liệu và luồng học:

```mermaid
flowchart LR
  B[Browser / PWA] -->|HTTPS| N[nginx]
  N -->|/| W[web: static SPA]
  N -->|/api/| A[api: uvicorn FastAPI]
  A --> D[(Postgres + pgvector + pg_trgm)]
  A -->|runner in-process| L[LLM gateway]
  L -->|chat + embeddings| A
```

- Không thêm service, dependency mới nào ngoài `fsrs` (backend) và cập nhật frontend hiện có.
- Runner sinh nội dung (asyncio trong `api`, advisory lock, `SKIP LOCKED`, heartbeat) giữ
  nguyên cơ chế.
- Không có xử lý nền cho việc chấm câu tự luận: request chấm đồng bộ, timeout ngắn và có
  fallback tự chấm.

## 4. Mô hình dữ liệu

### 4.1. Bảng

| Bảng | Thay đổi chính |
|---|---|
| `topics` | Giữ nguyên |
| `concepts` | Mới: `id`, `topic_id` FK `topics` ON DELETE CASCADE, `title` (≤200), `summary` (≤2000, default ''), `created_at`, `updated_at`; ràng buộc unique `(id, topic_id)` để làm đích cho composite FK. Chưa đặt unique trên title; UI cảnh báo trùng khi tạo/sửa |
| `questions` | Rename từ `items`: thêm `concept_id`, `mastery_level`; giữ `topic_id` để filter/unique; bỏ `kind`, gộp `content.type` thành `format`; giữ `level` độ khó, `content`, `status`, `content_key`, `content_hash`, `embedding`, `source_id`, `created_at`, `updated_at` |
| `review_states` | Rename `item_id` → `question_id`; bỏ `interval_days`, `ease`; lưu trường FSRS: `state` (1 Learning, 2 Review, 3 Relearning), `step` NULL, `stability` NULL, `difficulty` NULL, `due_at`, `last_review` NULL; giữ `reps`, `lapses` làm bộ đếm; `created_at` |
| `attempts` | Rename từ `review_logs`: `id`, `user_id`, `question_id`, `context` (`study`/`wrong_queue`/`exam`), `answer` JSONB NULL, `confidence` smallint NULL, `correct` bool NULL, `score` real NULL, `grade` (`again`/`hard`/`good`/`easy`) NULL khi chờ tự chấm, `exam_attempt_id` NULL, `at` |
| `ai_evaluations` | Mới: `id`, `attempt_id` FK CASCADE, `source` (`ai`/`human`), `model` NULL, `criteria` JSONB, `total_score` real, `feedback` text, `created_at`; bản mới nhất là kết quả hiện tại |
| `exam_items`, `attempt_answers` | Rename `item_id` → `question_id`; `attempt_answers` thêm `confidence` smallint NULL (lưu tạm trước khi nộp) |
| `learning_sessions` | Mới: `id`, `user_id`, `mode` (`normal`/`busy`), `started_at`, `ended_at` NULL, `planned_minutes`, `estimated_minutes` |
| `generation_jobs` | Giữ bảng; `params` đổi sang nhóm sinh nội dung (mục 9) |
| `generation_candidates` | Bỏ `kind`; thêm `format`, `mastery_level`, `concept_title`, `concept_summary`, `concept_key`, `question_id` NULL; giữ `level`, `content`, `content_key`, `content_hash`, `embedding`, `similar`, `similarity`, `similarity_source`, `blocking`, `status`, `created_at` |
| `users` | Bỏ `daily_new_limit`; thêm `daily_minutes` default 15, `daily_new_concepts` default 5, `busy_minutes` default 5 |

### 4.2. Ràng buộc `questions`

- `concept_id` NOT NULL, `topic_id` NOT NULL; composite FK `(concept_id, topic_id)` →
  `concepts(id, topic_id)` ON DELETE RESTRICT ON UPDATE CASCADE. Xoá topic đã có concept bị
  chặn ở tầng nghiệp vụ; xoá concept chỉ khi không còn câu hỏi (dùng `archived` thay thế).
- `format` check: `flashcard`, `vocab`, `mcq`, `true_false`, `short_answer`, `scenario`.
- `mastery_level` smallint check 1..5. Đợt này UI/API/AI chỉ cho 1..4; 5 để dành cho spec
  voice/trình bày.
- `level` giữ enum độ khó `easy`/`medium`/`hard`/`expert` như hiện tại.
- Unique `(topic_id, content_hash)` giữ nguyên; index `(concept_id)`, `(topic_id, status,
  format)`, `(concept_id, mastery_level)`; giữ GIN trigram trên `content_key` và HNSW
  embedding.
- `content_key`/`content_hash`: `flashcard` → `fold(front)`; `vocab` → `fold(word)` +
  POS; `mcq`/`true_false`/`short_answer` → `fold(prompt)`; `scenario` → `fold(situation)` +
  `fold(prompt)`; hash là sha256 của `format` + key. Mọi question/candidate migrate sang
  sẽ được tính lại `content_key`/`content_hash` theo công thức mới (các hash cũ dùng
  `kind`, nên không giữ nguyên được; unique cũ đảm bảo không phát sinh trùng mới).

### 4.3. Schema `content` theo format

| Format | Trường |
|---|---|
| `flashcard` | `front` (≤2000), `back` (≤4000) |
| `vocab` | `word`, `part_of_speech`, `meaning`, `ipa`, `examples[]` (giữ như hiện tại) |
| `mcq` | `prompt`, `options` (2..8, không trùng), `answer` ∈ options, `explanation` |
| `true_false` | như `mcq` nhưng `options` đúng 2 phần tử |
| `short_answer` | `prompt`, `reference_answer` (≤4000), `key_points` (1..10, mỗi ý ≤500), `explanation` (default '') |
| `scenario` | `situation` (≤4000), `prompt`, `reference_answer`, `key_points`, `tradeoffs` (0..10), `explanation` |

Validate bằng pydantic như hiện tại; form admin và LLM cùng dùng `parse_content(format, raw)`.
Nội dung `mcq`/`true_false` cũ giữ nguyên dữ liệu JSON, chỉ đổi cách lưu format.

### 4.4. `review_states` với FSRS

- Không tạo dòng cho câu hỏi mới; "mới" = không có `review_states`.
- Wrapper tạo `fsrs.Card(card_id=question_id, state=Learning, step=0, due=now)` cho câu mới;
  từ dòng DB dựng `Card` cho câu cũ. Gọi `Scheduler().review_card(card, rating, now)`;
  `grade` string ánh xạ `again=1`, `hard=2`, `good=3`, `easy=4`.
- Lưu lại `state`, `step`, `stability`, `difficulty`, `due_at`, `last_review`; `reps += 1`
  khi grade != `again`; `lapses += 1` khi `again`.
- `schedule()` giữ là hàm thuần duy nhất quyết định lịch; router/job không tính TRỰC TIẾP.
- Scheduler dùng mặc định thư viện (`desired_retention=0.9`, tham số mặc định, fuzzing bật)
  trừ khi cấu hình env sau này; chưa tối ưu trọng số theo người dùng.

### 4.5. `attempts` và `ai_evaluations`

- `context` giữ `study`, `wrong_queue`, `exam`.
- `answer`: JSONB (mcq lưu chuỗi option; tự luận lưu `{text: "..."}`; flashcard NULL hoặc
  `{grade: ...}` không cần).
- `confidence` 1..4: 1 Không biết, 2 Đoán, 3 Khá chắc chắn, 4 Hoàn toàn chắc chắn. Bắt buộc
  với attempt mới; NULL cho dữ liệu migrate cũ.
- `correct`: mcq/true_false server chấm; flashcard = `grade != 'again'`; tự luận = score ≥
  ngưỡng qua (hoặc người dùng override); NULL khi đang chờ tự chấm.
- `grade` NULL cho attempt tự luận đang chờ tự chấm; khi có grade thì cập nhật
  `review_states` đúng một lần.
- `ai_evaluations.criteria`: `[{"name": "accuracy|understanding|explanation|completeness|tradeoffs", "score": 0..10, "max": 10, "rationale": "..."}]`.
  `total_score` 0..10 = trung bình các tiêu chí (làm tròn 1 chữ số).
- Ghi đè kết quả (bởi người học hoặc admin): thêm bản `source='human'`, cập nhật
  `attempts.score/correct/grade`; **không** hồi tố `review_states` đã áp dụng. Attempt cũ
  không đổi khi sửa `reference_answer` của câu hỏi sau này.

## 5. Migration dữ liệu

Một Alembic migration mới (sau `0008`, chạy trong `alembic upgrade head`):

1. Tạo `concepts`, `ai_evaluations`, `learning_sessions`; thêm cột mới vào `users`.
2. `ALTER TABLE items RENAME TO questions` (các FK từ exam/review/attempt cũ theo OID nên
   không đứt); thêm `concept_id`, `mastery_level`.
3. Với mỗi item cũ: tạo một concept cùng topic (title lấy từ `front` / `prompt` /
   `word + POS`, cắt 200 ký tự; summary rỗng), gán `concept_id`.
4. `format`: `flashcard` → flashcard, `vocab` → vocab, `question` + `content.type` → mcq
   hoặc true_false; `mastery_level` tạm gán: flashcard/vocab = 1, mcq/true_false = 2.
   `content` giữ nguyên; tính lại `content_key`/`content_hash` theo công thức mới.
5. Rename `item_id` → `question_id` ở `review_states`, `review_logs`, `exam_items`,
   `attempt_answers`; rename `review_logs` → `attempts`; thêm cột mới.
6. Thay `review_states` sang cột FSRS: đọc toàn bộ `attempts` cũ theo
   `(user_id, question_id, at)` tăng dần, replay qua scheduler FSRS để dựng state; state
   không có log thì ánh xạ xấp xỉ (stability từ `interval_days` cũ, difficulty từ `ease`
   cũ, giữ `due_at`). Sau migration, xoá cột SM-2.
7. `generation_jobs`: dịch `params` cũ sang cấu trúc `groups` (flashcard → L1, vocab → L1,
   question → mcq L2; theo đúng level counts cũ); candidate cũ: format từ
   `content.type`, mastery 1/2, `concept_title` suy từ nội dung, `concept_key` = sha256
   fold(title); tính lại `content_key`/`content_hash` theo format; giữ trạng thái
   pending/saved/discarded. Job đang queued/running sẽ chạy lại schema mới khi reclaim.
8. `users`: gán `daily_minutes=15`, `daily_new_concepts=5`, `busy_minutes=5` cho mọi user;
   xoá `daily_new_limit`.
9. Cập nhật constraint/index; kiểm tra `alembic check` khớp models.

Downgrade chỉ khôi phục schema rỗng/không bảo toàn dữ liệu mới (attempts, evaluations,
concepts); ghi rõ trong migration. Không có bước backfill embedding mới trong migration
(embedding cũ giữ nguyên; câu mới tính khi tạo/sửa).

## 6. Làm bài và chấm điểm

### 6.1. Luồng Study

1. `GET /api/study/queue?mode=normal|busy` trả kế hoạch đã lọc theo ngân sách, card **không
   lộ đáp án** (xem mục 7): `flashcard` chỉ `front`; mcq/true_false chỉ `prompt` + `options`;
   tự luận/tình huống chỉ đề.
2. Người dùng chọn độ tự tin (1..4) trước khi lật/chọn/nhập.
3. Tùy format:
   - **Flashcard**: `POST /api/study/questions/{id}/reveal` lấy `back`; người dùng chấm
     Again/Hard/Good/Easy rồi `POST /api/study/attempts`.
   - **Mcq/true_false**: chọn option; `POST /api/study/attempts` với `answer`; server chấm,
     lưu attempt + cập nhật FSRS, trả đúng/sai + explanation.
   - **Short_answer/scenario**: nhập câu trả lời; `POST /api/study/attempts` với
     `{text}`; server gọi LLM chấm rubric; nếu thành công lưu attempt + `ai_evaluations`
     (`source='ai'`), cập nhật FSRS, trả điểm tiêu chí/tổng/nhận xét + reference answer +
     key points. Nếu LLM lỗi/timeout/sai schema: tạo attempt chưa có grade, trả
     `needs_self_grade=true` kèm đáp án tham chiếu/key points; UI hiện tự chấm 4 mức →
     `POST /api/study/attempts/{id}/grade` chốt grade và cập nhật FSRS.
4. Ghi đè kết quả: `POST /api/study/attempts/{id}/override` (người học cho attempt của
   mình; admin cho bất kỳ) với `{score?, correct?, grade?}` → thêm `ai_evaluations`
   `source='human'`, cập nhật attempt; không đổi `review_states`.
5. Flashcard/không có đáp án cố định luôn do người dùng chấm; mcq/true_false luôn chấm ở
   server (không tin grade từ client như hiện tại).

### 6.2. Chấm tự luận bằng AI

- Module mới `backend/app/grading.py`: `grade_answer(question_content, user_answer) ->
  Evaluation`. Gọi LLM gateway hiện có qua `JsonLlm`, ép JSON, validate pydantic; retry một
  lần khi JSON/schema sai; lỗi cuối cùng trả `None` để router fallback.
- Tiêu chí:
  - `short_answer`: `accuracy`, `understanding`, `explanation`, `completeness`.
  - `scenario`: `accuracy`, `understanding`, `tradeoffs`, `completeness`.
  Mỗi tiêu chí 0..10 + `rationale`; `feedback` nêu các `key_points` còn thiếu.
- Prompt dùng ngôn ngữ của câu hỏi/nguồn; chấm độc lập với câu trả lời mẫu, không bịa kiến
  thức ngoài `reference_answer`/`key_points`; nghiêm khắc (không khen xã giao).
- Ngưỡng qua: `QUIZZ_OPEN_PASS_SCORE` (mặc định 6.0/10). `score >= ngưỡng` → `correct=true`,
  grade `good`; dưới → `correct=false`, grade `again`.
- Timeout `QUIZZ_GRADING_TIMEOUT_SECONDS` (mặc định 15s); độ dài câu trả lời 1..5000 ký tự;
  câu hỏi rỗng/không có nội dung bị chặn 422.

### 6.3. Exam

- Giữ đề cố định của admin; builder chỉ nhận `format in (mcq, true_false)` (kể cả câu cũ
  trong đề đã publish vẫn hiển thị).
- Làm bài: mỗi câu người dùng chọn độ tự tin trước khi chọn đáp án; lưu
  `attempt_answers.answer` + `confidence` (như lưu tạm hiện tại).
- Nộp bài: chấm đồng bộ ở server; ghi `attempts` context `exam` cho từng câu (kèm
  confidence, answer, correct, grade) và cập nhật `review_states` trong cùng transaction.
  Kết quả cũ không đổi khi nội dung câu sửa sau này (giữ snapshot answer/explanation text).
- Không đưa short_answer/scenario vào đề ở đợt này.

## 7. FSRS, kiểm tra chéo, hàng đợi và giới hạn

### 7.1. Lịch FSRS

- `fsrs==6.3.4` (pin); `backend/app/srs.py` là wrapper duy nhất gọi thư viện, giữ các
  type `Grade` và dataclass state; thay `schedule()` SM-2 hiện tại và thêm tests mốc/biên.
- `review_states` giữ bộ đếm `reps`/`lapses` phục vụ ưu tiên; lịch thật do FSRS quyết định.
- Confidence không ảnh hưởng lịch FSRS.

### 7.2. Kiểm tra chéo (derived)

- "Đúng liên tiếp" của một câu = chuỗi attempt `correct=true` gần nhất liên tiếp (tính
  lại từ `attempts`; không lưu cờ riêng).
- Concept mastery = mastery_level cao nhất của một câu thuộc concept mà người học đã đúng
  liên tiếp **≥ 2 lần** (tính cả câu đã archived nếu đã từng làm); chưa có thì 0.
- Cross-check: khi concept có câu ở mức `m` đạt ≥ 2 lần đúng liên tiếp và tồn tại câu
  published cùng concept ở mức `> m` **chưa từng làm** (chưa có `review_states`), hệ thống
  đưa câu mức cao nhất gần đó vào hàng đợi ngày (lý do `cross_check`) — không tính concept
  mới và không phá lịch FSRS của câu đã từng làm.
- Ngưỡng N = 2 là hằng số cấu hình trong planner, test được.

### 7.3. Hàng đợi ngày

- `GET /api/study/queue?mode=normal|busy&topic_id=&level=&limit=` trả
  `{budget_minutes, estimated_minutes, paused_new, count, items[]}`.
- Ngân sách: `mode=normal` dùng `users.daily_minutes`, `mode=busy` dùng
  `users.busy_minutes` (mặc định 15/5). Ước lượng giây/câu mặc định: flashcard 20s,
  vocab 20s, mcq/true_false 30s, short_answer 90s, scenario 180s. Lập danh sách theo thứ
  tự ưu tiên cho đến khi thời gian ước lượng vượt ngân sách.
- Thứ tự ưu tiên:
  1. Câu đến hạn (`review_states.due_at <= now`, published): ưu tiên câu thuộc concept
     có blind spot gần đây, rồi `lapses` giảm dần, rồi `due_at` tăng dần.
  2. Cross-check ở mục 7.2 (ưu tiên câu mức mastery cao nhất gần mức hiện tại của concept).
  3. Câu chưa từng làm của concept **đã giới thiệu** (concept có ít nhất một attempt), mức
     mastery thấp trước (cùng mastery thì ưu tiên flashcard, vocab, mcq/true_false,
     short_answer, scenario).
  4. Concept mới: concept chưa có attempt nào của user, có câu published; chọn tối đa
     `daily_new_concepts - introduced_today` concept, mỗi concept một câu mức mastery thấp
     nhất (cùng mastery ưu tiên flashcard, vocab, mcq/true_false, short_answer, scenario).
- `introduced_today` = số concept có attempt đầu tiên trong ngày (mọi context, kể cả exam),
  theo `APP_TIMEZONE`. Ngày bận vẫn dùng cùng công thức với ngân sách 5 phút.
- **Tạm dừng nạp mới**: nếu tổng thời gian ước lượng của toàn bộ câu đến hạn (không chỉ
  phần vừa ngân sách) > ngân sách ngày → bỏ nhóm concept mới, đặt `paused_new=true` (UI
  hiện thông báo trung tính, không đỏ/không guilt).
- **Interleaving**: sau khi chọn đủ danh sách, xếp lại tham lam để tránh hai câu liền kề
  cùng topic hoặc cùng concept khi còn lựa chọn; giữ tương đối thứ tự ưu tiên.
- **Không học bù**: câu quá hạn nhiều ngày chỉ là câu đến hạn bình thường; không cộng giờ,
  không nhân đôi hàng đợi. Streak chỉ là thông tin thống kê, không cảnh báo mất chuỗi.
- "Kiến thức quan trọng" chưa có trường riêng; dùng blind spot/lapses/quá hạn làm proxy.
  Muốn admin đánh dấu thủ công thì thêm `concepts.priority` ở spec sau.
- `POST /api/study/sessions` bắt đầu phiên (mode, planned_minutes = ngân sách,
  estimated_minutes từ danh sách), `PATCH /api/study/sessions/{id}` kết thúc; dùng cho
  báo cáo tuần.

## 8. Blind Spots, dashboard kiến thức, báo cáo tuần

- **Blind spot**: attempt có `confidence >= 3` và `correct = false`. Danh sách nhóm theo
  concept: số lần, lần gần nhất, topic, confidence trung bình, câu hỏi liên quan.
- **Dashboard topic** (`GET /api/insights/knowledge`): với mỗi topic có attempt:
  `accuracy` = tỷ lệ `correct=true` trong tổng attempt; `confidence_index` = trung bình
  confidence quy đổi (1→0, 2→35, 3→70, 4→95); `assessment` theo luật:
  - accuracy ≥ 75% và confidence_index ≥ 70 → "Tương đối vững";
  - accuracy ≥ 75% và confidence_index < 70 → "Thiếu tự tin";
  - accuracy < 75% và confidence_index ≥ 70 → "Có dấu hiệu hiểu sai";
  - còn lại: "Cần củng cố" (có attempt) / "Đang học" (chưa có attempt).
  Trả thêm danh sách concept với mastery hiện tại và trạng thái có blind spot.
- **Báo cáo tuần** (`GET /api/insights/weekly`): cửa sổ 7 ngày theo `APP_TIMEZONE`:
  số lượt ôn, số concept mới, tỷ lệ đúng, số blind spot phát hiện (attempt high-conf sai
  trong tuần), số concept cải thiện (mastery cuối tuần > mastery tại đầu tuần, tính lại
  từ attempts), số lần luyện trình bày = `null` (chưa có voice), tổng phút (tổng thời gian
  các `learning_sessions` đã kết thúc; nếu không có session thì ước lượng từ attempts).
  `recommendations`: tối đa 2 gợi ý theo luật, xếp hạng topic/concept theo blind spot +
  accuracy thấp + tồn đọng đến hạn; câu chữ tiếng Việt, không gọi AI.

## 9. Pipeline AI và admin

### 9.1. Sinh nội dung

- `JobParams`: `{groups: [{format, mastery_level, level, count}]}`; format thuộc 6 giá trị;
  mastery_level 1..4; level là độ khó; count 1..50; không trùng bộ ba
  `(format, mastery_level, level)`; tổng ≤ 50. Admin chọn source, topic và bảng nhóm;
  nút preset "bộ đầy đủ" điền sẵn (5 flashcard L1 easy, 5 mcq L2 medium, 3 short_answer L3
  medium, 2 scenario L4 hard) — có thể sửa.
- LLM trả `{"concepts": [{"title", "summary", "questions": [{"format", "mastery_level",
  "level", "content": {...}}]}]}`. Prompt nêu schema từng format, quy tắc chỉ dùng nguồn,
  tiếng theo nguồn, số lượng tối đa theo từng nhóm. Validate pydantic; sai → retry một
  lần; vẫn sai → job `failed` (candidate các chunk trước giữ nguyên).
- Chia chunk như hiện tại; mỗi nhóm `(format, mastery_level, level)` chia đều số lượng cho
  các chunk (floor + phần dư). Concept trùng giữa các chunk gom theo `concept_key` =
  sha256(fold(title)) trong cùng job.
- Candidate: mỗi câu hỏi một dòng, lưu `concept_title/summary/key`, format, mastery_level,
  level, content đã validate, content_key/hash, embedding. Unique `(job_id, content_hash)`
  giữ nguyên (chạy lại chunk không nhân đôi).
- Dedupe giữ hai lớp (exact hash theo topic; cosine/trigram theo topic + format), ngưỡng và
  fallback giữ như spec 2026-11-16; `content_key` nhiều format dùng hàm mới. Ghi `similar`,
  `similarity`, `similarity_source`, `blocking` như hiện tại.

### 9.2. Duyệt và commit

- UI duyệt nhóm candidate theo `concept_key`: sửa concept title/summary; chọn concept có
  sẵn trong topic hoặc tạo mới; sửa từng câu bằng `QuestionEditor` theo format; chọn/bỏ
  từng câu; bulk include/exclude; cảnh báo trùng như hiện tại.
- `POST /api/admin/jobs/{id}/commit`:
  ```json
  {
    "publish": false,
    "concepts": [
      {
        "concept": {"id": 12} | {"title": "...", "summary": "..."},
        "questions": [
          {"candidate_id": 1, "include": true, "format": "short_answer",
           "mastery_level": 3, "level": "medium", "force": false,
           "content": {"prompt": "...", "reference_answer": "...",
                       "key_points": ["..."], "explanation": ""}}
        ]
      }
    ]
  }
  ```
- Chỉ nhận job `succeeded`; validate lại content/format/mastery; concept id phải thuộc
  topic của job; chấm trùng lại lúc commit (exact tự bỏ vào `skipped`; cảnh báo cần
  `force` → 422). Trong một transaction: tạo concept mới chỉ khi có ≥ 1 câu được lưu,
  chèn `questions` (`ON CONFLICT DO NOTHING`), đánh dấu candidate `saved` + `question_id`
  (hoặc `discarded`). Idempotent: candidate đã `saved` bỏ qua, không tạo concept rỗng thêm.
- Không có đường tự publish; `publish=true` chỉ cho câu vừa commit.

### 9.3. Nhập tay và quản trị

- `POST/PATCH /api/admin/questions` nhận `topic_id`, `concept_id` (hoặc `concept` mới),
  `format`, `mastery_level`, `level`, `content`; validate theo format; check-duplicate như
  cũ; publish/archive như cũ. Sửa đáp án đúng của câu đã trong đề publish vẫn bị chặn;
  sửa `reference_answer/key_points` của câu mở được phép.
- `QuestionEditor` (từ `ItemEditor`) có form riêng cho 6 format + tab JSON; chọn concept
  bắt buộc (dropdown hoặc tạo nhanh); `QuestionTable` filter format/mastery/concept.
- `/api/admin/concepts`: GET list (theo topic, kèm số câu), POST/PATCH/DELETE (DELETE 409
  nếu còn câu hỏi). UI `/admin/concepts` CRUD, cảnh báo trùng title (không chặn cứng),
  gán lại concept cho câu hỏi qua QuestionEditor hoặc bulk.
- Users admin: sửa `daily_minutes`, `daily_new_concepts`, `busy_minutes` (default 15/5/5);
  Overview thêm số concept/câu hỏi published.

## 10. Hợp đồng API (tóm tắt; OpenAPI xuất bằng script)

| Nhóm | Endpoint |
|---|---|
| Admin concept | `GET/POST /api/admin/concepts`, `GET/PATCH/DELETE /api/admin/concepts/{id}` |
| Admin question | `GET/POST /api/admin/questions`, `GET/PATCH /api/admin/questions/{id}`, `POST .../publish`, `.../archive`, `POST /api/admin/questions/check-duplicate` (thay `/items`) |
| Admin job | `POST /api/admin/jobs` (groups), `GET /api/admin/jobs`, `GET /{id}`, `GET /{id}/candidates`, `POST /{id}/commit` |
| Admin khác | exams chỉ mcq/true_false; users limits; overview thêm counts |
| Study | `GET /api/study/queue?mode=&topic_id=&level=&limit=`; `POST /api/study/sessions`; `PATCH /api/study/sessions/{id}`; `POST /api/study/questions/{id}/reveal`; `POST /api/study/attempts`; `POST /api/study/attempts/{id}/grade`; `POST /api/study/attempts/{id}/override` |
| Study khác | `/api/review/wrong` giữ; `/api/stats` cập nhật `new_remaining` theo concept; `/api/review/answer` bị thay bởi `/api/study/attempts` |
| Exam | `GET/POST/PATCH /api/exams...` cập nhật FK `question_id`, confidence trong attempt; nộp bài ghi attempts |
| Insights | `GET /api/insights/knowledge`, `GET /api/insights/weekly` |

- Mọi body ghi vẫn kiểm tra `Origin` như hiện tại; route admin vẫn yêu cầu role admin.
- `/api/study/queue` không trả `answer`, `back`, `explanation`, `reference_answer`,
  `key_points`, `tradeoffs`. `POST /reveal` chỉ trả `back` cho flashcard published.
- `AttemptOut`: `{id, question_id, confidence, answer, correct, grade, score,
  explanation?, evaluation: {criteria, total_score, feedback, source}|null,
  needs_self_grade, reference_answer?, key_points?, tradeoffs?}`.
  `needs_self_grade=true` thì `grade=null`; `explanation` trả cho mcq/true_false sau khi
  chấm; `reference_answer`/`key_points`/`tradeoffs` trả cho câu mở sau khi chấm hoặc fallback.
- OpenAPI xuất lại và commit `docs/architecture/openapi.json`; frontend sinh lại
  `schema.d.ts`.

## 11. Frontend

- Admin: nav đổi `Items` → **Câu hỏi**, thêm **Khái niệm** (`/admin/concepts`); trình duyệt
  job thêm bảng nhóm; modal duyệt nhóm candidate theo concept; Users thêm limits.
  `QuestionEditor`/`QuestionTable` thay `ItemEditor`/`ItemTable`; giữ style Linear-like,
  DataTable, Dialog/Drawer/Toast/CommandPalette, a11y bàn phím.
- User: giữ Today/Study/ReviewWrong/Exams/Vocab; bỏ route `/stats`, thay bằng `/insights`
  (nav/tab "Kiến thức"; cập nhật link/e2e):
  - Today: thẻ kế hoạch (ước tính phút, số câu, số concept mới, nút "Hôm nay bận" gửi
    `mode=busy`, thông báo trung tính khi `paused_new`), không cảnh báo mất streak.
  - Study: state machine mới — chọn độ tự tin trước; thẻ lật cho flashcard (reveal API);
    mcq/true_false chọn đáp án, hiện đúng/sai + giải thích; short_answer/scenario textarea
    + hiển thị rubric theo tiêu chí, tổng điểm, nhận xét, đáp án tham chiếu; nút tự chấm 4
    mức khi `needs_self_grade`; ghi đè kết quả sau khi xem; thanh tiến độ/tóm tắt phiên giữ
    phong cách Studio, mobile-first, chạm ≥ 44px, dark mode, aria cho thẻ/đáp án.
  - Exam: thêm chọn độ tự tin từng câu trước khi chọn đáp án; luồng nộp giữ nguyên.
  - Insights (`/insights`): bảng topic (độ chính xác, độ tự tin, nhận định), danh sách
    Blind Spots, báo cáo tuần + gợi ý; biểu đồ hoạt động hiện có chuyển vào đây.
- Vocab giữ; PWA/offline giữ (chỉ cache app shell); theme/token hiện có dùng lại.

## 12. Cấu hình và thư viện

- Backend thêm dependency `fsrs==6.3.4` (open-spaced-repetition; kiểm tra bản 6.3.4 dùng
  được với Python 3.12; API `Scheduler().review_card(card, Rating, now)` —
  `Card(card_id, state, step, stability, difficulty, due, last_review)`, `State` 1/2/3,
  `Rating` 1..4 — đã kiểm chứng từ source chính thức ngày 2026-12-23).
- Settings mới: `QUIZZ_OPEN_PASS_SCORE=6.0`, `QUIZZ_GRADING_TIMEOUT_SECONDS=15`; giữ
  `QUIZZ_LLM_*`, `QUIZZ_EMBEDDING_*`, `QUIZZ_DUP_*`.
- Ước lượng giây/câu và ngưỡng cross-check N=2 là hằng số planner (có test); có thể đưa
  vào settings sau nếu cần.
- Không đổi `QUIZZ_EMBEDDING_DIM` (1536).

## 13. Kiểm thử

- Backend (pytest Postgres thật, giữ convention hiện tại):
  - `content`: validate 6 format + content_key/hash.
  - `srs`: wrapper FSRS — mapping grade/rating, new card, các state Learning/Review/
    Relearning, due/last_review, bộ đếm reps/lapses.
  - Planner/queue: ngân sách, estimate, thứ tự ưu tiên, giới hạn concept mới theo ngày,
    introduced_today, backlog pause, busy mode, interleaving, cross-check rule; test với
    DB seed hoặc hàm thuần.
  - Grading: fake JsonLlm đúng/sai schema retry; fallback `needs_self_grade`; ngưỡng pass;
    validation key points/format.
  - API: attempt (mcq server chấm, flashcard, tự luận thành công/fallback, `/grade`,
    `/override` không đổi review_states, confidence bắt buộc), queue/reveal không lộ đáp
    án, session start/end, exam confidence + chấm, insights knowledge/weekly, blind spots,
    concepts/questions CRUD + duplicate + commit tay, mixed job + concept grouping +
    commit idempotent, users limits.
  - Migration: dữ liệu mẫu cũ (flashcard/question/vocab, review_states SM-2, review_logs
    đủ grade/thời gian, generation job/candidate) → kiểm tra concept/question/attempts/
    review_states FSRS sau upgrade; `test_migrations` cập nhật bảng `questions`.
- Frontend (Vitest): validate form 6 format, map confidence/nhận định, format rubric,
  planner display, table/columns; Playwright cập nhật e2e admin (concept, câu tay, job
  mixed + duyệt) và user (confidence, tự luận API thật/fallback, ngày bận, insights, exam,
  review wrong). Chạy `make check`, `make test`, e2e liên quan.
- Docs: spec này + cập nhật `architecture/srs.md`, `frontend.md`, `ai-pipeline.md`,
  `openapi.json`, hướng dẫn sử dụng/admin, mục lục docs trong cùng commit triển khai.

## 14. Lát cắt triển khai (writing-plans sẽ chi tiết hoá)

1. **Nền tảng concept-centric**: migration bảng/mô hình, `content.py` 6 format, `srs.py`
   FSRS, admin concepts/questions CRUD + form tay 6 format, study queue/chấm mcq/confidence/
   FSRS/attempts (tự luận chưa AI: hiện đáp án tham chiếu + tự chấm), cập nhật e2e cơ bản
   để dùng được ngay với dữ liệu cũ.
2. **Chấm AI + giới hạn + insights**: `grading.py` + fallback/override, queue planner đầy
   đủ (budget, busy, pause, cross-check, interleaving), `learning_sessions`, insights
   knowledge/blind spots/weekly, UI Study/Insights/Today tương ứng.
3. **Pipeline AI concept + hoàn thiện**: job groups + LLM concept schema + candidate
   concept/duyệt/commit dedupe + legacy params chuyển đổi, exam confidence, Users limits/
   Overview, e2e/docs/openapi và dọn code cũ (`items`, `review_logs` route/field).

## 15. Rủi ro và giả định

- Chất lượng chấm tự luận phụ thuộc LLM gateway: giảm bằng rubric + reference + key
  points, fallback tự chấm, ghi đè được; không tự động tin điểm AI cho quyết định quan
  trọng ngoài lịch FSRS (có thể override grade).
- FSRS library có thể đổi API giữa các bản; pin `6.3.4` và bọc trong `srs.py`; nếu gateway
  không cần lịch tối ưu, weights mặc định chấp nhận được.
- Replay attempts trong migration có thể lâu nếu dữ liệu lớn; trước mắt quy mô cá nhân
  nhỏ, đo khi chạy migration; nếu chậm thì batch theo user.
- Backfill mỗi item cũ thành một concept tạo nhiều concept mảnh; admin gom dần bằng
  QuestionEditor/khái niệm; không tự động gom ngữ nghĩa.
- Client có thể gọi reveal trước khi chọn confidence (không thể ép tuyệt đối ở server);
  ghi nhận confidence trong attempt là điểm tin cậy; chấp nhận cho app cá nhân.
- Giới hạn ngày ước lượng theo giây/câu, không phải đồng hồ thực; session lưu thời gian
  thực nếu client kết thúc đúng.
- `daily_minutes/daily_new_concepts/busy_minutes` chỉ admin sửa ở đợt này; user tự cấu
  hình để sau.
- Exam không gồm câu mở; nếu sau này cần sẽ phải thiết kế chấm bất đồng bộ.

## 16. Tiêu chí nghiệm thu

- Chạy `alembic upgrade head` trên DB có dữ liệu cũ cho ra `questions`/`concepts` đầy đủ,
  attempts cũ giữ nguyên lịch sử, review_states là FSRS; app khởi động và Today/Study
  hoạt động với dữ liệu migrate.
- Admin tạo concept + câu short_answer/scenario bằng form, publish; tạo job nhóm nhiều
  format, duyệt theo concept, commit tạo câu đúng concept và idempotent khi gọi lại.
- Người học nhận kế hoạch ngày có ngân sách, chọn confidence bắt buộc, làm mcq được server
  chấm, làm tự luận nhận rubric AI hoặc fallback tự chấm, thấy đáp án sau khi trả lời;
  lịch FSRS cập nhật; blind spots/insights/weekly hiển thị đúng số liệu.
- `make check`, `make test`, các e2e cập nhật xanh; OpenAPI/docs khớp code.
