# Nâng cấp toàn diện: pipeline sinh nội dung, admin console, app học

Ngày: 2026-11-16. Trạng thái: chờ chủ dự án duyệt bản viết.
Nguồn yêu cầu: `task.md` (2026-11-16). Thay thế các phần liên quan trong
[spec 2026-11-02](2026-11-02-quizzes-and-flashcards-design.md): mục 4 (worker),
mục 9 (pipeline), mục 11 (frontend). Các mục còn lại giữ nguyên.

## 1. Mục tiêu

1. Bỏ tiến trình `worker`. Sinh nội dung chạy trong process `api`; admin tạo job, poll
   trạng thái, và chỉ nhận nội dung khi job xong.
2. Kết quả AI **không** ghi thẳng vào `items`. Nó nằm ở bảng chờ duyệt; admin sửa, xoá,
   chọn từng câu trong modal rồi mới lưu.
3. Chống trùng hai lớp: khoá chính xác hiện có, cộng so khớp ngữ nghĩa bằng embedding
   (`pgvector`) và fallback trigram (`pg_trgm`).
4. Dựng lại giao diện quản trị theo hướng console chuyên nghiệp, ưu tiên desktop: sidebar
   có icon, bảng dữ liệu dày, filter, drawer, bulk action, command palette.
5. Dựng lại giao diện học theo hướng app hiện đại, mobile-first: tab có icon, dashboard
   tiến độ, phiên ôn có thanh tiến độ và tóm tắt, lịch sử đề, từ điển từ vựng, biểu đồ.
6. Bổ sung API còn thiếu để hai giao diện trên không phải giả lập dữ liệu.

Tiêu chí thành công:

- Chỉ cần `make api` + `make web`; không còn `make worker`, không còn service `worker`.
- Tạo job → thấy tiến độ → modal duyệt mở khi xong → sửa/xoá/chọn → lưu; trước khi bấm lưu
  không có item nào trong kho.
- Câu trùng chính xác bị chặn; câu gần nghĩa bị cảnh báo kèm câu gốc và điểm tương đồng.
- Mọi màn admin ở 1280px dùng được bàn phím, bảng sticky header, thao tác hàng loạt.
- Mọi màn app ở 390×844 không tràn ngang, mục tiêu chạm ≥ 44px, có dark mode.

## 2. Quyết định đã chốt

| Chủ đề | Quyết định |
|---|---|
| Nơi chạy generation | Asyncio task trong `lifespan` của `api`, bầu chọn bằng `pg_try_advisory_lock` |
| Hàng đợi | Giữ bảng `generation_jobs`; giữ claim `FOR UPDATE SKIP LOCKED`, heartbeat, reclaim |
| Kết quả AI | Bảng mới `generation_candidates`; chưa phải `items` |
| Duyệt | Modal hai cột; sửa theo `kind`; lưu mặc định `draft`, tuỳ chọn xuất bản ngay |
| Chống trùng | Hash chính xác + cosine embedding + trigram fallback |
| Trùng chéo chủ đề | Chỉ cảnh báo, không chặn |
| Style admin | Linear-style, desktop-first, nền xám trung tính, accent xanh ngọc giữ thương hiệu |
| Style app | Studio, mobile-first, nền ấm, serif chỉ cho tiêu đề lớn, accent xanh ngọc |
| Dependency mới | Không thêm thư viện UI/chart; icon SVG inline, chart SVG tự vẽ |

## 3. Kiến trúc

```mermaid
flowchart LR
  B[Browser / PWA] -->|HTTPS| N[nginx]
  N -->|/| W[web: static SPA]
  N -->|/api/| A[api: uvicorn FastAPI]
  A --> D[(Postgres + pgvector + pg_trgm)]
  A -->|runner in-process| L[LLM gateway]
  L -->|chat + embeddings| A
```

Ba container còn lại: `web`, `api`, `db` (db nằm trong stack dùng chung, không thuộc repo
này). `api` nhận thêm các biến `QUIZZ_LLM_*` và `QUIZZ_EMBEDDING_*`. Không có tiến trình
nền nào khác.

Ràng buộc vận hành:

- Runner chỉ chạy ở một instance nhờ advisory lock. Instance không giữ lock vẫn phục vụ
  request và vẫn nhận job mới; job nằm `queued` tới khi instance giữ lock rảnh.
- API restart/deploy giữa job: heartbeat ngừng, job bị reclaim sau `QUIZZ_WORKER_STALE_SECONDS`
  (mặc định 300s) và chạy lại từ chunk đầu. Candidate đã ghi được giữ nguyên; trùng trong
  cùng job bị `ON CONFLICT DO NOTHING` chặn.
- `QUIZZ_GENERATION_ENABLED=false` tắt runner (dùng cho test và môi trường không có gateway).

## 4. Pipeline sinh nội dung

### 4.1. Runner

`app/generation_runner.py`:

- `start(app)` gọi trong `create_app().lifespan`, trả handle để `stop()` khi shutdown.
- Vòng lặp: mỗi `QUIZZ_WORKER_POLL_SECONDS` (2s) reclaim job chết, rồi claim một job.
- Giữ một connection riêng cho `pg_try_advisory_lock(763_001)` suốt đời runner. Mất lock
  (connection đóng) thì instance khác tiếp quản.
- Trong lúc chạy job, task heartbeat cập nhật `heartbeat_at` mỗi 30s.
- Shutdown: set `asyncio.Event`, cancel task, đóng connection giải phóng lock. Thời gian chờ
  tối đa 10s.

`app/worker.py` và `tests/test_worker.py` bị xoá. Logic `claim_next`, `heartbeat`,
`reclaim_stale`, `finish` trong `app/jobs.py` được giữ và tái sử dụng.

### 4.2. Trạng thái job

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: runner claim
  running --> succeeded: đủ chunk + đã chấm trùng
  running --> failed: lỗi LLM/validate quá số lần
  running --> queued: heartbeat cũ (reclaim)
  succeeded --> succeeded: commit một phần
  failed --> [*]
```

- `succeeded` nghĩa là "đã sinh xong và đã chấm trùng", không phải "đã lưu item".
- `result` trong lúc chạy: `{"generated": n, "chunks_done": i, "chunks_total": t}`.
- `result` khi xong: `{"generated": n, "duplicate_in_job": m, "chunks_failed": 0}`.
- `finished_at` ghi khi vào `succeeded`/`failed`; `reviewed_at` ghi lần commit đầu tiên.
- Job cũ (trước migration) không có candidate: UI hiện "Job tạo trước bản nâng cấp, không có
  bản nháp để duyệt" và link sang `/admin/drafts`.

### 4.3. Sinh candidate

`run_job` đổi hành vi: thay vì `_insert_draft` vào `items`, ghi `generation_candidates`.

- Mỗi chunk: gọi LLM, validate bằng `parse_content`, tính `content_key` + `content_hash`,
  chèn candidate với `ON CONFLICT (job_id, content_hash) DO NOTHING`; commit cùng cập nhật
  `result`/`heartbeat_at` như hiện tại.
- Candidate cùng job trùng nhau bị bỏ và đếm vào `duplicate_in_job`.
- Hết chunk: gọi embeddings một lần cho toàn bộ candidate còn thiếu vector (batch 64), rồi
  chấm trùng (§5) và ghi `similar`, `similarity`, `blocking`.
- Lỗi embeddings không làm job thất bại: ghi `similarity_source="trigram"`, log warning.
- Lỗi LLM ở một chunk: giữ hành vi hiện tại (retry một lần ở `generate_chunk`, sau đó job
  `failed`, candidate của các chunk trước vẫn còn để admin xem).

### 4.4. Duyệt và commit

`POST /api/admin/jobs/{job_id}/commit`:

```json
{
  "publish": false,
  "items": [
    {"candidate_id": 12, "include": true, "level": "medium", "force": false,
     "content": {"type": "mcq", "prompt": "Câu hỏi", "options": ["A", "B"],
                 "answer": "A", "explanation": "Vì sao"}},
    {"candidate_id": 13, "include": false}
  ]
}
```

- Chỉ nhận job `succeeded`; job khác trả 409.
- Validate lại `content` theo `kind`. `level` lấy từ candidate nếu không gửi.
- Chấm trùng lại tại thời điểm commit bằng `content_hash` và embedding/trigram của nội dung
  đã sửa. Trùng chính xác: tự bỏ, trả trong `skipped`. Vi phạm ngưỡng cảnh báo mà không có
  `force: true`: 422 kèm danh sách để UI hỏi lại.
- Chèn `items` trong **một** transaction, `ON CONFLICT DO NOTHING`; `source_id` lấy từ job;
  `status` là `published` nếu `publish=true`, ngược lại `draft`.
- Đánh dấu candidate `saved`/`discarded`. Commit idempotent: candidate đã `saved` bỏ qua,
  chạy lại không tạo bản thứ hai.
- Trả `{"saved": n, "skipped": [{"candidate_id", "reason", "item_id"}], "items": [...]}`.

Không có đường nào tự publish. `publish=true` chỉ áp dụng cho item vừa commit; muốn duyệt
sau thì dùng `/admin/drafts`.

## 5. Chống trùng

### 5.1. Khoá chuẩn hoá

Giữ `fold()` trong `app/text.py`: NFC, casefold, gộp khoảng trắng. `content_key` là khoá
đã fold theo `kind` (prompt / front / word + POS). `content_hash` là sha256 của `kind` +
`content_key`, giữ nguyên định nghĩa hiện tại.

`items` thêm cột `content_key` để trigram không phải tính lại. Migration backfill bằng
Python trên connection của Alembic (đọc `content` JSONB, gọi `content_key`, update).

### 5.2. Embedding

- `app/embeddings.py`: `Embeddings` protocol với `embed(texts: list[str]) -> list[list[float]]`;
  cài đặt `OpenAiEmbeddings` dùng chính `openai.AsyncOpenAI` và `base_url`/`api_key` của
  gateway. Batch 64, timeout `QUIZZ_EMBEDDING_TIMEOUT_SECONDS` (30), `max_retries=0`.
- Text đem embed là `content_key`. Không thêm tiền tố.
- Vector lưu ở `items.embedding vector(1536)` và `generation_candidates.embedding vector(1536)`.
- Item tạo/sửa qua API: nếu `QUIZZ_EMBEDDING_MODEL` được đặt, tính embedding ngay; lỗi
  embeddings không làm request thất bại, chỉ log và để `NULL`.
- Lệnh bù: `python -m app.cli backfill-embeddings --limit 500` (idempotent, chỉ xử lý
  `embedding IS NULL`).

### 5.3. Ngưỡng và phân loại

| Trường hợp | Xử lý |
|---|---|
| `content_hash` trùng trong cùng topic | Chặn (unique hiện có) |
| Cosine `≥ QUIZZ_DUP_BLOCK` (0.97), cùng topic, cùng kind | Chặn |
| Cosine `≥ QUIZZ_DUP_WARN` (0.92), cùng topic | Cảnh báo, cần `force` |
| Cosine `≥ QUIZZ_DUP_WARN`, khác topic | Cảnh báo chéo chủ đề, cần `force` |
| Trigram `≥ QUIZZ_DUP_TRGM` (0.85) khi không có embedding | Cảnh báo, cần `force` |

- Truy vấn top 3, cùng `kind`, loại trừ chính nó; sắp theo `embedding <=> :vector`.
- Item `archived` vẫn tham gia so khớp và được đánh dấu `archived` trong kết quả.
- Mỗi match trả `{item_id, topic_id, topic_name, level, title, status, similarity, source,
  same_topic}`; `source` là `exact`/`embedding`/`trigram`.
- UI hiển thị "Trùng với #123 · 0.94 · cùng chủ đề" + nút xem câu gốc.

### 5.4. Fallback

`QUIZZ_EMBEDDING_MODEL` rỗng hoặc lỗi gateway → chỉ dùng hash + trigram. Không chặn job,
không chặn commit, chỉ giảm độ chính xác. UI ghi rõ "chưa bật so khớp ngữ nghĩa".

### 5.5. Hạ tầng

User `quizz` không phải superuser nên migration **không** tạo được extension. Bootstrap một
lần cho mỗi database, đặt extension vào schema riêng `extensions` để test drop schema
`public` không xoá mất:

```sql
create schema if not exists extensions;
create extension if not exists vector schema extensions;
create extension if not exists pg_trgm schema extensions;
grant usage on schema extensions to quizz, quizz_test;
alter role quizz set search_path = "$user", public, extensions;
alter role quizz_test set search_path = "$user", public, extensions;
```

- Dev: `make db-extensions` chạy `docker exec shared-postgres psql -U postgres` hai database.
- Test: cùng lệnh với `quizz_test`; `make test-backend` kiểm tra extension trước khi chạy và
  báo lỗi kèm câu lệnh nếu thiếu.
- Production: thêm bước này vào `deploy/` và `huong-dan-chay-server.md`, chạy bằng superuser
  của `shared-postgres` trước `alembic upgrade head`.
- Search_path của role là bắt buộc: DDL `vector(1536)` và toán tử `<=>`, `gin_trgm_ops` phải
  phân giải được từ schema `extensions`.
- Chiều vector cố định 1536 trong DDL. Đổi sang model khác số chiều cần migration mới và
  cập nhật `QUIZZ_EMBEDDING_DIM`; startup đọc `format_type` của cột và fail nếu lệch.

## 6. Dữ liệu và migration

| Bảng | Thay đổi |
|---|---|
| `items` | `+ content_key text NOT NULL default ''`; `+ embedding vector(1536)`; index HNSW `items_embedding_hnsw` (`vector_cosine_ops`); GIN `items_content_key_trgm` (`gin_trgm_ops`); backfill `content_key` |
| `generation_candidates` | Bảng mới, xem dưới |
| `generation_jobs` | `+ finished_at timestamptz NULL`; `+ reviewed_at timestamptz NULL` |

`generation_candidates`:

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | bigserial PK | |
| `job_id` | FK `generation_jobs` `ON DELETE CASCADE` | |
| `level` | text | enum như item |
| `kind` | text | lấy từ `job.params.kind` |
| `content` | JSONB | đã validate |
| `content_key` | text | |
| `content_hash` | text | |
| `embedding` | `vector(1536)` NULL | |
| `similar` | JSONB default `[]` | snapshot top 3 match |
| `similarity` | real NULL | điểm cao nhất |
| `similarity_source` | text NULL | `exact`/`embedding`/`trigram` |
| `blocking` | boolean default false | có match bị chặn |
| `status` | text default `pending` | `pending`/`saved`/`discarded` |
| `created_at` | timestamptz | |

Ràng buộc: unique `(job_id, content_hash)`; check `status` và `level`.

Migration chạy theo thứ tự: kiểm tra extension (thiếu thì fail với câu lệnh bootstrap), thêm cột,
backfill `content_key`, tạo bảng mới, tạo index. Không backfill embedding trong migration
(cần mạng); dùng CLI.

## 7. Hợp đồng API

### 7.1. Admin — generation

| Method + path | Body/Query | Trả |
|---|---|---|
| `POST /api/admin/jobs` | như hiện tại | `JobOut` (201) |
| `GET /api/admin/jobs` | `status`, `limit`, `offset` | `JobOut[]` |
| `GET /api/admin/overview` | | `{drafts, jobs_active, published_items, users_active, reviews_7d: DayPoint[], recent_jobs: JobOut[]}` |
| `GET /api/admin/jobs/{id}` | | `JobOut` |
| `GET /api/admin/jobs/{id}/candidates` | `status?` | `CandidateOut[]` |
| `PATCH /api/admin/jobs/{id}/candidates/{cid}` | `{level?, content?}` | `CandidateOut` |
| `DELETE /api/admin/jobs/{id}/candidates/{cid}` | | 204, đánh dấu `discarded` (giữ dấu vết) |
| `POST /api/admin/jobs/{id}/commit` | §4.4 | `CommitOut` |

`CandidateOut` thêm `similar: SimilarOut[]`, `similarity`, `blocking`, `status`.
`JobOut` thêm `finished_at`, `reviewed_at`, `candidate_count`.

### 7.2. Admin — item

| Method + path | Việc |
|---|---|
| `POST /api/admin/items/check-duplicate` | `{topic_id, kind, level, content, exclude_item_id?}` → `{matches: SimilarOut[], blocking: bool}` |
| `POST /api/admin/items` | giữ nguyên; nhận thêm `force: bool = false` để bỏ qua cảnh báo |
| `PATCH /api/admin/items/{id}` | giữ nguyên; nhận thêm `force`; tính lại key/hash/embedding |

Trùng chính xác vẫn trả 409. Cảnh báo không `force` trả 422 với `detail.matches`.

### 7.3. App

| Method + path | Query | Trả |
|---|---|---|
| `GET /api/vocab` | `q`, `topic_id`, `level`, `limit` (1–200), `offset` | `{items: VocabItem[], total}` |
| `GET /api/attempts` | `limit`, `offset` | `AttemptSummary[]` |
| `GET /api/attempts/{id}` | đã có | `Attempt` (dùng xem lại bài cũ) |
| `GET /api/stats/series` | `days` (7–90, mặc định 30) | `{days: DayPoint[], heatmap: DayPoint[], topics: TopicStat[]}` |

`VocabItem` = `{item_id, topic_id, topic_name, level, content}`.
`AttemptSummary` = `{id, exam_id, exam_title, started_at, submitted_at, score, total,
correct}`.
`DayPoint` = `{date, reviews, correct}`; `TopicStat` = `{topic_id, name, published, seen,
due, accuracy}`.

`GET /api/exams` mở rộng thêm `best_score`, `attempt_count`, `last_attempt_id` để danh sách
đề không phải gọi N+1.

`web/scripts/check-contract.mjs` cập nhật danh sách operation; `pnpm run gen:api` sinh lại
`schema.d.ts`; `docs/architecture/openapi.json` xuất lại bằng script.

## 8. Design system

### 8.1. Token

Giữ cơ chế `index.css` + `@theme inline`. Thêm:

| Token | Sáng | Tối | Dùng cho |
|---|---|---|---|
| `--bg` | `#f6f3ec` (app) / `#f7f7f8` (admin) | `#14130f` / `#0f0f11` | nền trang |
| `--surface` | `#ffffff` | `#1f1d18` / `#17171a` | card, bảng |
| `--surface-2` | `#f1ede4` | `#26241e` | header bảng, hover |
| `--line` | `#d9d3c4` | `#38352c` | viền 1px |
| `--line-strong` | `#b9b09a` | `#4a463a` | viền focus/nhấn |
| `--fg` | `#1c1a16` | `#f1ede2` | chữ chính |
| `--muted` | `#5a554a` | `#b4ae9f` | metadata |
| `--accent` | `#1d5c47` | `#7fd1b0` | CTA, active |
| `--accent-soft` | `#dfeee7` | `#1f3a31` | nền nhấn |
| `--ok` / `--ok-soft` | `#17663a` / `#e2f0e7` | `#79d49a` / `#1c3327` | published, đúng |
| `--warn` / `--warn-soft` | `#7a4d00` / `#f6ead2` | `#f0b45a` / `#3a2d18` | draft, cảnh báo |
| `--danger` / `--danger-soft` | `#a8231b` / `#f8e3e0` | `#ff8f86` / `#3d1d1a` | lỗi, archived |

Admin dùng phạm vi `.admin` override `--bg`, `--surface`, `--surface-2` sang xám trung tính;
accent giữ nguyên để không tách thương hiệu. Contrast test bổ sung các cặp mới
(`fg/surface-2`, `muted/surface-2`, `ok/ok-soft`, `warn/warn-soft`, `danger/danger-soft`,
`fg/ok-soft`…) và giữ ngưỡng 4.5:1.

Typography:

- App: `--font-display` (serif) chỉ cho số lớn và tiêu đề hero; mọi nhãn/nút dùng sans.
  Thang 12/14/16/20/28/40.
- Admin: sans toàn bộ; base 13px, metadata 12px, tiêu đề trang 20px; ID và hash dùng mono.
- Bán kính: admin 8px, app 16–20px.

### 8.2. Component

Thư mục `web/src/components/ui/` (dùng chung) và `web/src/components/admin/`:

| Component | Trách nhiệm |
|---|---|
| `Button` | 4 variant, 3 size, `loading`, icon slot |
| `Badge` | `draft/published/archived`, level, kind, trùng |
| `DataTable` | cột khai báo, sticky header, sort client, chọn hàng, empty/loading, phân trang |
| `Drawer` | `<dialog>` + focus trap, mở từ phải, footer cố định |
| `Modal` | `<dialog>`, size `md/lg/full` |
| `Confirm` | hộp thoại xác nhận, trả Promise |
| `Toast` | context + `aria-live`, tự ẩn 4s |
| `Toolbar` | search, filter chips, bulk actions |
| `Pagination` | tổng, trang, chọn size |
| `EmptyState` / `Skeleton` | trạng thái rỗng/tải |
| `Icon` | bộ SVG inline 20 icon (home, layers, file-text, check, users, book, chart, search, plus, x, chevron, trash, edit, play, flame, clock, target, settings, sun, moon) |
| `CommandPalette` | ⌘K/Ctrl+K, nhóm lệnh, điều hướng phím |
| `Field`, `Input`, `Select`, `Textarea`, `Switch` | nhãn + hint + lỗi, `aria-describedby` |
| `ProgressBar`, `ProgressRing`, `Sparkline`, `BarChart`, `Heatmap` | SVG thuần, dùng token |

Không dùng `<dialog>` cho drawer nếu trình duyệt không hỗ trợ? Baseline 2022 hỗ trợ; PWA
mục tiêu Chromium/Safari 16+. Ghi rõ trong docs.

### 8.3. Admin shell

- Grid `[240px 1fr]`; sidebar nền `--surface` + viền phải; topbar 56px sticky.
- Sidebar: logo + tên; nhóm `Nội dung` (Tổng quan, Nguồn & sinh, Duyệt nháp, Items, Chủ đề),
  `Đề` (Đề kiểm tra), `Hệ thống` (Tài khoản); item 36px, icon 16px, active có vạch 2px accent
  + nền `--accent-soft`; footer: user chip, theme toggle, đăng xuất.
- Topbar: breadcrumb, ô tìm kiếm mở palette, badge "N nháp", avatar.
- Nội dung: `max-w-[1600px]`, padding 24–32px, page header (title + mô tả + action).
- <1024px: sidebar thành drawer; bảng cuộn ngang. Admin không tối ưu cho điện thoại.

### 8.4. Màn admin

| Màn | Thay đổi chính |
|---|---|
| Tổng quan | 4 KPI (nháp, job đang chạy, item published, user hoạt động), sparkline 7 ngày, danh sách 5 job gần nhất, nút nhanh "Tạo nguồn", "Duyệt nháp" |
| Nguồn & sinh | Hai cột: danh sách nguồn (search, kind badge, chars, ngày) + panel tạo nguồn dạng drawer; form job (chủ đề, kind, số theo level, preview nguồn); bảng job có progress bar, trạng thái, người tạo, thời gian; job `succeeded` có nút "Duyệt N câu" mở modal và modal tự mở khi job vừa xong |
| Duyệt nháp | DataTable: checkbox, preview 1 dòng, kind/level/topic, nguồn, ngày; bulk publish/archive; drawer sửa; filter topic/kind/level |
| Items | DataTable đầy đủ: search, filter status/topic/kind/level, sort, phân trang; bulk publish/archive; drawer editor theo kind; panel trùng |
| Chủ đề | Bảng có số item theo trạng thái, sửa inline, xoá có confirm |
| Đề kiểm tra | Builder hai cột (cấu hình + preview trực tiếp), bảng đề, drawer chi tiết câu, đổi câu, publish/archive có confirm |
| Tài khoản | Bảng user, tạo trong drawer, đổi role/mật khẩu/limit trong drawer, khoá có confirm |

### 8.5. Review modal

Kích thước `min(1120px, 94vw) × 86vh`, hai cột:

- Trái (380px): danh sách candidate, checkbox chọn, badge level/kind, trạng thái trùng
  (đỏ = chặn, vàng = cảnh báo), đếm "12/18 chọn".
- Phải: editor theo kind + preview. Câu hỏi: `prompt`, danh sách lựa chọn (thêm/xoá/đổi thứ
  tự), radio chọn đáp án, `explanation`, `type`. Flashcard: front/back. Vocab: word, POS,
  meaning, IPA, examples (thêm/xoá dòng).
- Panel trùng dưới editor: match gần nhất, nút "Xem câu gốc" mở drawer item.
- Footer: "Lưu N câu (draft)" + checkbox "Xuất bản ngay" + "Bỏ tất cả".
- Sửa candidate gọi PATCH debounce 400ms; lỗi validate hiện tại field.
- Đóng modal giữa chừng: candidate vẫn `pending`, job vẫn `succeeded`, mở lại từ bảng job.

### 8.6. App shell

- Khung `max-w-[520px]`, header dính trên (trừ màn Study), tab bar dưới 5 mục có icon:
  Hôm nay, Ôn, Đề, Từ vựng, Thống kê. "Câu sai" vào từ segmented control ở màn Ôn và card
  ở Hôm nay; route `/review-wrong` giữ nguyên.
- Theme toggle ở header; lưu `localStorage["theme"]`, mặc định theo `prefers-color-scheme`.
- Chuyển động 150–220ms, tôn trọng `prefers-reduced-motion`, không confetti.

### 8.7. Màn app

| Màn | Thay đổi chính |
|---|---|
| Đăng nhập | Hero thương hiệu, hiện/ẩn mật khẩu, lỗi rõ, nút disabled khi gửi |
| Hôm nay | Lời chào + ngày; streak chip; card hero progress ring `done/(done+due+new)`; CTA "Bắt đầu ôn"; dải 7 ngày; 3 KPI; danh sách chủ đề có progress; card đề gần nhất; card câu sai |
| Ôn | Segmented "Tất cả / Câu sai"; filter topic/level dạng chip; thanh tiến độ + `i/n`; thẻ lật; chọn đáp án; phím tắt 1–4/Space/←→; swipe trái/phải; "Bỏ qua"; tóm tắt phiên (số thẻ, đúng %, thời gian, phân bố grade) |
| Đề | Tabs "Có thể làm / Lịch sử"; card hiện điểm cao nhất, số lần làm; runner có progress, grid câu dạng drawer, confirm nộp khi còn câu trống; kết quả có ring điểm, filter đúng/sai, expand từng câu; sửa lỗi 409 khi nộp lại bằng cách tải attempt đã nộp |
| Từ vựng | Search debounce 300ms, chip topic/level, danh sách từ + IPA + nghĩa, bottom sheet chi tiết có ví dụ và phát âm |
| Thống kê | Toggle 7/30 ngày; bar chart lượt ôn/ngày + đường độ chính xác; heatmap 12 tuần; mastery theo chủ đề; 4 số tổng |
| Offline / cập nhật | Giữ hành vi hiện tại, style lại theo token mới |

## 9. Kiểm thử

Backend (Postgres thật):

- Runner: claim job, chạy xong, ghi candidate; advisory lock chỉ cho một runner; reclaim sau
  restart; shutdown không để job treo; `QUIZZ_GENERATION_ENABLED=false` không chạy.
- Candidate API: list/patch/delete/commit; validate theo kind; sửa `answer` được; commit
  idempotent; `publish=true` tạo item published; job chưa xong trả 409.
- Chống trùng: hash chặn; embedding chặn/cảnh báo theo ngưỡng (fake embedder); trigram fallback;
  lỗi embedder không làm job fail; `force` bỏ qua cảnh báo nhưng không bỏ qua hash.
- API mới: vocab search/filter, attempts list, stats series (biên ngày, timezone).
- Migration: thiếu extension → fail với thông điệp; backfill `content_key` đúng với dữ liệu cũ.

Frontend (Vitest, logic thuần):

- `lib/dedupe.ts`: map match → nhãn/màu/mức chặn.
- `lib/stats.ts`: gom ngày, điền ngày trống, tính heatmap, mastery.
- `lib/studySummary.ts`: đếm grade, accuracy, thời gian.
- `lib/command.ts`: lọc/xếp hạng lệnh palette.
- `lib/contrast.test.ts`: cập nhật cặp token mới.

E2E (Playwright, stack thật):

- Cập nhật selector cho admin sources/items; thêm luồng sửa item bằng form và bulk publish.
- Luồng generation cần gateway thật nên kiểm bằng backend test + thủ công; e2e chỉ kiểm UI
  hiển thị candidate từ fixture DB nếu có.

## 10. Rollout và tài liệu

Thứ tự:

1. `make db-extensions` cho `quizz` và `quizz_test`.
2. `alembic upgrade head`; chạy `backfill-embeddings` (tuỳ chọn, có thể bỏ trống và để item cũ
   không tham gia so khớp ngữ nghĩa).
3. Deploy `api` (runner bật) và cập nhật env; deploy `web`.
4. Xoá service `worker` khỏi compose; job `queued` cũ sẽ được API xử lý.
5. Smoke: tạo nguồn → tạo job → modal → sửa đáp án → lưu → thấy item trong Drafts; tạo đề;
   làm bài trên mobile; xem lịch sử.

Tài liệu cập nhật trong cùng commit:

- `docs/huong-dan-su-dung.md`: còn 2 terminal; luồng duyệt mới; chống trùng; quyền admin.
- `docs/architecture/ai-pipeline.md`: runner, candidate, commit, embedding, extension.
- `docs/architecture/frontend.md`: token, component, route, màn mới.
- `docs/architecture/deploy.md`: bỏ `worker`, thêm extension, env LLM ở `api`.
- `docs/architecture/openapi.json`: xuất lại.
- `Makefile`: bỏ `worker`, thêm `db-extensions`; `make api` export env LLM.
- `deploy/docker-compose.yml`, `deploy/.env.example`.
- `docs/README.md`: thêm spec này.

## 11. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| API restart giữa job, tốn lại token chunk đã xong | Chấp nhận; candidate đã ghi giữ nguyên, trùng bị chặn |
| Gateway không hỗ trợ `embeddings` | Fallback trigram, job vẫn thành công; UI ghi rõ |
| Model embeddings khác 1536 chiều | Startup kiểm tra config/DDL; docs ghi cách đổi |
| Admin đóng modal mất lựa chọn | Candidate lưu DB; mở lại từ job; không mất nội dung |
| Hai admin commit cùng job | Transaction + `ON CONFLICT`; candidate đã `saved` bỏ qua |
| Danh sách candidate lớn (50) làm modal nặng | Không render editor cho mọi câu; chỉ câu đang chọn |
| Embedding tốn phí | Chỉ gọi cho candidate mới và item thay đổi; backfill theo lô |
| Xoá worker khi còn job chạy | Reclaim của API tiếp quản; không mất candidate |

## 12. Tiêu chí nghiệm thu

- Không còn tham chiếu `worker` trong code chạy, compose, Makefile, docs hướng dẫn.
- Tạo job khi chỉ chạy `make api`; poll tới `succeeded`; modal duyệt mở; sửa đáp án/lựa chọn;
  xoá 1 câu; lưu 2 cấu hình (draft và publish) đúng.
- Không có item nào được tạo trước commit.
- Câu trùng chính xác bị chặn; câu gần nghĩa hiện cảnh báo kèm điểm và câu gốc.
- Admin ở 1440×900: sidebar icon, bảng sticky header, filter, phân trang, bulk action,
  drawer sửa item theo kind, ⌘K hoạt động, toast/confirm hoạt động.
- App ở 390×844: 5 tab có icon, home có ring/streak/mastery, study có thanh tiến độ + phím
  tắt + tóm tắt, đề có lịch sử, từ vựng search được, thống kê có chart.
- `make check` xanh; `pnpm run check:contract` và `check:api` xanh.
