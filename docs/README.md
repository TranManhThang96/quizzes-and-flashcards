# Tài liệu dự án

`docs/` là nguồn sự thật duy nhất (SSOT) của dự án.

| Thư mục | Nội dung |
|---|---|
| `product/` | Mục tiêu và phạm vi |
| `architecture/` | Kiến trúc, mô hình dữ liệu, SRS, triển khai, `openapi.json` |
| `decisions/` | Quyết định kiến trúc ngắn, mỗi quyết định một file |
| `specs/` | Spec thiết kế |
| `plans/` | Kế hoạch triển khai |

Thư mục nào chưa có thì tạo khi có tài liệu đầu tiên.

## Quy ước

- Thay đổi hành vi, schema hay deploy thì cập nhật tài liệu trong cùng commit.
- Hợp đồng API lấy từ OpenAPI của FastAPI: chạy `cd backend && uv run python -m scripts.export_openapi` rồi commit `architecture/openapi.json`. Không sửa tay.
- Tài liệu lệch code thì tài liệu là chuẩn cho tới khi có quyết định mới được ghi lại.

## Mục lục

- [Hướng dẫn sử dụng](huong-dan-su-dung.md)
- [Triển khai](architecture/deploy.md)
- [Giao diện web](architecture/frontend.md)
- [Hướng dẫn chạy local](huong-dan-chay-local.md)
- [Hướng dẫn chạy trên server](huong-dan-chay-server.md)
- [Pipeline nội dung AI](architecture/ai-pipeline.md)
- [SRS](architecture/srs.md)
- [Design spec](specs/2026-11-02-quizzes-and-flashcards-design.md)
- [Spec nâng cấp 2026-11-16: pipeline, admin console, app](specs/2026-11-16-platform-upgrade-design.md)
- [Spec 2026-12-23: Personal Knowledge Trainer (concept-centric, FSRS, blind spots)](specs/2026-12-23-personal-knowledge-trainer-design.md)
- [Plan 1: nền tảng backend](plans/2026-11-02-foundation-backend.md)
- [Plan 2: chủ đề, item, SRS, ôn tập, đề](plans/2026-11-03-topics-items-srs-exams.md)
- [Plan 3: pipeline nội dung AI](plans/2026-11-03-ai-content-pipeline.md)
- [Plan 4: SPA React và PWA](plans/2026-11-03-spa-pwa-frontend.md)
- [Plan 5: pipeline sinh nội dung có duyệt](plans/2026-11-16-generation-review-pipeline.md)
- [Plan 6: admin console](plans/2026-11-16-admin-console.md)
- [Plan 7: app học](plans/2026-11-16-study-app.md)
- [Thứ tự thực thi còn lại](plans/2026-11-16-remaining-work.md)
- [Plan 8: bước 1, SM-2 → FSRS](plans/2026-12-23-fsrs-scheduler.md)
- [Plan 9: bước 2, Confidence + Blind Spots](plans/2026-12-23-confidence-blind-spots.md)
- [Plan 10: bước 3, concept-centric và câu mở tự chấm](plans/2026-12-23-concept-centric.md)
