# Pipeline nội dung AI

Nguồn: spec mục 4–5. Code: `backend/app/extract.py`, `chunking.py`, `llm.py`,
`embeddings.py`, `dedupe.py`, `generation.py`, `jobs.py`, `generation_runner.py`.

## Luồng

1. Admin tạo nguồn: dán văn bản, tải PDF hoặc nhập URL. `api` trích văn bản ngay trong
   request và trả `preview` 500 ký tự.
2. Admin tạo job: chọn nguồn, chủ đề, loại nội dung (`flashcard`/`vocab`/`question`) và số
   câu theo từng level. `api` ghi `generation_jobs` rồi trả ngay. Bước 3 giữ nguyên tham số
   `kind`; bước 4 đổi sang nhóm `{format, mastery_level, level, count}`.
3. Runner **trong process `api`** claim job, chia văn bản thành chunk, gọi LLM tuần tự và ghi
   `generation_candidates` (bước 3 vẫn lưu `kind`; candidate `question` giữ `content.type`
   để bước 4 chuyển sang từng format). Không có câu hỏi nào được tạo ở bước này.
4. Runner gắn embedding và điểm trùng cho candidate theo `format = legacy_format(kind,
   content)`, rồi đánh job `succeeded`.
5. Admin poll job; khi xong, mở modal duyệt: sửa, xoá, chọn từng câu.
6. `POST /api/admin/jobs/{id}/commit` mới ghi `questions` và `concepts` (mặc định `draft`,
   tuỳ chọn `published`). Bước 3 tạm thời tạo một concept riêng cho từng candidate
   (`title = question_title(format, content)`, `summary = ""`), `format = legacy_format(...)`,
   `mastery_level = default_mastery(format)`; admin gộp các concept mảnh sau. Bước 4 thay
   bằng concept nhóm thật.

Không có tiến trình nền riêng. Một instance `api` giữ advisory lock và chạy runner; instance
khác vẫn phục vụ request.

## Trích văn bản

| Nguồn | Cách làm | Lỗi |
|---|---|---|
| Văn bản dán | `clean_text` bỏ NUL, chuẩn hoá `\r\n`, cắt khoảng trắng cuối dòng | rỗng → 422; quá 200.000 ký tự → 413 |
| PDF | `pypdf` trong threadpool | không có text layer → 422; tệp hỏng → 422; quá 20 MB → 413 |
| URL | `httpx` tải, `trafilatura` bóc nội dung chính | xem mục chống SSRF |

Byte NUL bị bỏ vì PostgreSQL không nhận `\x00` trong cột `text`.

## Chống SSRF cho URL

- Chỉ `http`/`https`; URL có userinfo bị từ chối.
- Phân giải DNS, từ chối mọi địa chỉ loopback/private/link-local/reserved/multicast, kể cả
  IPv4-mapped IPv6.
- Kết nối đúng IP đã kiểm tra, giữ `Host` và SNI gốc.
- `trust_env=False`; redirect tối đa 3 lần, kiểm tra lại mỗi lần; timeout 15 giây; trần 5 MB.
- Chỉ nhận `text/html` và `application/xhtml+xml`.

## Prompt và schema

Một lần gọi cho mỗi chunk. Prompt nêu chủ đề, loại nội dung, số item từng level, thang level
và schema `content`; văn bản nguồn nằm giữa `<<<` và `>>>`. Client ép
`response_format={"type": "json_object"}`; nếu gateway trả 400 vì không hỗ trợ, thử lại một
lần không kèm tham số rồi dựa vào prompt + validate + retry.

Đầu ra:

```json
{"items": [{"level": "easy|medium|hard|expert", "content": {"...": "..."}}]}
```

`content` validate bằng pydantic theo format suy ra từ `kind` (`legacy_format`): `flashcard`,
`vocab`, hoặc `mcq`/`true_false` theo `content.type` của `question`. Candidate `question` lưu
lại `content.type` để bước 4 biết format; các câu không phải `question` không có `type`.
Câu vượt số lượng bị bỏ; sai schema retry một lần, sai nữa thì job `failed` với lý do.

## Chống trùng

Ba lớp, chạy khi sinh candidate và chạy lại lúc commit:

| Lớp | Cách | Hành vi |
|---|---|---|
| Hash chính xác | `(topic_id, content_hash)` | Trùng trong cùng topic: chặn; khác chủ đề cảnh báo |
| Cosine embedding | `questions.embedding <=> candidate.embedding`, cùng `format` | ≥ 0.97 cùng topic: chặn; ≥ 0.92: cảnh báo, cần `force` |
| Trigram | `similarity(questions.content_key, candidate.content_key)`, cùng `format` | Fallback khi không có embedding; ≥ 0.85 cảnh báo |

- Trùng chéo chủ đề chỉ cảnh báo, không chặn.
- Câu `archived` vẫn tham gia so khớp.
- Lỗi gateway embeddings không làm job thất bại: candidate không có vector và dùng trigram.
- `QUIZZ_EMBEDDING_MODEL` rỗng = tắt so khớp ngữ nghĩa.
- `content_key` là `fold()` của: flashcard → `front`; vocab → `word` + `part_of_speech`; mcq,
  true_false, short_answer → `prompt`; scenario → `situation` + `prompt` (NFC, casefold, gộp
  khoảng trắng). `content_hash = sha256(f"{format}\\n{content_key}")`.

## Hạ tầng extension

User app không phải superuser, nên extension được cài một lần vào schema riêng:

```sql
create schema if not exists extensions;
create extension if not exists vector schema extensions;
create extension if not exists pg_trgm schema extensions;
grant usage on schema extensions to <app_user>, <test_user>;
alter role <app_user> set search_path = "$user", public, extensions;
alter role <test_user> set search_path = "$user", public, extensions;
```

Dev/test: `make db-extensions`. Production: chạy `deploy/extensions.sql` bằng superuser trước
`alembic upgrade head`. Chiều vector cố định 1536 trong DDL.

## Hàng đợi

- Runner giữ `pg_try_advisory_lock(763001)` suốt đời; chỉ một instance xử lý job.
- Claim: `SELECT ... WHERE status='queued' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`.
- Heartbeat mỗi 30 giây. Job `running` có heartbeat cũ hơn 5 phút bị đưa về `queued` và
  `attempts + 1`; đủ 3 lần thì `failed`.
- Shutdown: task bị cancel, connection giữ lock đóng, job đang chạy được reclaim sau đó.
- Job bị reclaim chạy lại từ chunk đầu; candidate đã ghi bị `ON CONFLICT DO NOTHING` chặn nên
  không nhân đôi, chỉ tốn lại token của các chunk đã xong.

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
| Poll job | 2 giây | `QUIZZ_WORKER_POLL_SECONDS` |
| Heartbeat | 30 giây | `QUIZZ_WORKER_HEARTBEAT_SECONDS` |
| Job chết | 300 giây | `QUIZZ_WORKER_STALE_SECONDS` |
| Số lần chạy | 3 | `QUIZZ_WORKER_MAX_ATTEMPTS` |
| Bật runner | `true` | `QUIZZ_GENERATION_ENABLED` |

## Commit

- Chỉ nhận job `succeeded`.
- Body bước 3 vẫn là `items[]`; mỗi candidate có thể kèm `content`/`level` đã sửa và `force`.
- Với mỗi candidate được lưu, commit tạo một `Concept` (`title = question_title(format,
  content)`, `summary = ""`) và một `Question` (`format = legacy_format(kind, content)`,
  `mastery_level = default_mastery(format)`, `source_id` là nguồn của job) trong một
  transaction. `content` lưu vào câu đã bỏ `type` với câu trắc nghiệm.
- `CommitOut` trả `{saved, skipped, items: list[QuestionOut]}`; `SkippedOut` có
  `question_id` khi trùng trong chủ đề. Trùng hash bị bỏ, không để lại concept rỗng.
- Candidate đã `saved` bị bỏ qua, candidate `discarded` được báo `missing`, nên commit lại
  không nhân đôi.
- `publish=true` tạo câu `published`; mặc định `draft`.

## Chạy lại và lỗi

- LLM lỗi mạng/SDK: job `failed`, admin tạo job mới.
- Chunk sai schema: retry một lần kèm lỗi; vẫn sai thì job `failed`, candidate của các chunk
  trước vẫn còn trong DB để xem.
- Embeddings lỗi: log warning, candidate dùng trigram.
