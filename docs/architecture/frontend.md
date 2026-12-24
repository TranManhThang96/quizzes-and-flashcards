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
    lib/                # logic thuần, có Vitest (dashboard, stats, studySummary, theme, install)
    auth/               # useMe, RequireAuth, RequireAdmin
    components/         # ui.tsx (barrel), layout, StudyCard, StudySession, ExamRunner, ExamBuilder
    components/study/   # FlipCard, ChoiceCard, OpenAnswerCard (study card by format), content
    components/ui/      # button, field, icon, badge, progress, charts, Modal, Drawer,
                        # Confirm (+useConfirm), Toast (+useToast), ThemeToggle
    components/admin/   # shell parts, DataTable, Toolbar, Pagination, QuestionEditor/Fields,
                        # QuestionDrawer/Table, DuplicatePanel, SourceDrawer, JobForm,
                        # ReviewModal, CandidateEditor, CommandPalette, ExamPreview
    components/app/     # AppHeader, TabBar, ProgressRing, StreakStrip, TopicProgress,
                        # SessionSummary, ScoreRing, Heatmap, TopicMastery, VocabSheet, InstallBanner
    hooks/              # useTheme, useInstallPrompt, useOnline, useSpeech, useLogout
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

Token bổ sung cho khu app: `surface-2` (nền phụ, track của progress bar), `line-strong` (viền nhấn/focus), `ok-soft`, `warn-soft`, `danger-soft` (chip và banner trạng thái). Các cặp mới cũng nằm trong test, thấp nhất 5.84:1:

| Cặp | Sáng | Tối |
|---|---|---|
| `fg` / `surface-2` | 14.87 | 13.26 |
| `muted` / `surface-2` | 6.34 | 7.02 |
| `fg` / `ok-soft`, `warn-soft`, `danger-soft` | 14.77 / 14.58 / 14.11 | 11.57 / 11.45 / 12.92 |
| `ok` / `ok-soft` | 5.95 | 7.54 |
| `warn` / `warn-soft` | 6.10 | 7.26 |
| `danger` / `danger-soft` | 5.84 | 6.86 |

Khu quản trị có phạm vi `.admin`: nền/surface chuyển sang xám trung tính (`#f7f7f8` / `#0f0f11`), chữ `#18181b` / `#f4f4f5`, bán kính 8px qua `--radius-field`/`--radius-card`; accent giữ nguyên thương hiệu. `contrast.test.ts` đọc cả block `.admin` và kiểm các cặp `fg`/`muted` trên `surface`/`surface-2` (thấp nhất 5.58:1).

### Theme

- `useTheme()` trả `{theme, resolved, setTheme}`; `theme` là lựa chọn lưu ở `localStorage["theme"]` (`light`/`dark`/`system`, mặc định `system`), `resolved` là màu đang vẽ.
- Hook áp `document.documentElement.dataset.theme = resolved` và class `dark`; `index.css` khai báo palette tối cho cả `:root[data-theme="dark"]` lẫn `prefers-color-scheme` khi chưa chọn tay.
- `ThemeToggle` nằm ở header app; đăng nhập và màn offline cũng gọi `useTheme()` để áp lựa chọn đã lưu khi mở trực tiếp.
- Chuyển động 150–220ms, tắt theo `prefers-reduced-motion`.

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
| `/`, `/study`, `/review-wrong`, `/exams`, `/exams/:id`, `/vocab`, `/insights` | Khu người dùng, thanh điều hướng dưới 5 mục có icon (Hôm nay, Ôn, Đề, Từ vựng, Kiến thức). `/review-wrong` vào từ segmented "Câu sai" ở màn Ôn hoặc card ở Hôm nay. `/stats` đã bị thay bằng `/insights` |
| `/admin`, `/admin/sources`, `/admin/drafts`, `/admin/questions`, `/admin/concepts`, `/admin/topics`, `/admin/exams`, `/admin/users` | Khu quản trị: sidebar 240px + topbar 56px; dưới 1024px sidebar thành drawer, bảng cuộn ngang |

`RequireAuth` gác toàn bộ trừ `/login`; `RequireAdmin` chỉ ẩn giao diện, server mới chặn `/api/admin/*`.

## Khu app

- Shell `UserLayout`: khung `max-w-[520px]`, header dính trên (ẩn ở `/study`), tab bar dưới cố định. Mỗi tab là một route lazy.
- `AppHeader`: lời chào theo giờ, chip chuỗi ngày (`/api/stats`), `ThemeToggle`, menu tài khoản (link Quản trị, Đăng xuất).
- Hôm nay: `progressOf({due, fresh, done})` + `weekDays(today, reviews)` trong `lib/dashboard.ts`; ring, dải 7 ngày, 3 KPI, tiến độ chủ đề, card câu sai và đề gần nhất.
- Ôn: `StudySession` sở hữu confidence/result/mutations; chọn `ConfidencePicker` trước khi làm bất
  cứ thao tác nào (4 mức; phím `A`/`S`/`D`/`F` = 1–4, vì `1–4` dùng để chấm). `StudyCard` rẽ
  theo `format` trong `components/study/`: `FlipCard` (flashcard/vocab) gọi
  `POST /api/study/questions/{id}/reveal` để lấy mặt sau/nghĩa/IPA/ví dụ rồi chấm 4 mức;
  `ChoiceCard` (mcq/true_false) gửi `POST /api/study/attempts` để server chấm ngay và trả
  giải thích; `OpenAnswerCard` (short_answer/scenario) gửi câu trả lời vào
  `POST /api/study/attempts`, hiện đáp án tham chiếu/ý chính/đánh đổi rồi gọi
  `POST /api/study/attempts/{id}/grade` khi người học tự chấm. Queue không chứa đáp án. `Grade`,
  `Confidence`, `ReviewSource` suy từ `AttemptIn`; `lib/confidence.ts` giữ bảng mức và phím;
  `summarizeSession` trong `lib/studySummary.ts` cho tóm tắt cuối phiên.
- Đề: danh sách có `best_score`/`attempt_count`; runner có drawer danh sách câu và confirm nộp; kết quả có ring điểm, chip đúng/sai/bỏ trống và filter "Sai". `?attempt=<id>` mở lại bài đã nộp.
- Từ vựng: `/api/vocab` + debounce 300ms, chip topic/level, tải thêm theo `offset`, bottom sheet chi tiết (ví dụ, phát âm).
- Kiến thức (`/insights`): `GET /api/insights/knowledge` cho bảng chủ đề (chính xác, độ tự tin, nhận định, 30 ngày) và danh sách Điểm mù; bên dưới giữ phần hoạt động cũ (`/api/stats/series` 7/30 ngày, `fillDays`/`heatmapWeeks`/`accuracyLine` trong `lib/stats.ts`, `BarChart`, `Heatmap`). `lib/insights.ts` làm tròn xuống khi hiển thị để 74,99% không hiện thành 75%.

Endpoint app đọc thêm từ Plan B/C: `GET /api/vocab`, `GET /api/attempts`, `GET /api/attempts/{id}`, `GET /api/stats/series`; `GET /api/exams` trả thêm `best_score`, `attempt_count`, `last_attempt_id`. Study ghi qua `POST /api/study/attempts`, `/grade` và reveal. Admin câu hỏi/khái niệm dùng `/api/admin/questions` và `/api/admin/concepts`. `web/scripts/check-contract.mjs` giữ danh sách này.

## Khu quản trị

- Shell `.admin`: grid `[240px 1fr]`, sidebar nhóm Nội dung/Đề/Hệ thống, topbar sticky có breadcrumb, badge số nháp, avatar và `ThemeToggle`. Mọi modal/drawer dùng `<dialog>` + `showModal()` để có focus trap; Escape đóng. Baseline trình duyệt: Chromium/Safari 16+ (PWA mục tiêu).
- `CommandPalette`: `⌘K`/`Ctrl+K`, lọc bỏ dấu qua `filterCommands` trong `lib/command.ts`, mũi tên/Enter; lệnh "Tạo nguồn mới" phát sự kiện `admin:new-source`.
- `DataTable` dùng chung: cột khai báo, sticky header, sort client, chọn hàng theo id (giữ qua sort), skeleton, empty state. `Toolbar`/`Pagination` đi kèm; API câu hỏi không trả tổng nên phân trang chỉ có Trang trước/sau, không bịa tổng.
- Câu hỏi/Drafts: lọc server theo status/topic/concept/format/mastery/level, tìm client trong trang, bulk publish/archive tuần tự kèm toast tổng kết. Hàng mở `QuestionDrawer` (query `GET /api/admin/questions/{id}`).
- `QuestionFields`/`QuestionEditor`: form riêng cho 6 format (flashcard, vocab, mcq, true_false, short_answer, scenario): đổi thứ tự/xoá lựa chọn; `removeOption` giữ đáp án hợp lệ; ý chính/đánh đổi thêm/xoá; chọn khái niệm có sẵn hoặc tạo mới (`title`/`summary`), `mastery_level` 1–4. Validate client trong `lib/questionForm.ts`, server vẫn quyết định. Tab JSON nâng cao giữ state khi quay lại. Trước khi lưu gọi `check-duplicate` theo format; cảnh báo thì confirm, chặn thì không gửi. `initialMastery`, `candidateMode`, `createTopicId` dùng lại cho drawer tạo mới và modal duyệt candidate.
- Khái niệm (`/admin/concepts`): bảng có số câu theo khái niệm, lọc chủ đề/tìm tên, tạo/sửa/xoá (409 nếu còn câu), cảnh báo trùng tên khi tạo/sửa, gộp nhiều khái niệm cùng chủ đề vào một đích (chuyển câu sang đích rồi xoá nguồn, một transaction).
- Nguồn & sinh: `SourceDrawer` (text/URL/PDF) + `JobForm` + bảng job poll 2s. Job `succeeded` chưa duyệt tự mở `ReviewModal` một lần (ref giữ id đã mở). Modal hai cột: chọn candidate, `CandidateEditor` tái dùng `QuestionEditor` (candidateMode) nhưng PATCH candidate; bỏ câu gọi DELETE; commit gửi `include`/`force`, 422 tương tự thì bật force và yêu cầu bấm Lưu lần nữa; commit xoá cache câu hỏi/khái niệm.
- Chủ đề: bảng có `counts` câu hỏi theo trạng thái (API), sửa tên inline, xoá qua `useConfirm` (409 nếu còn khái niệm). Tài khoản: tạo trong drawer; sửa vai trò/3 giới hạn `daily_minutes`/`daily_new_concepts`/`busy_minutes`/mật khẩu/khoá trong drawer, khoá và xoá đều confirm. Không tự hạ quyền chính mình (API trả 409). Tổng quan (`/admin`) có số câu và số khái niệm đã xuất bản.
- `useToast`/`useConfirm` bọc trong `main.tsx`; mọi thao tác phá huỷ đi qua confirm, thao tác thành công có toast. Form lỗi giữ nguyên dữ liệu và không đóng drawer.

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
- Queue học không gửi `answer`/`explanation`/`reference_answer`/`key_points`/`tradeoffs`; `mcq`/`true_false` được server chấm (`POST /api/study/attempts`), `flashcard`/`vocab` lấy mặt sau qua `/reveal` (chỉ câu published), `short_answer`/`scenario` chờ người học xác nhận qua `/grade`. AI chấm tự luận và gợi ý grade ở bước 5.
- Admin sửa câu hỏi bằng form theo `format` (6 định dạng) hoặc tab JSON; câu mở sửa đáp án tham chiếu được, đáp án câu trắc nghiệm trong đề đã publish vẫn bị khoá.
- Nộp bài đã được server chấm nhưng phản hồi bị mất: lần nộp sau trả 409, runner tự tải kết quả đã lưu qua `GET /api/attempts/{id}` và hiện màn kết quả. Mở lại đề vẫn tạo attempt mới (server cho phép làm lại); bài cũ xem từ tab Lịch sử của `/exams` qua `?attempt=`.
- Banner cài app chỉ hiện khi Chromium phát `beforeinstallprompt`; Safari iOS không có sự kiện này nên không thấy banner.
- Hàng đợi duyệt phân trang theo `offset`/`limit` (mặc định 50), không hiển thị tổng vì API chưa trả.
- Nút nghe phụ thuộc giọng có sẵn trên máy; máy không có giọng tiếng Anh thì nút không hiện. Chưa kiểm trên iOS Safari thật.
- Tương phản màu được test tự động trên các cặp token (`web/src/lib/contrast.test.ts`, ngưỡng 4.5:1) bằng công thức WCAG 2.x. Đây không phải khẳng định đạt WCAG: chưa thử với trình đọc màn hình thật, chưa kiểm trạng thái focus trên từng màn. Các cặp token mới và phạm vi `.admin` đã nằm trong test.
