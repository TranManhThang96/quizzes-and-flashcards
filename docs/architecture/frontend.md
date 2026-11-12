# Giao diện web

SPA React + TypeScript, phục vụ bởi container `web`. Tài liệu này ghi cấu trúc, token thiết kế, cách chạy và những giới hạn đã biết. Hợp đồng API lấy từ `docs/architecture/openapi.json`; kế hoạch triển khai ở `plans/2026-11-03-spa-pwa-frontend.md`.

## Cấu trúc

```
web/
  index.html            # shell HTML, theme-color theo sáng/tối
  src/
    main.tsx            # khởi động, đăng ký service worker
    routes.tsx          # bảng route; mỗi màn và mỗi layout là một chunk lazy
    queryClient.ts      # TanStack Query: 401 xóa cache me, lỗi mạng hiện màn offline
    index.css           # token màu, focus, prefers-reduced-motion
    api/                # schema.d.ts (sinh ra), errors, client, types, endpoints, status
    lib/                # logic thuần, có Vitest
    auth/               # useMe, RequireAuth, RequireAdmin
    components/         # ui.tsx, layout, StudyCard, ExamRunner, ExamBuilder, ItemViews, ...
    pages/              # Login, user/*, admin/*
    pwa/                # đăng ký service worker, cờ "có bản mới"
  scripts/              # check-contract, check-pwa, make-icons
  e2e/                  # Playwright
```

- `user/` và `admin/` tách chunk riêng: khu người dùng không tải mã quản trị.
- Kiểu request/response sinh từ OpenAPI, nên đổi route hay trường ở backend làm `pnpm run typecheck` đỏ. Sửa ở SPA, không sửa `schema.d.ts` bằng tay.
- Server state chỉ ở TanStack Query. Hai cờ giao diện (API không với tới được, có bản mới) dùng `useSyncExternalStore`.

## Token thiết kế

Màu khai báo một lần trong `web/src/index.css`, dùng qua utility Tailwind (`bg-surface`, `text-fg`, ...). Component không chứa mã hex.

| Cặp | Sáng | Tối |
|---|---|---|
| `fg` / `bg` | 15.68 | 15.89 |
| `fg` / `surface` | 17.37 | 14.39 |
| `fg` / `accent-soft` | 14.50 | 10.51 |
| `muted` / `bg` | 6.69 | 8.40 |
| `muted` / `surface` | 7.41 | 7.61 |
| `accent` / `bg` | 7.09 | 10.31 |
| `accent` / `surface` | 7.85 | 9.34 |
| `accent` / `accent-soft` | 6.55 | 6.82 |
| `danger` / `bg` | 6.49 | 8.43 |
| `danger` / `surface` | 7.19 | 7.64 |
| `danger` / `accent-soft` | 6.00 | 5.58 |
| `ok` / `bg` | 6.32 | 10.35 |
| `ok` / `surface` | 7.00 | 9.38 |
| `warn` / `bg` | 6.56 | 10.07 |
| `warn` / `surface` | 7.27 | 9.13 |
| `on-accent` / `accent` | 7.85 | 8.52 |
| `on-accent` / `ok` | 7.00 | 8.55 |
| `on-accent` / `warn` | 7.27 | 8.32 |
| `on-danger` / `danger` | 7.19 | 8.36 |

Ngưỡng của test là 4.5:1 cho mọi cặp ở trên; thấp nhất hiện tại là 5.58. Bảng sinh từ chính `index.css` và danh sách cặp trong `contrast.test.ts`, nên đổi màu mà quên cập nhật tài liệu thì test vẫn bắt được, còn bảng này chỉ để đọc.

Chuyển động tắt theo `prefers-reduced-motion`; focus dùng `:focus-visible` nên chỉ hiện khi điều hướng bằng bàn phím. Hình dạng chữ: tiêu đề `ui-serif`, nội dung `ui-sans-serif`; font hệ thống để PWA dùng offline được và không phụ thuộc mạng.

## PWA và hành vi offline

- Service worker do `vite-plugin-pwa` sinh (`registerType: "prompt"`). Precache chỉ app shell: JS, CSS, HTML, icon, manifest. **Không có mục nào dưới `/api`** trong precache, và `/api/*` là route `NetworkOnly`. `pnpm run build` chạy `scripts/check-pwa.mjs` và thất bại nếu điều này sai.
- Điều hướng phía client dùng `navigateFallback: /index.html` và loại `/api/` khỏi fallback.
- Mất mạng: shell vẫn mở, `GET /api/auth/me` lỗi mạng nên hiện màn "Bạn đang offline" kèm nút Thử lại. Đang dùng app mà rớt mạng thì có banner cảnh báo phía trên. Không có dữ liệu nào được lưu để học offline (spec mục 2).
- Bản mới: khi service worker phát hiện bản khác, app hiện "Có bản mới của ứng dụng" + nút Tải lại; bấm thì service worker mới nhận việc và trang tải lại. App kiểm tra bản mới mỗi giờ.
- Cache của nginx: `index.html`, `sw.js`, `manifest.webmanifest` là `no-cache`; `/assets/*` (tên có băm) là `immutable` một năm; mỗi response chỉ có một `Cache-Control` nhờ `proxy_hide_header` ở nginx host.

## Route

| Route | Màn |
|---|---|
| `/login` | Đăng nhập |
| `/`, `/study`, `/review-wrong`, `/exams`, `/exams/:id`, `/vocab`, `/stats` | Khu người dùng, thanh điều hướng dưới |
| `/admin`, `/admin/topics`, `/admin/sources`, `/admin/drafts`, `/admin/items`, `/admin/exams`, `/admin/users` | Khu quản trị, nav dọc trên màn rộng |

`RequireAuth` gác toàn bộ trừ `/login`; `RequireAdmin` chỉ ẩn giao diện, server mới chặn `/api/admin/*`.

## Chạy và kiểm

```bash
cd web
pnpm install
pnpm run gen:api          # sinh src/api/schema.d.ts từ docs/architecture/openapi.json
pnpm run check:contract   # báo thiếu route nào của plan 2/3
pnpm run typecheck
pnpm test                 # Vitest cho src/lib và src/api
pnpm run build            # tsc + vite build + check-pwa
```

Dev: API chỉ nhận request ghi khi `Origin` khớp `QUIZZ_APP_ORIGIN`, và Vite giữ nguyên `Origin` khi proxy. Vì vậy chạy API với `QUIZZ_APP_ORIGIN=http://127.0.0.1:8088` và `QUIZZ_COOKIE_SECURE=false`, rồi:

```bash
pnpm run dev --host 127.0.0.1 --port 8088 --strictPort
```

Smoke test cần stack đầy đủ (plan 2 và 3) và dùng nginx thật trong `deploy/smoke/`; xem mục "Smoke test bằng Playwright" trong `architecture/deploy.md`.

## Giới hạn đã biết

- Học cần mạng. Không có hàng đợi offline, không đồng bộ.
- Câu hỏi trong hàng đợi học có sẵn `answer`/`explanation` để client tự chấm. Vì kho nội dung dùng chung, người dùng đăng nhập có thể tra đáp án của câu nằm trong đề; API đề vẫn không gửi đáp án trước khi nộp. Chặn hẳn cần chấm câu hỏi ở server (ngoài phạm vi bản này).
- `/vocab` liệt kê thẻ `vocab` trong hàng đợi hôm nay (tối đa 100), vì API không có endpoint danh sách từ vựng.
- Admin sửa item bằng JSON; chưa có form riêng cho từng `kind`.
- Nộp bài đã được server chấm nhưng phản hồi bị mất: bấm nộp lại trả 409 và UI vẫn ở màn làm bài. Chưa tự tải lại kết quả cũ; có thể bổ sung bằng `GET /api/attempts/{id}` (endpoint đã có ở plan 2).
- Hàng đợi duyệt hiện 50 nháp mới nhất, chưa phân trang.
- Nút nghe phụ thuộc giọng có sẵn trên máy; máy không có giọng tiếng Anh thì nút không hiện. Chưa kiểm trên iOS Safari thật.
- Tương phản màu được test tự động trên các cặp token (`web/src/lib/contrast.test.ts`, ngưỡng 4.5:1) bằng công thức WCAG 2.x. Đây không phải khẳng định đạt WCAG: chưa thử với trình đọc màn hình thật, chưa kiểm trạng thái focus trên từng màn.
