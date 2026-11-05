# SPA React, PWA và container `web`: kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dựng một SPA React + TypeScript cho cả hai khu vực: người dùng (hôm nay, học thẻ, ôn câu sai, làm đề, từ vựng, thống kê) và admin (tài khoản, chủ đề, item, duyệt nháp, nguồn và job sinh nội dung, dựng đề). SPA cài được như PWA và chạy trong container `web` đứng sau nginx của host.

**Architecture:** Một SPA Vite, mỗi khu vực là một chunk lazy-load. Server state nằm hết trong TanStack Query, không thêm store toàn cục. Kiểu TypeScript của mọi request/response được sinh từ `docs/architecture/openapi.json` bằng `openapi-typescript`, nên đổi route ở backend là `tsc` báo lỗi ngay. Mọi lời gọi API đi qua một wrapper `fetch` nhỏ: gửi cookie, ném lỗi có kiểu, `cache: "no-store"`. Service worker chỉ precache app shell, `/api` luôn `NetworkOnly`. Logic thuần nằm trong `src/lib/` và có Vitest; giao diện được kiểm bằng Playwright trên viewport mobile.

**Tech Stack:** Node 24, Vite 8.3.5, React 19.3.1, TypeScript 5.9.3, React Router 7.18.5, TanStack Query 5.105.3, Tailwind CSS 4.3.4, vite-plugin-pwa 2.0.0 (workbox 7.4.1), openapi-typescript 7.13.0, Vitest 5.1.0, Playwright 1.64.1, nginx 1.29.8.

**Spec:** `docs/specs/2026-11-02-quizzes-and-flashcards-design.md` (mục 4 phần `web`, mục 10 route guard, mục 11 toàn bộ, mục 13 kiểm thử frontend).

**Trạng thái:** Chưa thực thi. Là plan 4 trong bảng ở `docs/plans/2026-11-02-foundation-backend.md`, viết sau plan 2 và plan 3. **Điều kiện tiên quyết:** plan 2 (`docs/plans/2026-11-03-topics-items-srs-exams.md`) và plan 3 (`docs/plans/2026-11-03-ai-content-pipeline.md`) đã merge và `docs/architecture/openapi.json` đã xuất lại. Task 1 bước 1 kiểm tra điều này bằng script, không bằng trí nhớ.

**Cách plan này được viết:** mọi file code trong plan được dựng và chạy thử trong một bản sao sạch của repo (Vitest, `tsc`, `vite build`, build image, nginx thật trong container, Playwright với Chromium). Các khối "Kỳ vọng" là output quan sát được ở lần chạy đó. Khi review, hai test Vitest được thêm vào `examBuilder.test.ts` (giới hạn 50 dòng, dòng trống không bị coi là trùng), nên các khối "Kỳ vọng" ghi 43 test; lần chạy gốc quan sát 41. Hai hạn chế được nêu rõ ở cuối plan: backend của plan 2 và 3 chưa có trong repo lúc viết, nên các spec Playwright chạy trên một API giả, chưa chạy trên backend thật.

## Phạm vi

Plan này chỉ chạm `web/`, `deploy/`, `docs/`, `.gitignore` và `.pre-commit-config.yaml`. Không sửa `backend/`.

Trong phạm vi:

- Khung `web/`: Vite, React, TypeScript strict, Tailwind với token theme, sáng/tối theo `prefers-color-scheme`.
- React Router với chunk lazy riêng cho từng màn hình và từng layout (khu người dùng không tải mã admin).
- Đăng nhập, cổng `GET /api/auth/me`, chuyển về `/login`, guard admin (chỉ ẩn UI), đăng xuất.
- Màn người dùng: `/`, `/study`, `/review-wrong`, `/exams`, `/exams/:id`, `/vocab`, `/stats`.
- Màn admin: `/admin`, `/admin/topics`, `/admin/sources`, `/admin/drafts`, `/admin/items`, `/admin/exams`, `/admin/users`.
- PWA: precache app shell, `/api` NetworkOnly, màn hình offline, thông báo "có bản mới, tải lại".
- Đọc to bằng `speechSynthesis`, ẩn nút khi máy không có giọng tiếng Anh.
- Container `web` (node build rồi nginx), service `web` trong compose, nginx snippet cho host, smoke Playwright chạy trên stack.
- Tài liệu: `docs/architecture/frontend.md`, mục lục `docs/README.md`, mục Web trong `docs/architecture/deploy.md`, hook kiểm tra kiểu sinh từ OpenAPI.

Ngoài phạm vi (đúng với spec mục 2): học offline và đồng bộ, đăng ký công khai, người dùng tự tạo nội dung, chấm phát âm. Hai điều chọn thu hẹp có chủ ý, cần biết trước khi dùng:

- Màn `/vocab` chỉ liệt kê thẻ `vocab` đang nằm trong hàng đợi hôm nay, vì API không có endpoint danh sách từ vựng.
- Màn sửa item của admin sửa `level` và `content` dưới dạng JSON; server validate theo `kind` và trả lỗi chi tiết. Chưa có form riêng cho từng `kind`.

Nhận từ các plan trước (không đổi tên, không đoán trường): hợp đồng ở mục "Hợp đồng API đã dùng" bên dưới, lấy từ plan 2 (mục "Hợp đồng API") và plan 3 (nguồn, job). `FORWARDED_ALLOW_IPS` do plan 3 đã đặt khác `*`; plan này không đổi lại (xem Task 12).

## Global Constraints

- Node `^24.0.0`. Mọi gói trong `web/package.json` được pin chính xác, không `^`, không `~`. Bảng phiên bản và lệnh tra nằm ở Task 1.
- Mọi lời gọi API đi qua `web/src/api/client.ts`: `credentials: "same-origin"`, `cache: "no-store"`, lỗi ném `ApiError` có `kind`. Component không gọi `fetch` trực tiếp.
- Kiểu request/response lấy từ `paths` trong `src/api/schema.d.ts` (sinh bằng `openapi-typescript`, được commit). Không viết tay hình dạng response. Ngoại lệ duy nhất: `content` của item là JSONB, được đọc qua các hàm nhỏ có kiểm tra kiểu.
- Dữ liệu server chỉ nằm trong TanStack Query. Hai cờ giao diện (API không với tới được, có bản mới của app) dùng `useSyncExternalStore`, không phải store dữ liệu.
- Service worker: precache chỉ file build (js, css, html, ảnh, manifest). `/api/*` luôn `NetworkOnly` và bị loại khỏi `navigateFallback`. `scripts/check-pwa.mjs` chạy sau mỗi `npm run build` và làm build thất bại nếu điều này sai.
- Cùng origin với API nên không có CORS. Request ghi phải mang `Origin` đúng `QUIZZ_APP_ORIGIN` (trình duyệt tự gửi). Khi dev, mở Vite đúng origin mà API cấu hình.
- Guard admin ở client chỉ ẩn giao diện. Quyền thật do server kiểm tra; UI không được giả định nó đã chặn được ai.
- Màu chỉ đi qua token Tailwind (`bg-surface`, `text-fg`, ...). Không có mã hex trong `.tsx`. Cặp màu chữ/nền được test bằng công thức tương phản WCAG 2.x; đây không phải khẳng định đạt WCAG.
- Trợ năng: focus nhìn thấy (`:focus-visible`), `aria` cho thẻ lật và đáp án, nhãn cho mọi ô nhập, `prefers-reduced-motion` tắt chuyển động. Cần thử tay với trình đọc màn hình trước khi nói đạt chuẩn (xem Task 14).
- Mobile first: bố cục người dùng thiết kế cho 390x844; khu admin ưu tiên màn hình rộng nhưng vẫn dùng được trên điện thoại.
- Văn bản giao diện bằng tiếng Việt; định danh trong code bằng tiếng Anh.
- Không viết test cho wiring hay mock phản hồi lại chính nó. Vitest chỉ cho logic thuần; giao diện dùng Playwright trên stack.
- Thay đổi hành vi, cấu hình hay deploy thì cập nhật `docs/` trong cùng commit.

## Review Focus

Năm chỗ dễ hỏng mà spec ngầm đòi hỏi, dễ gây lỗi nhất trước. Mỗi dòng đã gắn với test hoặc bước kiểm tra cụ thể:

1. `/api` không bao giờ nằm trong cache của service worker. Nếu có, người dùng đã đăng xuất vẫn thấy thống kê cũ, hoặc `GET /api/auth/me` cũ giữ phiên ảo. Chặn bằng `scripts/check-pwa.mjs` (Task 7, chạy trong mọi `npm run build`) và spec `offline.spec.ts` (Task 13: khi offline, `fetch('/api/stats')` phải lỗi mạng chứ không trả dữ liệu cũ).
2. Bản mới không bị kẹt sau cache. `index.html`, `sw.js`, `manifest.webmanifest` là `no-cache`; file băm tên trong `/assets/` là `immutable`; mỗi response đúng một header `Cache-Control` (hai header cùng tên là lỗi dễ gặp khi cả container lẫn nginx host cùng `add_header`). Kiểm bằng `curl` thật qua nginx ở Task 12.
3. Làm đề không nuốt đáp án. Mỗi lần chọn là một `PUT` ngay; lưu lỗi phải hiện và chặn nộp bài; mở lại đề phải đứng ở câu chưa trả lời đầu tiên; client không tự chấm. Test thuần ở Task 3 (`exam.test.ts`: `answeredCount`, `firstUnanswered`) và `exam.spec.ts` ở Task 13 (chọn, tải lại trang, tiếp tục, nộp).
4. Guard admin chỉ ẩn UI, server mới là thẩm quyền; đăng xuất phải kết thúc phiên ở server. `admin-guard.spec.ts` khẳng định người dùng thường không thấy mục Quản trị và `GET /api/admin/users` vẫn trả 403; `auth.spec.ts` khẳng định sau đăng xuất `GET /api/auth/me` trả 401 (Task 13).
5. Dựng đề thiếu câu không được "bù". Builder hiện số câu thiếu theo từng dòng, khóa nút tạo, không tự lấy câu ở level hay chủ đề khác. Test thuần `examBuilder.test.ts` ở Task 3 (`shortagesFromPreview`, trùng cặp chủ đề-level, giới hạn số lượng) và `admin-exam.spec.ts` ở Task 13.

## Hợp đồng API đã dùng

Chỉ những route dưới đây được gọi. `web/scripts/check-contract.mjs` (Task 1) pin đúng 40 thao tác method+path này và báo thiếu cái nào trong `docs/architecture/openapi.json`.

| Màn hình | Gọi |
|---|---|
| Đăng nhập, guard, đăng xuất | `POST /api/auth/login {username, password}`, `GET /api/auth/me`, `POST /api/auth/logout` |
| `/` hôm nay | `GET /api/stats`, `GET /api/study/queue?limit` (đếm theo chủ đề) |
| `/study` | `GET /api/topics`, `GET /api/study/queue?limit&topic_id&level`, `POST /api/review/answer {item_id, grade, source: "study"}` |
| `/review-wrong` | `GET /api/review/wrong?limit`, `POST /api/review/answer {..., source: "wrong_queue"}` |
| `/exams`, `/exams/:id` | `GET /api/exams`, `GET /api/exams/{id}`, `POST /api/exams/{id}/attempts` (201 mới, 200 tiếp tục), `PUT /api/attempts/{id}/answers/{item_id} {answer}` (204), `POST /api/attempts/{id}/submit` |
| `/vocab` | `GET /api/study/queue?limit`, lọc `kind == "vocab"` ở client |
| `/stats` | `GET /api/stats` |
| `/admin/users` | `GET/POST /api/admin/users`, `PATCH /api/admin/users/{id} {is_active?, password?, daily_new_limit?}` |
| `/admin/topics` | `GET/POST /api/admin/topics`, `PATCH/DELETE /api/admin/topics/{id}` |
| `/admin/items`, `/admin/drafts` | `GET /api/admin/items?status&topic_id&kind&level&limit&offset`, `PATCH /api/admin/items/{id}`, `POST /api/admin/items/{id}/publish`, `POST /api/admin/items/{id}/archive` |
| `/admin/sources` | `POST /api/admin/sources/text {text}`, `POST /api/admin/sources/url {url}`, `POST /api/admin/sources/pdf` (multipart, trường `file`), `GET /api/admin/sources?limit`, `POST /api/admin/jobs {source_id, topic_id, params: {kind, levels: [{level, count}]}}`, `GET /api/admin/jobs?status&limit`, `GET /api/admin/jobs/{id}` |
| `/admin/exams` | `GET /api/admin/exams`, `POST /api/admin/exams/preview {build_config, prefer_weak}`, `POST /api/admin/exams {title, build_config, prefer_weak}`, `GET/PATCH/DELETE /api/admin/exams/{id}`, `POST /api/admin/exams/{id}/publish`, `.../archive` |

Hình dạng dữ liệu (từ plan 2 và 3, không đổi tên): `QueueCard {item_id, topic_id, topic_name, kind, level, content, is_new, due_at}` (`due_at` là `null` cho thẻ mới); `AttemptOut {id, exam_id, submitted_at, score, items: [AttemptItem]}` với `correct`/`answer`/`explanation` là `null` tới lúc nộp; `PreviewOut {items: [ItemOut], lines: [{topic_id, level, requested, available, selected_ids}], total}`; `409` khi tạo đề thiếu câu mang `detail: {message, shortages: [{topic_id, level, requested, available, missing}]}`; `SourceOut {id, kind, chars, url, preview}`; `JobOut {id, source_id, topic_id, params, status, attempts, result, error, heartbeat_at, created_at}` với `result = {created, skipped}` khi đã có tiến độ (null trước chunk đầu tiên). Lỗi nguồn không dùng được là `422 {detail: string}`, quá lớn là `413`.

## Cấu trúc file

| File | Trách nhiệm |
|---|---|
| `web/package.json` | Script `dev`/`build`/`test`/`typecheck`/`e2e`, mọi gói pin chính xác |
| `web/vite.config.ts` | React, Tailwind, PWA plugin, proxy `/api` khi dev |
| `web/tsconfig.json` | TypeScript strict cho `src` |
| `web/index.html` | Điểm vào, viewport mobile, `theme-color` |
| `web/src/main.tsx` | QueryClient, Router, đăng ký service worker |
| `web/src/routes.tsx` | Route lazy theo khu vực, cổng đăng nhập và guard admin |
| `web/src/api/schema.d.ts` | Kiểu TypeScript sinh từ `docs/architecture/openapi.json` |
| `web/src/api/client.ts` | `fetch` wrapper: cookie, lỗi có kiểu, không cache `/api` |
| `web/src/api/endpoints.ts` | Toàn bộ lời gọi API và query key |
| `web/src/auth/useMe.ts`, `guards.tsx` | `GET /api/auth/me`, chuyển hướng, guard chỉ ẩn UI |
| `web/src/components/StudyCard.tsx`, `GradeButtons.tsx` | Thẻ lật, đáp án, bốn nút chấm và phím 1-4 |
| `web/src/components/StudySession.tsx` | Hàng đợi, tiến độ, gửi `POST /api/review/answer` |
| `web/src/components/ExamRunner.tsx` | Làm đề, lưu từng đáp án ngay, nộp và xem kết quả |
| `web/src/components/ExamBuilder.tsx` | Tổng trực tiếp, thiếu câu, thay từng câu, publish |
| `web/src/pages/` | Màn người dùng và admin theo bảng route của spec |
| `web/src/lib/` | Logic thuần có Vitest: `grades`, `queue`, `exam`, `examBuilder`, `jobs`, `online`, `speech`, `contrast` |
| `web/scripts/check-contract.mjs`, `check-pwa.mjs` | Kiểm 40 thao tác có trong OpenAPI; cấm `/api` vào cache |
| `web/e2e/` | Playwright viewport mobile 390x844, chạy trên stack thật |
| `web/Dockerfile`, `web/nginx.conf` | Build tĩnh đa tầng và phục vụ trong container |
| `deploy/docker-compose.yml`, `deploy/nginx/quizz-api.conf` | Service `web`, cache header, proxy `/` và `/api/` trên host |

---

### Task 1: Khung `web/`, phiên bản pin, kiểu sinh từ OpenAPI

**Files:**
- Create: `web/scripts/check-contract.mjs`, `web/package.json`, `web/package-lock.json` (do `npm install` sinh ra), `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/src/index.css`, `web/scripts/make-icons.mjs`, `web/public/icons/icon-192.png`, `web/public/icons/icon-512.png` (do script sinh ra), `web/src/api/schema.d.ts` (do `openapi-typescript` sinh ra)
- Modify: `.gitignore`

**Interfaces:**
- Consumes: `docs/architecture/openapi.json` đã chứa route của plan 2 và 3.
- Produces: `npm run gen:api` ghi `web/src/api/schema.d.ts` (xuất `paths`, `components`); `npm run check:contract` thoát 0 khi đủ 40 thao tác; `npm run check:api` thoát 0 khi `schema.d.ts` đã commit khớp OpenAPI; token Tailwind `bg`, `surface`, `fg`, `muted`, `line`, `accent`, `on-accent`, `accent-soft`, `danger`, `on-danger`, `ok`, `warn`.

Task này là khung cấu hình nên không có test đỏ-xanh. Phép kiểm là script `check-contract`, sinh kiểu, `tsc` và `check:api` thoát 0.

- [ ] **Bước 1: Tạo nhánh và kiểm tra backend đã có đủ route**

```bash
git switch -c feat/web-spa
```

Tạo `web/scripts/check-contract.mjs`. Script đọc OpenAPI và liệt kê chính xác các thao tác mà SPA gọi, để thiếu route của plan 2 hoặc 3 hiện ra thành một danh sách rõ ràng thay vì hàng chục lỗi TypeScript:

```js
// Fails fast when docs/architecture/openapi.json lacks an operation the SPA calls.
// Run it before `npm run gen:api`: a missing backend plan shows up here as a clear
// list instead of as dozens of TypeScript errors.
import { readFileSync } from "node:fs";

const REQUIRED = {
  "/api/auth/login": ["post"],
  "/api/auth/logout": ["post"],
  "/api/auth/me": ["get"],
  "/api/admin/users": ["get", "post"],
  "/api/admin/users/{user_id}": ["patch"],
  "/api/admin/topics": ["get", "post"],
  "/api/admin/topics/{topic_id}": ["patch", "delete"],
  "/api/admin/items": ["get", "post"],
  "/api/admin/items/{item_id}": ["patch"],
  "/api/admin/items/{item_id}/publish": ["post"],
  "/api/admin/items/{item_id}/archive": ["post"],
  "/api/admin/exams": ["get", "post"],
  "/api/admin/exams/preview": ["post"],
  "/api/admin/exams/{exam_id}": ["get", "patch", "delete"],
  "/api/admin/exams/{exam_id}/publish": ["post"],
  "/api/admin/exams/{exam_id}/archive": ["post"],
  "/api/admin/sources": ["get"],
  "/api/admin/sources/text": ["post"],
  "/api/admin/sources/url": ["post"],
  "/api/admin/sources/pdf": ["post"],
  "/api/admin/jobs": ["get", "post"],
  "/api/admin/jobs/{job_id}": ["get"],
  "/api/topics": ["get"],
  "/api/study/queue": ["get"],
  "/api/review/answer": ["post"],
  "/api/review/wrong": ["get"],
  "/api/stats": ["get"],
  "/api/exams": ["get"],
  "/api/exams/{exam_id}": ["get"],
  "/api/exams/{exam_id}/attempts": ["post"],
  "/api/attempts/{attempt_id}/answers/{item_id}": ["put"],
  "/api/attempts/{attempt_id}/submit": ["post"],
};

const file = new URL("../../docs/architecture/openapi.json", import.meta.url);
const paths = JSON.parse(readFileSync(file, "utf8")).paths ?? {};

const missing = [];
let total = 0;
for (const [path, methods] of Object.entries(REQUIRED)) {
  for (const method of methods) {
    total += 1;
    if (!paths[path]?.[method]) missing.push(`${method.toUpperCase()} ${path}`);
  }
}

if (missing.length > 0) {
  console.error(`check-contract: ${missing.length} of ${total} operations are missing:`);
  for (const entry of missing) console.error(`  ${entry}`);
  console.error("Merge the backend plans (2 and 3), run the export script, then retry.");
  process.exit(1);
}
console.log(`check-contract: ok (${total} operations present)`);
```

Chạy trên repo khi chỉ có plan 1 (tạm đặt lại `openapi.json` của plan 1, rồi trả về bản đã merge):

```bash
node web/scripts/check-contract.mjs
```

Kỳ vọng (đỏ, thoát 1; dòng đầu và vài dòng đầu danh sách):

```
check-contract: 34 of 40 operations are missing:
  GET /api/admin/topics
  POST /api/admin/topics
  PATCH /api/admin/topics/{topic_id}
  DELETE /api/admin/topics/{topic_id}
  ...
Merge the backend plans (2 and 3), run the export script, then retry.
```

Nếu thấy danh sách này, dừng lại: plan 2 và plan 3 chưa merge hoặc chưa chạy `uv run python -m scripts.export_openapi`. Sau khi hai plan đó xong, chạy lại, kỳ vọng `check-contract: ok (40 operations present)`.

> Khi viết plan, bước xanh được chạy với một `openapi.json` dựng tay chứa đúng hình dạng hợp đồng ở trên (backend của plan 2, 3 chưa có trong repo). Kết quả: `check-contract: ok (40 operations present)`.

- [ ] **Bước 2: Tạo `web/package.json` và cài phụ thuộc**

Phiên bản được tra ngày 2026-11-03 bằng `npm view <gói> version` (bản mới nhất) và `npm view <gói>@<phiên bản> version` (xác nhận bản pin có thật). Bảng dưới là kết quả:

| Gói | Pin | Mới nhất lúc tra | Nhóm |
|---|---|---|---|
| `@tanstack/react-query` | `5.105.3` | `5.105.3` | dependencies |
| `react` | `19.3.1` | `19.3.1` | dependencies |
| `react-dom` | `19.3.1` | `19.3.1` | dependencies |
| `react-router-dom` | `7.18.5` | `7.18.5` | dependencies |
| `@playwright/test` | `1.64.1` | `1.64.1` | devDependencies |
| `@tailwindcss/vite` | `4.3.4` | `4.3.4` | devDependencies |
| `@types/node` | `24.19.2` | `26.6.6` | devDependencies |
| `@types/react` | `19.3.0` | `19.3.0` | devDependencies |
| `@types/react-dom` | `19.3.0` | `19.3.0` | devDependencies |
| `@vitejs/plugin-react` | `6.2.1` | `6.2.1` | devDependencies |
| `openapi-typescript` | `7.13.0` | `7.13.0` | devDependencies |
| `tailwindcss` | `4.3.4` | `4.3.4` | devDependencies |
| `typescript` | `5.9.3` | `7.0.2` | devDependencies |
| `vite` | `8.3.5` | `8.3.5` | devDependencies |
| `vite-plugin-pwa` | `2.0.0` | `2.0.0` | devDependencies |
| `vitest` | `5.1.0` | `5.1.0` | devDependencies |
| `workbox-build` | `7.4.1` | `7.4.1` | devDependencies |
| `workbox-window` | `7.4.1` | `7.4.1` | devDependencies |

Lý do chọn bản không phải mới nhất:

- `typescript` pin `5.9.3` dù có `7.0.2`: `openapi-typescript@7.13.0` khai báo peer `typescript ^5.x`.
- `@types/node` pin dòng `24.x` cho khớp Node 24 (bản mới nhất là dòng 26).
- `workbox-build` pin `7.4.1` rõ ràng: `vite-plugin-pwa@2.0.0` khai báo nó là peer bắt buộc (`^7.4.1`), cùng với `workbox-window`.
- `@vitejs/plugin-react@6.2.1` yêu cầu `vite ^8`; `vitest@5.1.0` và `@tailwindcss/vite@4.3.4` chấp nhận Vite 8.

Tạo `web/package.json`. Script `build` chưa gọi `check-pwa` vì service worker thêm ở Task 7:

```json
{
  "name": "quizz-web",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "engines": {
    "node": "^24.0.0"
  },
  "scripts": {
    "dev": "vite",
    "gen:api": "openapi-typescript ../docs/architecture/openapi.json -o src/api/schema.d.ts",
    "check:contract": "node scripts/check-contract.mjs",
    "check:api": "npm run --silent gen:api && git ls-files --error-unmatch src/api/schema.d.ts > /dev/null && git diff --exit-code -- src/api/schema.d.ts",
    "icons": "node scripts/make-icons.mjs",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "e2e": "playwright test"
  },
  "dependencies": {
    "@tanstack/react-query": "5.105.3",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "react-router-dom": "7.18.5"
  },
  "devDependencies": {
    "@playwright/test": "1.64.1",
    "@tailwindcss/vite": "4.3.4",
    "@types/node": "24.19.2",
    "@types/react": "19.3.0",
    "@types/react-dom": "19.3.0",
    "@vitejs/plugin-react": "6.2.1",
    "openapi-typescript": "7.13.0",
    "tailwindcss": "4.3.4",
    "typescript": "5.9.3",
    "vite": "8.3.5",
    "vite-plugin-pwa": "2.0.0",
    "vitest": "5.1.0",
    "workbox-build": "7.4.1",
    "workbox-window": "7.4.1"
  }
}
```

```bash
cd web
npm install
```

Kỳ vọng: dòng `added N packages` (N khoảng 460), không có `ERESOLVE`. npm có thể in cảnh báo `deprecated glob@11.1.0` từ `workbox-build`; đó là phụ thuộc gián tiếp của công cụ build, không đi vào bundle.

Đã quan sát ở lần chạy thử: added 463 packages in 14s.

`npm audit --omit=dev` (chỉ phụ thuộc chạy thật) đã in: `found 0 vulnerabilities`. `npm audit` đầy đủ báo 12 cảnh báo mức thấp/vừa, đều nằm trong công cụ build (`workbox-build`, `openapi-typescript`), không vào bundle trình duyệt; chúng được ghi lại, chưa xử lý.

- [ ] **Bước 3: Cấu hình TypeScript, Vite, HTML, token theme và `.gitignore`**

Tạo `web/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["vite/client", "vite-plugin-pwa/client", "node"]
  },
  "include": ["src", "e2e", "vite.config.ts", "playwright.config.ts"]
}
```

Tạo `web/vite.config.ts` (bản chưa có PWA; Task 7 thêm `VitePWA`). Proxy dev chuyển `/api` sang `api` ở cổng 8000, và `Origin` của trình duyệt được giữ nguyên (đã kiểm bằng một server echo):

```ts
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // The API only accepts writes whose Origin equals QUIZZ_APP_ORIGIN, so open the
    // dev server on that exact origin: npm run dev -- --host 127.0.0.1 --port 8088 --strictPort
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
```

Tạo `web/index.html`:

```html
<!doctype html>
<html lang="vi">
  <head>
    <meta charset="UTF-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1, viewport-fit=cover"
    />
    <meta name="theme-color" content="#f6f3ec" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#14130f" media="(prefers-color-scheme: dark)" />
    <link rel="icon" href="/icons/icon-192.png" />
    <link rel="apple-touch-icon" href="/icons/icon-192.png" />
    <title>Quizzes and Flashcards</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

Tạo `web/src/index.css`. Đây là nơi duy nhất khai báo màu; component chỉ dùng tên token:

```css
@import "tailwindcss";

/* Design tokens. Light is the default; dark follows prefers-color-scheme.
   Contrast ratios of the main text/background pairs are listed in
   docs/architecture/frontend.md (computed, not a WCAG conformance claim). */
:root {
  color-scheme: light dark;
  --bg: #f6f3ec;
  --surface: #ffffff;
  --fg: #1c1a16;
  --muted: #5a554a;
  --line: #d9d3c4;
  --accent: #1d5c47;
  --on-accent: #ffffff;
  --accent-soft: #dfeee7;
  --danger: #a8231b;
  --on-danger: #ffffff;
  --ok: #17663a;
  --warn: #7a4d00;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #14130f;
    --surface: #1f1d18;
    --fg: #f1ede2;
    --muted: #b4ae9f;
    --line: #38352c;
    --accent: #7fd1b0;
    --on-accent: #0c2a20;
    --accent-soft: #1f3a31;
    --danger: #ff8f86;
    --on-danger: #2b0805;
    --ok: #79d49a;
    --warn: #f0b45a;
  }
}

@theme inline {
  --color-bg: var(--bg);
  --color-surface: var(--surface);
  --color-fg: var(--fg);
  --color-muted: var(--muted);
  --color-line: var(--line);
  --color-accent: var(--accent);
  --color-on-accent: var(--on-accent);
  --color-accent-soft: var(--accent-soft);
  --color-danger: var(--danger);
  --color-on-danger: var(--on-danger);
  --color-ok: var(--ok);
  --color-warn: var(--warn);
  --font-display: ui-serif, Georgia, "Times New Roman", serif;
  --font-sans: ui-sans-serif, system-ui, "Segoe UI", Roboto, sans-serif;
  --radius-card: 1.25rem;
}

html,
body,
#root {
  min-height: 100%;
}

body {
  background: var(--bg);
  color: var(--fg);
  font-family: var(--font-sans);
  -webkit-tap-highlight-color: transparent;
}

:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 2px;
}

@keyframes flip-in {
  from {
    opacity: 0;
    transform: rotateY(80deg);
  }
  to {
    opacity: 1;
    transform: rotateY(0);
  }
}

.flip-in {
  animation: flip-in 220ms ease-out;
}

@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}
```

Sửa `.gitignore` (phần "web" đã có `node_modules/` và `web/dist/`):

```diff
--- a/.gitignore
+++ b/.gitignore
@@ -13,2 +13,4 @@
 node_modules/
 web/dist/
+web/test-results/
+web/playwright-report/
```

- [ ] **Bước 4: Sinh icon và kiểu từ OpenAPI**

Icon PWA do script này sinh, không cần thư viện ảnh. Hình vẽ nằm trong 60% ở giữa nên cùng một file dùng được làm icon `maskable`:

```js
// Writes public/icons/icon-192.png and icon-512.png without any dependency.
// Design: accent-green square, a light "card" with a green fold line, drawn
// inside the central 60% so the same file is safe as a maskable icon.
import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const ACCENT = [0x1d, 0x5c, 0x47];
const PAPER = [0xf6, 0xf3, 0xec];

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function png(size) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  const left = Math.round(size * 0.27);
  const right = Math.round(size * 0.73);
  const top = Math.round(size * 0.3);
  const bottom = Math.round(size * 0.7);
  const radius = Math.round(size * 0.06);
  const fold = Math.round(size * 0.5);
  const thick = Math.max(2, Math.round(size * 0.02));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const inCard = x >= left && x < right && y >= top && y < bottom;
      const dx = Math.max(left + radius - x, x - (right - radius - 1), 0);
      const dy = Math.max(top + radius - y, y - (bottom - radius - 1), 0);
      const rounded = dx * dx + dy * dy <= radius * radius;
      const onFold = Math.abs(y - fold) < thick;
      const color = inCard && rounded ? (onFold ? ACCENT : PAPER) : ACCENT;
      const at = y * (size * 3 + 1) + 1 + x * 3;
      raw[at] = color[0];
      raw[at + 1] = color[1];
      raw[at + 2] = color[2];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolor
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL("../public/icons/", import.meta.url), { recursive: true });
for (const size of [192, 512]) {
  writeFileSync(new URL(`../public/icons/icon-${size}.png`, import.meta.url), png(size));
}
console.log("wrote public/icons/icon-192.png and icon-512.png");
```

```bash
npm run icons
npm run gen:api
npm run typecheck
```

Kỳ vọng:

```
wrote public/icons/icon-192.png and icon-512.png
> openapi-typescript ../docs/architecture/openapi.json -o src/api/schema.d.ts
✨ openapi-typescript 7.13.0
🚀 ../docs/architecture/openapi.json → src/api/schema.d.ts
> quizz-web@0.1.0 typecheck
> tsc --noEmit
```

(Dòng `🚀 ... [NNms]` của `openapi-typescript` có thời gian chạy nên mỗi lần một khác.)

- [ ] **Bước 5: Commit `schema.d.ts` rồi chạy `check:api`**

`check:api` so file sinh lại với bản **đã commit**, nên phải commit trước:

```bash
git add web/scripts/check-contract.mjs \
  web/package.json \
  web/tsconfig.json \
  web/vite.config.ts \
  web/index.html \
  web/src/index.css \
  .gitignore \
  web/scripts/make-icons.mjs \
  web/package-lock.json \
  web/src/api/schema.d.ts \
  web/public/icons/icon-192.png \
  web/public/icons/icon-512.png
git commit -m "feat(web): scaffold Vite SPA with pinned deps, theme tokens and generated API types"
```

```bash
cd web && npm run check:api && echo "exit=$?"
```

Kỳ vọng: `exit=0`. Nếu sửa `docs/architecture/openapi.json` mà chưa chạy `npm run gen:api`, lệnh in diff và thoát khác 0. Điều này đã được thử: thêm một path vào OpenAPI làm `check:api` thoát 1; để `schema.d.ts` chưa được git theo dõi cũng thoát khác 0.

Đã quan sát: `exit=0`.

---

### Task 2: Tầng API: lỗi có kiểu, `fetch` wrapper, kiểu suy ra từ OpenAPI

**Files:**
- Create: `web/src/api/errors.ts`, `web/src/api/client.ts`, `web/src/api/status.ts`, `web/src/api/types.ts`, `web/src/api/endpoints.ts`
- Test: `web/src/api/errors.test.ts`, `web/src/api/client.test.ts`

**Interfaces:**
- Consumes: `paths` trong `web/src/api/schema.d.ts` (Task 1).
- Produces:
  - `ApiError(status, kind, detail, message)` với `kind` thuộc `network | unauthorized | forbidden | not_found | conflict | too_large | invalid | rate_limited | server | unknown`; `toApiError(status, body)`, `networkError()`, `kindForStatus(status)`, `detailMessage(detail) -> string | null`, `messageFor(error) -> string` (tiếng Việt), `shortagesOf(error) -> Shortage[]`, `isNetworkError(error)`, `isRetryable(error)`.
  - `buildUrl(path, query?) -> string`; `request<T>(method, path, {query?, json?, form?, signal?}) -> Promise<T>`; `api.get/post/postForm/put/patch/delete`.
  - `setApiFailed(boolean)`, `useApiFailed() -> boolean`.
  - Kiểu: `Res<P, M, S>`, `Body<P, M>`, `Query<P, M>` và các alias `Me`, `QueueCard`, `Stats`, `Grade`, `Attempt`, `AttemptItem`, `AdminItem`, `AdminExamDetail`, `ExamPreview`, `Source`, `SourceListItem`, `Job`, `JobCreate`, ...
  - `qk` (khóa query), `authApi`, `userApi`, `adminApi`: mỗi hàm ứng một dòng trong bảng "Hợp đồng API đã dùng".

- [ ] **Bước 1: Viết test (đỏ)**

Tạo `web/src/api/errors.test.ts`. Các case bám đúng hình dạng lỗi của FastAPI: chuỗi, danh sách lỗi validate, `{message, errors}` của item, và `{message, shortages}` khi dựng đề thiếu câu:

```ts
import { describe, expect, it } from "vitest";
import { detailMessage, isRetryable, kindForStatus, messageFor, shortagesOf, toApiError } from "./errors";

describe("api error mapping", () => {
  it("maps statuses to kinds", () => {
    expect(
      [0, 401, 403, 404, 409, 413, 422, 429, 500, 503, 418].map(kindForStatus),
    ).toEqual([
      "network",
      "unauthorized",
      "forbidden",
      "not_found",
      "conflict",
      "too_large",
      "invalid",
      "rate_limited",
      "server",
      "server",
      "unknown",
    ]);
  });

  it("reads a plain string detail", () => {
    const error = toApiError(409, { detail: "Attempt already submitted" });
    expect(error.kind).toBe("conflict");
    expect(error.message).toBe("Attempt already submitted");
  });

  it("flattens FastAPI validation errors", () => {
    const detail = [
      { loc: ["body", "username"], msg: "String should have at least 3 characters" },
      { loc: ["body", "password"], msg: "Field required" },
    ];
    expect(detailMessage(detail)).toBe(
      "username: String should have at least 3 characters; password: Field required",
    );
  });

  it("flattens the item content error shape", () => {
    const detail = {
      message: "Invalid content",
      errors: [{ loc: ["answer"], msg: "answer must be one of the options" }],
    };
    expect(detailMessage(detail)).toBe("Invalid content: answer: answer must be one of the options");
  });

  it("falls back to the status when the body has no detail", () => {
    expect(toApiError(502, null).message).toBe("HTTP 502");
    expect(toApiError(500, "<html>").message).toBe("HTTP 500");
  });

  it("extracts per-line shortages and ignores malformed entries", () => {
    const error = toApiError(409, {
      detail: {
        message: "Not enough questions",
        shortages: [
          { topic_id: 1, level: "easy", requested: 3, available: 1, missing: 2 },
          { topic_id: "x" },
        ],
      },
    });
    expect(shortagesOf(error)).toEqual([
      { topic_id: 1, level: "easy", requested: 3, available: 1, missing: 2 },
    ]);
    expect(shortagesOf(new Error("x"))).toEqual([]);
  });

  it("shows Vietnamese text and keeps the server detail only for conflict and invalid", () => {
    expect(messageFor(toApiError(401, { detail: "Not authenticated" }))).toBe(
      "Phiên đăng nhập đã hết. Hãy đăng nhập lại.",
    );
    expect(messageFor(toApiError(409, { detail: "Exam has no items" }))).toBe("Exam has no items");
    expect(messageFor(toApiError(500, { detail: "boom" }))).toBe(
      "Máy chủ đang gặp lỗi. Thử lại sau.",
    );
    expect(messageFor(new Error("x"))).toBe("Có lỗi không xác định. Thử lại sau.");
  });
});

describe("retry policy", () => {
  it("retries network and 5xx failures but never 4xx", () => {
    expect(isRetryable(toApiError(0, null))).toBe(true);
    expect(isRetryable(toApiError(503, null))).toBe(true);
    expect([401, 403, 404, 409, 422, 429].map((s) => isRetryable(toApiError(s, null)))).toEqual([
      false, false, false, false, false, false,
    ]);
  });
});
```

Tạo `web/src/api/client.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { buildUrl } from "./client";

describe("buildUrl", () => {
  it("skips null and undefined and encodes values", () => {
    expect(buildUrl("/api/x", { a: 1, b: null, c: undefined, d: "x y" })).toBe("/api/x?a=1&d=x+y");
    expect(buildUrl("/api/x")).toBe("/api/x");
    expect(buildUrl("/api/x", {})).toBe("/api/x");
  });
});
```

- [ ] **Bước 2: Chạy test, phải đỏ**

```bash
cd web && npx vitest run
```

Kỳ vọng: hai file test lỗi vì chưa có module:

```
 Test Files  2 failed (2)
      Tests  no tests
 FAIL  src/api/client.test.ts [ src/api/client.test.ts ]
Error: Cannot find module './client' imported from web/src/api/client.test.ts
 FAIL  src/api/errors.test.ts [ src/api/errors.test.ts ]
Error: Cannot find module './errors' imported from web/src/api/errors.test.ts
```

- [ ] **Bước 3: Viết code**

Tạo `web/src/api/errors.ts`:

```ts
export type ErrorKind =
  | "network"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "too_large"
  | "invalid"
  | "rate_limited"
  | "server"
  | "unknown";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly kind: ErrorKind,
    readonly detail: unknown,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface Shortage {
  topic_id: number;
  level: string;
  requested: number;
  available: number;
  missing: number;
}

export function kindForStatus(status: number): ErrorKind {
  if (status === 0) return "network";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 413) return "too_large";
  if (status === 422) return "invalid";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server";
  return "unknown";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The human-readable part of a FastAPI `detail`, or null when there is none. */
export function detailMessage(detail: unknown): string | null {
  if (typeof detail === "string") return detail.trim() || null;
  if (Array.isArray(detail)) {
    const parts = detail
      .map((entry) => {
        if (!isRecord(entry) || typeof entry.msg !== "string") return null;
        const loc = Array.isArray(entry.loc)
          ? entry.loc.filter((part) => part !== "body").join(".")
          : "";
        return loc ? `${loc}: ${entry.msg}` : entry.msg;
      })
      .filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join("; ") : null;
  }
  if (isRecord(detail)) {
    const base = typeof detail.message === "string" ? detail.message : null;
    const nested = detailMessage(detail.errors);
    if (base && nested) return `${base}: ${nested}`;
    return base ?? nested;
  }
  return null;
}

export function toApiError(status: number, body: unknown): ApiError {
  const detail = isRecord(body) && "detail" in body ? body.detail : null;
  const kind = kindForStatus(status);
  return new ApiError(status, kind, detail, detailMessage(detail) ?? `HTTP ${status}`);
}

export function networkError(): ApiError {
  return new ApiError(0, "network", null, "Network request failed");
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.kind === "network";
}

/** Vietnamese text for the user. Server detail is shown only where it helps. */
export function messageFor(error: unknown): string {
  if (!(error instanceof ApiError)) return "Có lỗi không xác định. Thử lại sau.";
  const server = detailMessage(error.detail);
  switch (error.kind) {
    case "network":
      return "Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.";
    case "unauthorized":
      return "Phiên đăng nhập đã hết. Hãy đăng nhập lại.";
    case "forbidden":
      return "Bạn không có quyền thực hiện thao tác này.";
    case "not_found":
      return "Không tìm thấy dữ liệu.";
    case "conflict":
      return server ?? "Dữ liệu vừa thay đổi. Tải lại rồi thử lại.";
    case "too_large":
      return "Tệp hoặc nội dung quá lớn.";
    case "invalid":
      return server ?? "Dữ liệu không hợp lệ.";
    case "rate_limited":
      return "Thử quá nhiều lần. Đợi vài phút rồi thử lại.";
    case "server":
      return "Máy chủ đang gặp lỗi. Thử lại sau.";
    default:
      return server ?? "Có lỗi không xác định. Thử lại sau.";
  }
}

/** Per-line shortages from a 409 "Not enough questions" response. */
export function shortagesOf(error: unknown): Shortage[] {
  if (!(error instanceof ApiError) || !isRecord(error.detail)) return [];
  const raw = error.detail.shortages;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (entry): entry is Shortage =>
      isRecord(entry) &&
      typeof entry.topic_id === "number" &&
      typeof entry.level === "string" &&
      typeof entry.requested === "number" &&
      typeof entry.available === "number" &&
      typeof entry.missing === "number",
  );
}

/** Retry only failures that can heal by themselves: no connection, or a 5xx. */
export function isRetryable(error: unknown): boolean {
  return !(error instanceof ApiError) || error.kind === "network" || error.kind === "server";
}
```

Tạo `web/src/api/client.ts`. `credentials: "same-origin"` gửi cookie phiên; `cache: "no-store"` giữ dữ liệu API khỏi cache HTTP; `AbortError` được ném lại nguyên vẹn để TanStack Query hủy được request:

```ts
import { ApiError, networkError, toApiError } from "./errors";

type QueryValue = string | number | boolean | null | undefined;

/** `/api/x?a=1`, skipping null and undefined values. */
export function buildUrl(path: string, query?: object): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries((query ?? {}) as Record<string, QueryValue>)) {
    if (value !== null && value !== undefined) params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface RequestOptions {
  query?: object;
  json?: unknown;
  form?: FormData;
  signal?: AbortSignal;
}

export async function request<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;
  if (options.form) {
    // The browser sets the multipart boundary itself.
    body = options.form;
  } else if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  }

  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      headers,
      body,
      signal: options.signal,
      credentials: "same-origin", // session cookie; the SPA and API share an origin
      cache: "no-store", // API data is never served from the HTTP cache
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw networkError();
  }

  const payload = await readBody(response);
  if (!response.ok) throw toApiError(response.status, payload);
  return payload as T;
}

export const api = {
  get: <T>(path: string, query?: object, signal?: AbortSignal) =>
    request<T>("GET", path, { query, signal }),
  post: <T>(path: string, json?: unknown) => request<T>("POST", path, { json }),
  postForm: <T>(path: string, form: FormData) => request<T>("POST", path, { form }),
  put: <T>(path: string, json?: unknown) => request<T>("PUT", path, { json }),
  patch: <T>(path: string, json?: unknown) => request<T>("PATCH", path, { json }),
  delete: <T = void>(path: string) => request<T>("DELETE", path),
};

export { ApiError };
```

Tạo `web/src/api/status.ts`. Đây là một cờ giao diện (lần gọi API gần nhất có hỏng ở tầng mạng không), không phải dữ liệu server, nên không đi qua TanStack Query:

```ts
import { useSyncExternalStore } from "react";

/** True after the latest API call failed at the network level. */
let failed = false;
const listeners = new Set<() => void>();

export function setApiFailed(value: boolean): void {
  if (failed === value) return;
  failed = value;
  for (const listener of listeners) listener();
}

export function useApiFailed(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => failed,
    () => false,
  );
}
```

Tạo `web/src/api/types.ts`. Mọi kiểu suy ra từ `paths`; đổi tên trường ở backend làm `npm run typecheck` đỏ ngay:

```ts
import type { paths } from "./schema";

// Every type below is derived from the generated OpenAPI paths, so a renamed
// field or route in the backend fails `npm run typecheck` here.
type Json<T> = T extends { content: { "application/json": infer J } } ? J : never;

export type Res<
  P extends keyof paths,
  M extends keyof paths[P],
  S extends number = 200,
> = paths[P][M] extends { responses: infer R }
  ? S extends keyof R
    ? Json<R[S]>
    : never
  : never;

export type Body<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  requestBody: { content: { "application/json": infer B } };
}
  ? B
  : never;

export type Query<P extends keyof paths, M extends keyof paths[P] = "get"> = paths[P][M] extends {
  parameters: { query?: infer Q };
}
  ? NonNullable<Q>
  : never;

export type Me = Res<"/api/auth/me", "get">;
export type AdminUser = Res<"/api/admin/users", "get">[number];

export type TopicCard = Res<"/api/topics", "get">[number];
export type AdminTopic = Res<"/api/admin/topics", "get">[number];
export type QueueCard = Res<"/api/study/queue", "get">[number];
export type Stats = Res<"/api/stats", "get">;
export type Grade = Body<"/api/review/answer", "post">["grade"];
export type ReviewSource = NonNullable<Body<"/api/review/answer", "post">["source"]>;

export type ExamSummary = Res<"/api/exams", "get">[number];
export type ExamDetail = Res<"/api/exams/{exam_id}", "get">;
export type Attempt = Res<"/api/attempts/{attempt_id}", "get">;
export type AttemptItem = Attempt["items"][number];

export type AdminItem = Res<"/api/admin/items", "get">[number];
export type AdminExamSummary = Res<"/api/admin/exams", "get">[number];
export type AdminExamDetail = Res<"/api/admin/exams/{exam_id}", "get">;
export type ExamPreview = Res<"/api/admin/exams/preview", "post">;
export type PreviewLine = ExamPreview["lines"][number];

export type Source = Res<"/api/admin/sources/text", "post", 201>;
export type SourceListItem = Res<"/api/admin/sources", "get">[number];
export type Job = Res<"/api/admin/jobs", "get">[number];
export type JobCreate = Body<"/api/admin/jobs", "post">;
```

Tạo `web/src/api/endpoints.ts`. Mỗi hàm ứng một dòng của bảng hợp đồng; `qk` gom khóa query vào một chỗ để invalidate không lệch với nơi dùng:

```ts
import { api } from "./client";
import { ApiError } from "./errors";
import type {
  AdminExamDetail,
  AdminExamSummary,
  AdminItem,
  AdminTopic,
  AdminUser,
  Attempt,
  Body,
  ExamDetail,
  ExamPreview,
  ExamSummary,
  Job,
  JobCreate,
  Me,
  Query,
  QueueCard,
  Res,
  Source,
  SourceListItem,
  Stats,
  TopicCard,
} from "./types";

/** Query-key factory. One place, so invalidation never drifts from usage. */
export const qk = {
  me: ["me"] as const,
  topics: ["topics"] as const,
  stats: ["stats"] as const,
  queue: (query: object) => ["queue", query] as const,
  wrong: ["wrong"] as const,
  exams: ["exams"] as const,
  exam: (id: number) => ["exam", id] as const,
  admin: {
    users: ["admin", "users"] as const,
    topics: ["admin", "topics"] as const,
    items: (query: object) => ["admin", "items", query] as const,
    itemsAll: ["admin", "items"] as const,
    exams: ["admin", "exams"] as const,
    sources: ["admin", "sources"] as const,
    jobs: ["admin", "jobs"] as const,
  },
};

export const authApi = {
  /** `null` when signed out; any other failure is thrown. */
  me: async (): Promise<Me | null> => {
    try {
      return await api.get<Me>("/api/auth/me");
    } catch (error) {
      if (error instanceof ApiError && error.kind === "unauthorized") return null;
      throw error;
    }
  },
  login: (username: string, password: string) =>
    api.post<Res<"/api/auth/login", "post">>("/api/auth/login", { username, password }),
  logout: () => api.post<void>("/api/auth/logout"),
};

export const userApi = {
  topics: () => api.get<TopicCard[]>("/api/topics"),
  queue: (query: Query<"/api/study/queue">) => api.get<QueueCard[]>("/api/study/queue", query),
  wrong: (limit: number) => api.get<QueueCard[]>("/api/review/wrong", { limit }),
  answer: (body: Body<"/api/review/answer", "post">) =>
    api.post<Res<"/api/review/answer", "post">>("/api/review/answer", body),
  stats: () => api.get<Stats>("/api/stats"),
  exams: () => api.get<ExamSummary[]>("/api/exams"),
  exam: (id: number) => api.get<ExamDetail>(`/api/exams/${id}`),
  startAttempt: (examId: number) => api.post<Attempt>(`/api/exams/${examId}/attempts`),
  saveAnswer: (attemptId: number, itemId: number, answer: string) =>
    api.put<void>(`/api/attempts/${attemptId}/answers/${itemId}`, { answer }),
  submitAttempt: (attemptId: number) => api.post<Attempt>(`/api/attempts/${attemptId}/submit`),
};

export const adminApi = {
  users: () => api.get<AdminUser[]>("/api/admin/users"),
  createUser: (body: Body<"/api/admin/users", "post">) =>
    api.post<AdminUser>("/api/admin/users", body),
  patchUser: (id: number, body: Body<"/api/admin/users/{user_id}", "patch">) =>
    api.patch<AdminUser>(`/api/admin/users/${id}`, body),

  topics: () => api.get<AdminTopic[]>("/api/admin/topics"),
  createTopic: (name: string) => api.post<AdminTopic>("/api/admin/topics", { name }),
  renameTopic: (id: number, name: string) =>
    api.patch<AdminTopic>(`/api/admin/topics/${id}`, { name }),
  deleteTopic: (id: number) => api.delete(`/api/admin/topics/${id}`),

  items: (query: Query<"/api/admin/items">) => api.get<AdminItem[]>("/api/admin/items", query),
  createItem: (body: Body<"/api/admin/items", "post">) =>
    api.post<AdminItem>("/api/admin/items", body),
  patchItem: (id: number, body: Body<"/api/admin/items/{item_id}", "patch">) =>
    api.patch<AdminItem>(`/api/admin/items/${id}`, body),
  publishItem: (id: number) => api.post<AdminItem>(`/api/admin/items/${id}/publish`),
  archiveItem: (id: number) => api.post<AdminItem>(`/api/admin/items/${id}/archive`),

  exams: () => api.get<AdminExamSummary[]>("/api/admin/exams"),
  getExam: (id: number) => api.get<AdminExamDetail>(`/api/admin/exams/${id}`),
  previewExam: (body: Body<"/api/admin/exams/preview", "post">) =>
    api.post<ExamPreview>("/api/admin/exams/preview", body),
  createExam: (body: Body<"/api/admin/exams", "post">) =>
    api.post<AdminExamDetail>("/api/admin/exams", body),
  patchExam: (id: number, body: Body<"/api/admin/exams/{exam_id}", "patch">) =>
    api.patch<AdminExamDetail>(`/api/admin/exams/${id}`, body),
  publishExam: (id: number) => api.post<AdminExamDetail>(`/api/admin/exams/${id}/publish`),
  archiveExam: (id: number) => api.post<AdminExamDetail>(`/api/admin/exams/${id}/archive`),
  deleteExam: (id: number) => api.delete(`/api/admin/exams/${id}`),

  sources: () => api.get<SourceListItem[]>("/api/admin/sources", { limit: 50 }),
  sourceFromText: (text: string) => api.post<Source>("/api/admin/sources/text", { text }),
  sourceFromUrl: (url: string) => api.post<Source>("/api/admin/sources/url", { url }),
  sourceFromPdf: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.postForm<Source>("/api/admin/sources/pdf", form);
  },
  jobs: (query: Query<"/api/admin/jobs"> = { limit: 20 }) =>
    api.get<Job[]>("/api/admin/jobs", query),
  createJob: (body: JobCreate) => api.post<Job>("/api/admin/jobs", body),
  job: (id: number) => api.get<Job>(`/api/admin/jobs/${id}`),
};
```

- [ ] **Bước 4: Chạy test và typecheck, phải xanh**

```bash
cd web && npx vitest run && npm run typecheck
```

Kỳ vọng:

```
 Test Files  2 passed (2)
      Tests  9 passed (9)
> quizz-web@0.1.0 typecheck
> tsc --noEmit
```

- [ ] **Bước 5: Commit**

```bash
git add web/src/api/errors.test.ts \
  web/src/api/client.test.ts \
  web/src/api/errors.ts \
  web/src/api/client.ts \
  web/src/api/status.ts \
  web/src/api/types.ts \
  web/src/api/endpoints.ts
git commit -m "feat(web): typed API layer with error mapping and OpenAPI-derived types"
```

---

### Task 3: Logic thuần có test

**Files:**
- Create: `web/src/lib/levels.ts`, `grades.ts`, `queue.ts`, `exam.ts`, `examBuilder.ts`, `jobs.ts`, `online.ts`, `speech.ts`, `contrast.ts`
- Test: `web/src/lib/{grades,queue,exam,examBuilder,jobs,online,speech,contrast}.test.ts`

**Interfaces:**
- Consumes: kiểu `QueueCard`, `AttemptItem`, `PreviewLine`, `Job`, `Grade` từ `web/src/api/types.ts`; `web/src/index.css` (cho test tương phản).
- Produces:
  - `GRADE_OPTIONS`, `gradeForKey(key) -> Grade | null`, `gradeLabel(grade)`, `gradeForQuestion(correct) -> Grade`.
  - `orderForDisplay(cards)`, `summarizeQueue(cards)`, `summaryText(summary)`, `groupByTopic(cards) -> TopicGroup[]`.
  - `countCorrect(items)`, `formatScore(score)`, `formatResult(items, score)`, `answeredCount(items, local)`, `firstUnanswered(items, local)`.
  - `LEVELS`, `Level`; `totalsOf(rows)`, `duplicateKeys(rows)`, `rowsAreValid(rows)`, `shortagesFromPreview(lines)`.
  - `isActive(job)`, `jobRefetchInterval(job)`, `jobsRefetchInterval(jobs)` (2000 ms hoặc `false`), `jobStatusText(job)`.
  - `bannerState(online, apiFailed)`, `bannerText(state)`; `pickEnglishVoice(voices)`; `contrastRatio(a, b)`, `parseTokens(css)`.

Chỉ những hàm thuần mới có test ở đây, đúng quy ước spec mục 13: không có test cho wiring hay mock trả lời lại chính nó.

- [ ] **Bước 1: Viết test (đỏ)**

Tạo `web/src/lib/grades.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { GRADE_OPTIONS, gradeForKey, gradeForQuestion, gradeLabel } from "./grades";

describe("grades", () => {
  it("maps keys 1-4 to again, hard, good, easy in that order", () => {
    expect(["1", "2", "3", "4"].map(gradeForKey)).toEqual(["again", "hard", "good", "easy"]);
  });

  it("ignores every other key", () => {
    expect(["0", "5", "a", "Enter", " "].map(gradeForKey)).toEqual([null, null, null, null, null]);
  });

  it("keeps one label and one key per grade", () => {
    expect(new Set(GRADE_OPTIONS.map((o) => o.key)).size).toBe(4);
    expect(GRADE_OPTIONS.map((o) => gradeLabel(o.grade))).toEqual(["Lại", "Khó", "Được", "Dễ"]);
  });

  it("grades a question good when right and again when wrong", () => {
    expect(gradeForQuestion(true)).toBe("good");
    expect(gradeForQuestion(false)).toBe("again");
  });
});
```

Tạo `web/src/lib/queue.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { QueueCard } from "../api/types";
import { groupByTopic, orderForDisplay, summarizeQueue, summaryText } from "./queue";

function card(
  item_id: number,
  is_new: boolean,
  due_at: string | null,
  topic: [number, string] = [1, "Toán"],
): QueueCard {
  return {
    item_id,
    topic_id: topic[0],
    topic_name: topic[1],
    kind: "flashcard",
    level: "easy",
    content: {},
    is_new,
    due_at,
  };
}

describe("queue display", () => {
  it("shows overdue cards oldest first and new cards last", () => {
    const cards = [
      card(1, true, null),
      card(2, false, "2026-11-03T08:00:00Z"),
      card(3, false, "2026-11-01T08:00:00Z"),
      card(4, true, null),
    ];
    expect(orderForDisplay(cards).map((c) => c.item_id)).toEqual([3, 2, 1, 4]);
  });

  it("does not reorder or mutate the input", () => {
    const cards = [card(1, true, null), card(2, false, "2026-11-01T08:00:00Z")];
    orderForDisplay(cards);
    expect(cards.map((c) => c.item_id)).toEqual([1, 2]);
  });

  it("counts due and new cards", () => {
    const cards = [card(1, true, null), card(2, false, "2026-11-01T08:00:00Z"), card(3, true, null)];
    expect(summarizeQueue(cards)).toEqual({ total: 3, due: 1, fresh: 2 });
  });

  it("words the summary for each mix", () => {
    expect(summaryText({ total: 0, due: 0, fresh: 0 })).toBe("Không còn thẻ nào hôm nay");
    expect(summaryText({ total: 3, due: 3, fresh: 0 })).toBe("3 đến hạn");
    expect(summaryText({ total: 2, due: 0, fresh: 2 })).toBe("2 thẻ mới");
    expect(summaryText({ total: 5, due: 2, fresh: 3 })).toBe("2 đến hạn · 3 thẻ mới");
  });
});

describe("queue grouping", () => {
  it("counts due and new cards per topic, biggest topic first", () => {
    const math: [number, string] = [1, "Toán"];
    const english: [number, string] = [2, "Tiếng Anh"];
    const cards = [
      card(1, true, null, math),
      card(2, false, "2026-11-01T08:00:00Z", english),
      card(3, false, "2026-11-02T08:00:00Z", english),
      card(4, true, null, english),
    ];
    expect(groupByTopic(cards)).toEqual([
      { topic_id: 2, topic_name: "Tiếng Anh", due: 2, fresh: 1 },
      { topic_id: 1, topic_name: "Toán", due: 0, fresh: 1 },
    ]);
  });

  it("breaks ties by topic name and returns nothing for an empty queue", () => {
    const a: [number, string] = [5, "Đầu tư"];
    const b: [number, string] = [6, "Toán"];
    expect(groupByTopic([card(1, true, null, b), card(2, true, null, a)]).map((g) => g.topic_name)).toEqual([
      "Đầu tư",
      "Toán",
    ]);
    expect(groupByTopic([])).toEqual([]);
  });
});
```

Tạo `web/src/lib/exam.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import type { AttemptItem } from "../api/types";
import { answeredCount, countCorrect, firstUnanswered, formatResult, formatScore } from "./exam";

function item(item_id: number, saved: string | null, correct: boolean | null = null): AttemptItem {
  return {
    item_id,
    position: item_id,
    topic_id: 1,
    level: "easy",
    question_type: "mcq",
    prompt: "?",
    options: ["a", "b"],
    saved_answer: saved,
    correct,
    answer: null,
    explanation: null,
  };
}

describe("exam helpers", () => {
  it("formats the score and handles a missing score", () => {
    expect(formatScore(80)).toBe("80/100 điểm");
    expect(formatScore(0)).toBe("0/100 điểm");
    expect(formatScore(null)).toBe("Chưa có điểm");
  });

  it("summarises a graded attempt", () => {
    const items = [item(1, "a", true), item(2, "b", false), item(3, null, false), item(4, "a", true)];
    expect(countCorrect(items)).toBe(2);
    expect(formatResult(items, 50)).toBe("2/4 câu đúng · 50/100 điểm");
  });

  it("counts answers the server has not echoed yet", () => {
    const items = [item(1, "a"), item(2, null), item(3, null)];
    expect(answeredCount(items, {})).toBe(1);
    expect(answeredCount(items, { 2: "b" })).toBe(2);
  });

  it("resumes at the first unanswered question, or the start when all are answered", () => {
    const items = [item(1, "a"), item(2, null), item(3, null)];
    expect(firstUnanswered(items, {})).toBe(1);
    expect(firstUnanswered(items, { 2: "b" })).toBe(2);
    expect(firstUnanswered(items, { 2: "b", 3: "a" })).toBe(0);
  });
});
```

Tạo `web/src/lib/examBuilder.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { duplicateKeys, rowsAreValid, shortagesFromPreview, totalsOf } from "./examBuilder";

describe("exam builder totals", () => {
  const rows = [
    { topic_id: 1, level: "easy" as const, count: 5 },
    { topic_id: 1, level: "hard" as const, count: 3 },
    { topic_id: 2, level: "easy" as const, count: 2 },
  ];

  it("totals by level and by topic as rows change", () => {
    expect(totalsOf(rows)).toEqual({
      total: 10,
      byLevel: { easy: 7, medium: 0, hard: 3, expert: 0 },
      byTopic: { 1: 8, 2: 2 },
    });
  });

  it("treats blank or negative counts as zero", () => {
    expect(totalsOf([{ topic_id: 1, level: "easy", count: Number.NaN }]).total).toBe(0);
    expect(totalsOf([{ topic_id: 1, level: "easy", count: -4 }]).total).toBe(0);
  });

  it("flags a repeated topic and level pair", () => {
    expect(duplicateKeys([...rows, { topic_id: 1, level: "easy", count: 1 }])).toEqual(["1:easy"]);
    expect(rowsAreValid(rows)).toBe(true);
    expect(rowsAreValid([...rows, { topic_id: 1, level: "easy", count: 1 }])).toBe(false);
  });

  it("rejects empty, zero and over-limit counts like the API does", () => {
    expect(rowsAreValid([])).toBe(false);
    expect(rowsAreValid([{ topic_id: 1, level: "easy", count: 0 }])).toBe(false);
    expect(rowsAreValid([{ topic_id: 1, level: "easy", count: 201 }])).toBe(false);
  });

  it("caps the number of rows at 50, like the API", () => {
    const fifty = Array.from({ length: 50 }, (_, index) => ({
      topic_id: index + 1,
      level: "easy" as const,
      count: 1,
    }));

    expect(rowsAreValid(fifty)).toBe(true);
    expect(rowsAreValid([...fifty, { topic_id: 51, level: "easy", count: 1 }])).toBe(false);
  });

  it("does not call two untouched rows a duplicate", () => {
    expect(
      duplicateKeys([
        { topic_id: 0, level: "easy", count: 1 },
        { topic_id: 0, level: "easy", count: 1 },
      ]),
    ).toEqual([]);
  });

  it("reports how many questions each short line is missing", () => {
    const lines = [
      { topic_id: 1, level: "easy", requested: 3, available: 1, selected_ids: [9] },
      { topic_id: 2, level: "hard", requested: 2, available: 2, selected_ids: [4, 5] },
    ];
    expect(shortagesFromPreview(lines)).toEqual([{ topic_id: 1, level: "easy", missing: 2 }]);
  });
});
```

Tạo `web/src/lib/jobs.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { jobRefetchInterval, jobStatusText, jobsRefetchInterval } from "./jobs";

describe("job polling", () => {
  it("polls every 2 s while a job is queued or running and stops when all are settled", () => {
    expect(jobsRefetchInterval([{ status: "succeeded" }, { status: "queued" }])).toBe(2000);
    expect(jobsRefetchInterval([{ status: "running" }])).toBe(2000);
    expect(jobsRefetchInterval([{ status: "succeeded" }, { status: "failed" }])).toBe(false);
    expect(jobsRefetchInterval([])).toBe(false);
    expect(jobsRefetchInterval(undefined)).toBe(false);
  });

  it("polls a single job every 2 s until it settles, and not before it has loaded", () => {
    expect(jobRefetchInterval({ status: "queued" })).toBe(2000);
    expect(jobRefetchInterval({ status: "running" })).toBe(2000);
    expect(jobRefetchInterval({ status: "succeeded" })).toBe(false);
    expect(jobRefetchInterval({ status: "failed" })).toBe(false);
    expect(jobRefetchInterval(undefined)).toBe(false);
  });

  it("words each status, including created and skipped counts", () => {
    expect(jobStatusText({ status: "queued", attempts: 0, error: null, result: null })).toBe("Đang chờ");
    expect(jobStatusText({ status: "running", attempts: 2, error: null, result: null })).toBe("Đang chạy (lần 2)");
    expect(
      jobStatusText({ status: "succeeded", attempts: 1, error: null, result: { created: 7, skipped: 2 } }),
    ).toBe("Xong: tạo 7, bỏ 2 trùng");
    expect(jobStatusText({ status: "failed", attempts: 3, error: "LLM timeout", result: null })).toBe(
      "Lỗi: LLM timeout",
    );
  });
});
```

Tạo `web/src/lib/online.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { bannerState, bannerText } from "./online";

describe("offline banner", () => {
  it("is hidden when online and the API answers", () => {
    expect(bannerState(true, false)).toBe("none");
    expect(bannerText("none")).toBeNull();
  });

  it("says offline whenever the device is offline, whatever the API did", () => {
    expect(bannerState(false, false)).toBe("offline");
    expect(bannerState(false, true)).toBe("offline");
  });

  it("separates a reachable network from an unreachable server", () => {
    expect(bannerState(true, true)).toBe("unreachable");
    expect(bannerText("offline")).not.toBe(bannerText("unreachable"));
  });
});
```

Tạo `web/src/lib/speech.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { pickEnglishVoice } from "./speech";

const voice = (lang: string, name: string, isDefault = false) => ({ lang, name, default: isDefault });

describe("pickEnglishVoice", () => {
  it("returns null when the device has no English voice, so the button is hidden", () => {
    expect(pickEnglishVoice([voice("vi-VN", "Linh"), voice("fr-FR", "Amelie")])).toBeNull();
    expect(pickEnglishVoice([])).toBeNull();
  });

  it("prefers en-US over other English voices", () => {
    const picked = pickEnglishVoice([voice("en-GB", "Daniel", true), voice("en-US", "Samantha")]);
    expect(picked?.name).toBe("Samantha");
  });

  it("accepts the Android underscore form en_US", () => {
    expect(pickEnglishVoice([voice("en_US", "Google US")])?.name).toBe("Google US");
  });

  it("falls back to another English voice when there is no en-US", () => {
    expect(pickEnglishVoice([voice("vi-VN", "Linh"), voice("en-AU", "Karen")])?.name).toBe("Karen");
  });
});
```

Tạo `web/src/lib/contrast.test.ts`. Nó đọc `index.css`, nên đổi màu token mà làm tụt tương phản dưới 4.5:1 ở cặp nào trong danh sách thì test đỏ. Test chỉ kiểm công thức WCAG 2.x trên các cặp này; không phải khẳng định đạt WCAG:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, parseTokens } from "./contrast";

const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
const light = parseTokens(css.slice(css.indexOf(":root"), css.indexOf("@media")));
const dark = parseTokens(css.slice(css.indexOf("@media (prefers-color-scheme: dark)"), css.indexOf("@theme")));

// Text pairs the UI uses, plus a few neighbours as a safety margin. This checks the
// WCAG 2.x contrast formula on these pairs only; it is not a conformance claim.
const TEXT_PAIRS: [string, string][] = [
  ["fg", "bg"],
  ["fg", "surface"],
  ["fg", "accent-soft"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["accent", "bg"],
  ["accent", "surface"],
  ["accent", "accent-soft"],
  ["danger", "bg"],
  ["danger", "surface"],
  ["danger", "accent-soft"],
  ["ok", "bg"],
  ["ok", "surface"],
  ["warn", "bg"],
  ["warn", "surface"],
  ["on-accent", "accent"],
  ["on-accent", "ok"],
  ["on-accent", "warn"],
  ["on-danger", "danger"],
];

describe("theme tokens", () => {
  it("defines the same tokens for light and dark", () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  for (const [name, theme] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    it(`keeps text pairs at 4.5:1 or better in ${name}`, () => {
      const failing = TEXT_PAIRS.filter(([fg, bg]) => contrastRatio(theme[fg]!, theme[bg]!) < 4.5);
      expect(failing).toEqual([]);
    });
  }
});
```

- [ ] **Bước 2: Chạy test, phải đỏ**

```bash
cd web && npx vitest run
```

Kỳ vọng: tám file mới lỗi vì thiếu module, hai file của Task 2 vẫn xanh:

```
 Test Files  8 failed | 2 passed (10)
      Tests  9 passed (9)
```

- [ ] **Bước 3: Viết code**

Tạo `web/src/lib/levels.ts`:

```ts
export type Level = "easy" | "medium" | "hard" | "expert";

/** Same order as the API enum: easiest first. */
export const LEVELS: readonly Level[] = ["easy", "medium", "hard", "expert"];
```

Tạo `web/src/lib/grades.ts`. Bốn nút chấm. Câu hỏi chỉ nhận `again` hoặc `good` (spec mục 7):

```ts
import type { Grade } from "../api/types";

export interface GradeOption {
  grade: Grade;
  label: string;
  key: "1" | "2" | "3" | "4";
  /** Tailwind classes; colors come from theme tokens only. */
  tone: string;
}

export const GRADE_OPTIONS: readonly GradeOption[] = [
  { grade: "again", label: "Lại", key: "1", tone: "bg-danger text-on-danger" },
  { grade: "hard", label: "Khó", key: "2", tone: "bg-warn text-on-accent" },
  { grade: "good", label: "Được", key: "3", tone: "bg-accent text-on-accent" },
  { grade: "easy", label: "Dễ", key: "4", tone: "bg-ok text-on-accent" },
];

export function gradeForKey(key: string): Grade | null {
  return GRADE_OPTIONS.find((option) => option.key === key)?.grade ?? null;
}

export function gradeLabel(grade: Grade): string {
  return GRADE_OPTIONS.find((option) => option.grade === grade)?.label ?? grade;
}

/** Question items only accept again/good: right is `good`, wrong is `again`. */
export function gradeForQuestion(correct: boolean): Grade {
  return correct ? "good" : "again";
}
```

Tạo `web/src/lib/queue.ts`. Thứ tự hiển thị: đến hạn trước (cũ nhất trước), thẻ mới sau:

```ts
import type { QueueCard } from "../api/types";

/** Due cards first (oldest due date first), new cards after, input order kept otherwise. */
export function orderForDisplay(cards: readonly QueueCard[]): QueueCard[] {
  const dueTime = (card: QueueCard): number => {
    const parsed = card.due_at ? Date.parse(card.due_at) : Number.NaN;
    // A due card without a timestamp sorts last instead of producing NaN.
    return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
  };
  const due = cards.filter((card) => !card.is_new).sort((a, b) => dueTime(a) - dueTime(b));
  const fresh = cards.filter((card) => card.is_new);
  return [...due, ...fresh];
}

export interface QueueSummary {
  total: number;
  due: number;
  fresh: number;
}

export function summarizeQueue(cards: readonly QueueCard[]): QueueSummary {
  const fresh = cards.filter((card) => card.is_new).length;
  return { total: cards.length, due: cards.length - fresh, fresh };
}

export function summaryText(summary: QueueSummary): string {
  if (summary.total === 0) return "Không còn thẻ nào hôm nay";
  const parts: string[] = [];
  if (summary.due > 0) parts.push(`${summary.due} đến hạn`);
  if (summary.fresh > 0) parts.push(`${summary.fresh} thẻ mới`);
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

Tạo `web/src/lib/exam.ts`. `savedOrLocal` coi đáp án vừa chọn (chưa được server echo lại) như đã trả lời:

```ts
import type { AttemptItem } from "../api/types";

export function countCorrect(items: readonly AttemptItem[]): number {
  return items.filter((item) => item.correct === true).length;
}

/** `score` is a 0-100 integer from the server. */
export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined) return "Chưa có điểm";
  return `${score}/100 điểm`;
}

export function formatResult(items: readonly AttemptItem[], score: number | null): string {
  return `${countCorrect(items)}/${items.length} câu đúng · ${formatScore(score)}`;
}

function savedOrLocal(item: AttemptItem, local: Readonly<Record<number, string>>): string | null {
  return local[item.item_id] ?? item.saved_answer ?? null;
}

/** How many questions have an answer, counting answers not yet echoed by the server. */
export function answeredCount(
  items: readonly AttemptItem[],
  local: Readonly<Record<number, string>>,
): number {
  return items.filter((item) => savedOrLocal(item, local) !== null).length;
}

/** Index to resume at: the first unanswered question, or 0 when all are answered. */
export function firstUnanswered(
  items: readonly AttemptItem[],
  local: Readonly<Record<number, string>>,
): number {
  const index = items.findIndex((item) => savedOrLocal(item, local) === null);
  return index === -1 ? 0 : index;
}
```

Tạo `web/src/lib/examBuilder.ts`. Tổng số câu theo level và chủ đề tính ngay khi nhập; thiếu câu tính từ `requested - available`, không bao giờ bù:

```ts
import type { PreviewLine } from "../api/types";
import type { Level } from "./levels";

export interface BuildRow {
  topic_id: number;
  level: Level;
  count: number;
}

export interface Totals {
  total: number;
  byLevel: Record<Level, number>;
  byTopic: Record<number, number>;
}

export function totalsOf(rows: readonly BuildRow[]): Totals {
  const byLevel: Record<Level, number> = { easy: 0, medium: 0, hard: 0, expert: 0 };
  const byTopic: Record<number, number> = {};
  let total = 0;
  for (const row of rows) {
    const count = Number.isFinite(row.count) ? Math.max(0, Math.trunc(row.count)) : 0;
    total += count;
    byLevel[row.level] += count;
    byTopic[row.topic_id] = (byTopic[row.topic_id] ?? 0) + count;
  }
  return { total, byLevel, byTopic };
}

/** Rows that repeat a (topic, level) pair; the API rejects those with 422. */
export function duplicateKeys(rows: readonly BuildRow[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const row of rows) {
    // An untouched row (topic still "") is not a duplicate of another blank row.
    if (Number(row.topic_id) === 0) continue;
    const key = `${row.topic_id}:${row.level}`;
    if (seen.has(key)) dup.add(key);
    seen.add(key);
  }
  return [...dup];
}

export function rowsAreValid(rows: readonly BuildRow[]): boolean {
  return (
    rows.length > 0 &&
    rows.length <= 50 &&
    rows.every((row) => Number.isInteger(row.count) && row.count >= 1 && row.count <= 200) &&
    duplicateKeys(rows).length === 0
  );
}

export interface LineShortage {
  topic_id: number;
  level: string;
  missing: number;
}

/** Shortage per preview line, computed from `requested - available`. */
export function shortagesFromPreview(lines: readonly PreviewLine[]): LineShortage[] {
  return lines
    .filter((line) => line.available < line.requested)
    .map((line) => ({
      topic_id: line.topic_id,
      level: line.level,
      missing: line.requested - line.available,
    }));
}
```

Tạo `web/src/lib/jobs.ts`. Poll 2 giây khi còn job `queued` hoặc `running`:

```ts
import type { Job } from "../api/types";

export function isActive(job: Pick<Job, "status">): boolean {
  return job.status === "queued" || job.status === "running";
}

/** Poll one job (GET /api/admin/jobs/{id}) every 2 s until it settles. */
export function jobRefetchInterval(job: Pick<Job, "status"> | undefined): number | false {
  return job !== undefined && isActive(job) ? 2000 : false;
}

/** Poll the list every 2 s while any job is queued or running, otherwise stop. */
export function jobsRefetchInterval(jobs: readonly Pick<Job, "status">[] | undefined): number | false {
  return jobs?.some(isActive) ? 2000 : false;
}

export function jobStatusText(job: Pick<Job, "status" | "attempts" | "error" | "result">): string {
  const result = job.result as { created?: number; skipped?: number } | null;
  switch (job.status) {
    case "queued":
      return "Đang chờ";
    case "running":
      return job.attempts > 1 ? `Đang chạy (lần ${job.attempts})` : "Đang chạy";
    case "succeeded":
      return `Xong: tạo ${result?.created ?? 0}, bỏ ${result?.skipped ?? 0} trùng`;
    case "failed":
      return `Lỗi: ${job.error ?? "không rõ"}`;
    default:
      return job.status;
  }
}
```

Tạo `web/src/lib/online.ts`. Máy báo offline khác với mạng ổn nhưng server không với tới:

```ts
export type BannerState = "none" | "offline" | "unreachable";

/**
 * `online` is navigator.onLine. `apiFailed` is true after the last API call
 * failed at the network level. A device that says it is online can still
 * lose the server, so the two cases get different wording.
 */
export function bannerState(online: boolean, apiFailed: boolean): BannerState {
  if (!online) return "offline";
  return apiFailed ? "unreachable" : "none";
}

export function bannerText(state: BannerState): string | null {
  if (state === "offline") return "Bạn đang offline. Cần mạng để học và làm đề.";
  if (state === "unreachable") return "Không kết nối được máy chủ. Đang thử lại.";
  return null;
}
```

Tạo `web/src/lib/speech.ts`. Ưu tiên `en-US`, chấp nhận `en_US` kiểu Android, nếu không có thì giọng tiếng Anh khác, không có thì `null` (ẩn nút):

```ts
interface VoiceLike {
  lang: string;
  name: string;
  default: boolean;
}

function normalize(lang: string): string {
  return lang.toLowerCase().replace("_", "-");
}

/** Prefer en-US; fall back to any other English voice; otherwise null. */
export function pickEnglishVoice<V extends VoiceLike>(voices: readonly V[]): V | null {
  const english = voices.filter((voice) => normalize(voice.lang).startsWith("en"));
  const exact = english.filter((voice) => normalize(voice.lang) === "en-us");
  const pool = exact.length > 0 ? exact : english;
  return pool.find((voice) => voice.default) ?? pool[0] ?? null;
}
```

Tạo `web/src/lib/contrast.ts`. Công thức WCAG 2.x:

```ts
/** WCAG 2.x relative luminance and contrast ratio for #rrggbb colors. */
function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Reads `--token: #hex;` pairs out of one CSS block. */
export function parseTokens(block: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const match of block.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6});/g)) {
    tokens[match[1]!] = match[2]!;
  }
  return tokens;
}
```

- [ ] **Bước 4: Chạy test và typecheck, phải xanh**

```bash
cd web && npx vitest run && npm run typecheck
```

Kỳ vọng:

```
 Test Files  10 passed (10)
      Tests  43 passed (43)
> quizz-web@0.1.0 typecheck
> tsc --noEmit
```

- [ ] **Bước 5: Commit**

```bash
git add web/src/lib/grades.test.ts \
  web/src/lib/queue.test.ts \
  web/src/lib/exam.test.ts \
  web/src/lib/examBuilder.test.ts \
  web/src/lib/jobs.test.ts \
  web/src/lib/online.test.ts \
  web/src/lib/speech.test.ts \
  web/src/lib/contrast.test.ts \
  web/src/lib/levels.ts \
  web/src/lib/grades.ts \
  web/src/lib/queue.ts \
  web/src/lib/exam.ts \
  web/src/lib/examBuilder.ts \
  web/src/lib/jobs.ts \
  web/src/lib/online.ts \
  web/src/lib/speech.ts \
  web/src/lib/contrast.ts
git commit -m "feat(web): pure helpers for grading, queue, exams, jobs, offline, speech and contrast"
```

---

### Task 4: Vỏ app: cổng đăng nhập, layout, `Today`

Task này dựng phần chạy được đầu tiên: `/login`, `GET /api/auth/me` làm cổng, redirect, hai layout, và màn `/` cùng bộ khung route. Khu admin chưa được khai báo route nào ở đây nên `AdminLayout` cũng chưa cần; mọi chunk khác thêm ở các task sau.

**Files:**
- Create: `web/src/routes.tsx`, `web/src/main.tsx`, `web/src/queryClient.ts`, `web/src/hooks/useOnline.ts`, `web/src/hooks/useLogout.ts`, `web/src/components/ui.tsx`, `web/src/components/OfflineBanner.tsx`, `web/src/components/OfflineScreen.tsx`, `web/src/auth/useMe.ts`, `web/src/auth/guards.tsx`, `web/src/pages/Login.tsx`, `web/src/components/UserLayout.tsx`, `web/src/pages/user/Today.tsx`

**Interfaces:**
- Consumes: `authApi`, `userApi`, `qk` (Task 2); `groupByTopic`, `summaryText`, `summarizeQueue` (Task 3).
- Produces: `queryClient`; `useMe()`; `RequireAuth`, `RequireAdmin`; `useOnline()`, `useLogout()`; `Button`, `LinkButton`, `Card`, `PageTitle`, `Spinner`, `ErrorNote`, `Field`, `inputClass`; `OfflineBanner`, `OfflineScreen`, `UserLayout` (bottom nav, link Quản trị chỉ hiện với admin); `router`.

- [ ] **Bước 1: Viết bảng route và `main.tsx` trước, để `tsc` chỉ ra file còn thiếu**

Tạo `web/src/routes.tsx`:

```tsx
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { RequireAuth } from "./auth/guards";
import { Spinner } from "./components/ui";

// Each screen and each layout is its own lazy chunk, so the user area never
// downloads admin code. The guards stay static: they are tiny and run first.
const Login = lazy(() => import("./pages/Login"));
const UserLayout = lazy(() => import("./components/UserLayout"));
const Today = lazy(() => import("./pages/user/Today"));

const page = (element: ReactNode) => <Suspense fallback={<Spinner />}>{element}</Suspense>;

const userRoutes: RouteObject[] = [
  { path: "/", element: page(<Today />) },
];

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">Không tìm thấy trang</h1>
      <a href="/" className="text-accent underline">
        Về trang chủ
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: "/login", element: page(<Login />) },
  {
    element: <RequireAuth />,
    children: [{ element: page(<UserLayout />), children: userRoutes }],
  },
  { path: "*", element: page(<NotFound />) },
]);
```

Tạo `web/src/main.tsx`:

```tsx
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import "./index.css";
import { OfflineBanner } from "./components/OfflineBanner";
import { queryClient } from "./queryClient";
import { router } from "./routes";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <OfflineBanner />
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
```

```bash
cd web && npm run typecheck
```

Kỳ vọng: đỏ, chưa có module:

```
src/main.tsx(6,31): error TS2307: Cannot find module './components/OfflineBanner' or its corresponding type declarations.
src/main.tsx(7,29): error TS2307: Cannot find module './queryClient' or its corresponding type declarations.
src/routes.tsx(3,29): error TS2307: Cannot find module './auth/guards' or its corresponding type declarations.
  ...
```

- [ ] **Bước 2: Viết các file còn thiếu**

Tạo `web/src/queryClient.ts`. Hai quyết định ở đây: lỗi 401 giữa phiên xóa cache `me` để guard đưa về `/login`; `networkMode: "always"` để mất mạng hiện thành lỗi mạng (màn offline) thay vì query treo ở trạng thái paused:

```ts
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { setApiFailed } from "./api/status";
import { ApiError, isNetworkError, isRetryable } from "./api/errors";
import { qk } from "./api/endpoints";

function noteFailure(error: unknown): void {
  if (isNetworkError(error)) setApiFailed(true);
  // The session ended while the page was open: the route guard sends the user to /login.
  if (error instanceof ApiError && error.kind === "unauthorized") {
    queryClient.setQueryData(qk.me, null);
  }
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: noteFailure,
    onSuccess: () => setApiFailed(false),
  }),
  mutationCache: new MutationCache({
    onError: noteFailure,
    onSuccess: () => setApiFailed(false),
  }),
  defaultOptions: {
    // "always": attempt the request even when navigator.onLine is false, so the
    // failure surfaces as a network ApiError (offline screen) instead of a query
    // stuck in "paused".
    mutations: { networkMode: "always" },
    queries: {
      networkMode: "always",
      staleTime: 15_000,
      retry: (count, error) => count < 2 && isRetryable(error),
    },
  },
});
```

Tạo `web/src/hooks/useOnline.ts`:

```ts
import { useSyncExternalStore } from "react";

function subscribe(listener: () => void): () => void {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}
```

`useLogout` xóa toàn bộ cache khi đăng xuất, nên người tiếp theo đăng nhập trên cùng máy không thấy dữ liệu của người trước:

```ts
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { authApi, qk } from "../api/endpoints";

export function useLogout() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: authApi.logout,
    // Only clear the client after the server has actually ended the session.
    // If the request fails, the user stays logged in and sees the error.
    onSuccess: () => {
      // Drop every cached answer of the previous user, then go to the login form.
      client.clear();
      client.setQueryData(qk.me, null);
      navigate("/login", { replace: true });
    },
  });
}
```

`ui.tsx` là bộ nguyên thủy duy nhất: mọi nút, nhãn, ô nhập dùng lại đây. `LinkButton` tránh lồng `button` trong `a`:

```tsx
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { messageFor } from "../api/errors";

type Variant = "primary" | "secondary" | "danger" | "ghost";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-on-accent",
  secondary: "border border-line bg-surface text-fg",
  danger: "bg-danger text-on-danger",
  ghost: "text-accent underline underline-offset-2",
};

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 font-medium disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

export function LinkButton({
  variant = "primary",
  className = "",
  ...props
}: LinkProps & { variant?: Variant }) {
  return (
    <Link
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 font-medium ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-card border border-line bg-surface p-4 ${className}`}>
      {children}
    </section>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="font-display text-2xl font-semibold">{children}</h1>;
}

export function Spinner({ label = "Đang tải…" }: { label?: string }) {
  return (
    <p role="status" className="py-8 text-center text-muted">
      {label}
    </p>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-xl border border-danger p-3 text-danger">
      {messageFor(error)}
    </p>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      {hint ? <span className="text-muted">{hint}</span> : null}
    </label>
  );
}

export const inputClass =
  "min-h-11 w-full rounded-xl border border-line bg-surface px-3 py-2 text-fg";
```

Tạo `web/src/components/OfflineBanner.tsx`:

```tsx
import { useApiFailed } from "../api/status";
import { useOnline } from "../hooks/useOnline";
import { bannerState, bannerText } from "../lib/online";

export function OfflineBanner() {
  const text = bannerText(bannerState(useOnline(), useApiFailed()));
  if (!text) return null;
  return (
    <p role="status" className="bg-warn px-4 py-2 text-center text-sm text-on-accent">
      {text}
    </p>
  );
}
```

Màn offline chỉ hiện khi chính `GET /api/auth/me` hỏng vì mạng; còn lỗi khác hiện `ErrorNote`. App shell vẫn mở được vì đã precache (Task 7):

```tsx
import { useOnline } from "../hooks/useOnline";
import { Button } from "./ui";

export function OfflineScreen({ onRetry }: { onRetry: () => void }) {
  const online = useOnline();
  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-content-center gap-4 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">
        {online ? "Không kết nối được máy chủ" : "Bạn đang offline"}
      </h1>
      <p className="text-muted">
        Giao diện đã được lưu trên máy, nhưng học và làm đề cần mạng. Dữ liệu không được lưu để
        dùng offline.
      </p>
      <Button onClick={onRetry}>Thử lại</Button>
    </main>
  );
}
```

Tạo `web/src/auth/useMe.ts`:

```ts
import { useQuery } from "@tanstack/react-query";
import { authApi, qk } from "../api/endpoints";

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: authApi.me,
    staleTime: 5 * 60_000,
    retry: false,
  });
}
```

Hai guard. `RequireAdmin` chỉ ẩn giao diện: mọi route `/api/admin/*` vẫn do server chặn:

```tsx
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { OfflineScreen } from "../components/OfflineScreen";
import { ErrorNote, Spinner } from "../components/ui";
import { isNetworkError } from "../api/errors";
import { useMe } from "./useMe";

/** Everything below needs a session. `GET /api/auth/me` is the single source of truth. */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();
  if (me.isPending) return <Spinner />;
  if (me.isError) {
    if (isNetworkError(me.error)) return <OfflineScreen onRetry={() => void me.refetch()} />;
    return <ErrorNote error={me.error} />;
  }
  if (me.data === null)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  return <Outlet />;
}

/**
 * Hides admin UI from non-admins. This is a convenience only: every
 * /api/admin/* route enforces the role on the server.
 */
export function RequireAdmin() {
  const me = useMe();
  if (me.isPending) return <Spinner />;
  if (me.data?.role !== "admin") return <Navigate to="/" replace />;
  return <Outlet />;
}
```

Trang đăng nhập. Sau khi đăng nhập, `me` được ghi vào cache nên `Navigate` ở đầu component tự đưa người dùng về `from`; không cần gọi `navigate` thêm (đã từng sai ở đây và `auth.spec.ts` bắt được):

```tsx
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { ApiError, messageFor } from "../api/errors";
import { authApi, qk } from "../api/endpoints";
import { useMe } from "../auth/useMe";
import { Button, Field, inputClass } from "../components/ui";

export default function Login() {
  const me = useMe();
  const client = useQueryClient();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const login = useMutation({
    mutationFn: () => authApi.login(username, password),
    // Setting `me` is enough: the redirect below sends the user back to `from`.
    onSuccess: (user) => client.setQueryData(qk.me, user),
  });

  if (me.data) return <Navigate to={from} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate();
  };

  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-6 p-6">
      <h1 className="font-display text-3xl font-semibold">Quizzes and Flashcards</h1>
      <form onSubmit={submit} className="grid gap-4" aria-label="Đăng nhập">
        <Field label="Tên đăng nhập">
          <input
            className={inputClass}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            required
          />
        </Field>
        <Field label="Mật khẩu">
          <input
            className={inputClass}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </Field>
        {login.error ? (
          <p role="alert" className="rounded-xl border border-danger p-3 text-danger">
            {login.error instanceof ApiError && login.error.kind === "unauthorized"
              ? "Sai tên đăng nhập hoặc mật khẩu."
              : messageFor(login.error)}
          </p>
        ) : null}
        <Button type="submit" disabled={login.isPending}>
          {login.isPending ? "Đang đăng nhập…" : "Đăng nhập"}
        </Button>
      </form>
    </main>
  );
}
```

Tạo `web/src/components/UserLayout.tsx`:

```tsx
import { NavLink, Outlet } from "react-router-dom";
import { useMe } from "../auth/useMe";
import { useLogout } from "../hooks/useLogout";
import { Button, ErrorNote } from "./ui";

const USER_TABS = [
  { to: "/", label: "Hôm nay", end: true },
  { to: "/study", label: "Học", end: false },
  { to: "/review-wrong", label: "Câu sai", end: false },
  { to: "/exams", label: "Đề", end: false },
  { to: "/vocab", label: "Từ vựng", end: false },
  { to: "/stats", label: "Thống kê", end: false },
] as const;

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-14 flex-1 flex-col items-center justify-center px-1 text-xs ${
    isActive ? "font-semibold text-accent underline underline-offset-4" : "text-muted"
  }`;

export default function UserLayout() {
  const me = useMe();
  const logout = useLogout();
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <header className="flex items-center justify-between px-4 pt-4">
        <span className="text-sm text-muted">{me.data?.username}</span>
        <div className="flex items-center gap-3">
          {me.data?.role === "admin" ? (
            <NavLink to="/admin" className="text-sm text-accent underline underline-offset-2">
              Quản trị
            </NavLink>
          ) : null}
          <Button variant="ghost" className="min-h-9 px-1" onClick={() => logout.mutate()}>
            Đăng xuất
          </Button>
        </div>
      </header>
      <ErrorNote error={logout.error} />
      <main className="flex-1 p-4 pb-24">
        <Outlet />
      </main>
      <nav
        aria-label="Điều hướng chính"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto flex max-w-xl">
          {USER_TABS.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.end} className={tabClass}>
              {tab.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
```

Màn `/`: số liệu từ `GET /api/stats`, và bảng theo chủ đề từ `GET /api/study/queue` (mỗi dòng dẫn sang `/study?topic_id=...`):

```tsx
import { useQuery } from "@tanstack/react-query";
import { qk, userApi } from "../../api/endpoints";
import { Card, ErrorNote, LinkButton, PageTitle, Spinner } from "../../components/ui";
import { groupByTopic } from "../../lib/queue";

export default function Today() {
  const stats = useQuery({ queryKey: qk.stats, queryFn: userApi.stats });
  // Only counted per topic here; the Study screen fetches its own queue.
  const queue = useQuery({
    queryKey: qk.queue({ limit: 100, view: "today" }),
    queryFn: () => userApi.queue({ limit: 100 }),
  });
  if (stats.isPending) return <Spinner />;
  if (stats.isError) return <ErrorNote error={stats.error} />;
  const data = stats.data;
  const remaining = data.due_today + data.new_remaining;
  const topics = queue.data ? groupByTopic(queue.data) : [];

  return (
    <div className="grid gap-4">
      <PageTitle>Hôm nay</PageTitle>
      <Card className="grid gap-3">
        <p className="text-sm text-muted">Chuỗi ngày học liên tiếp</p>
        <p className="font-display text-5xl font-semibold" data-testid="streak">
          {data.streak_days}
          <span className="ml-2 text-lg font-normal text-muted">ngày</span>
        </p>
      </Card>
      <Card className="grid gap-3">
        <dl className="grid grid-cols-2 gap-3">
          <div>
            <dt className="text-sm text-muted">Đến hạn</dt>
            <dd className="text-3xl font-semibold" data-testid="due-today">
              {data.due_today}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Thẻ mới còn lại</dt>
            <dd className="text-3xl font-semibold">{data.new_remaining}</dd>
          </div>
        </dl>
        {remaining > 0 ? (
          <LinkButton to="/study">Bắt đầu ôn ({remaining})</LinkButton>
        ) : (
          <p className="text-muted">Bạn đã ôn xong hôm nay.</p>
        )}
      </Card>
      {topics.length > 0 ? (
        <Card className="grid gap-2">
          <h2 className="font-semibold">Hàng đợi theo chủ đề</h2>
          <ul className="grid gap-1">
            {topics.map((topic) => (
              <li key={topic.topic_id}>
                <LinkButton
                  to={`/study?topic_id=${topic.topic_id}`}
                  variant="secondary"
                  className="w-full justify-between"
                >
                  <span>{topic.topic_name}</span>
                  <span className="text-muted">
                    {topic.due} đến hạn · {topic.fresh} mới
                  </span>
                </LinkButton>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
```

- [ ] **Bước 3: Chạy typecheck, build và test**

```bash
cd web && npm run typecheck && npm run build && npx vitest run
```

Kỳ vọng: typecheck im lặng, build xanh, test xanh:

```
✓ built in 317ms
 Test Files  10 passed (10)
      Tests  43 passed (43)
```

- [ ] **Bước 4: Kiểm bằng trình duyệt trên API thật của plan 1 (tùy chọn, cần DB)**

Bước này không chạy trong lần viết plan. Nếu muốn thấy màn đăng nhập trước khi plan 2 xong, dựng `api` như plan 1 rồi chạy dev server đúng origin:

```bash
export QUIZZ_APP_ORIGIN=http://127.0.0.1:8088 QUIZZ_COOKIE_SECURE=false
cd web && npm run dev -- --host 127.0.0.1 --port 8088 --strictPort
```

Kỳ vọng: mở `http://127.0.0.1:8088/study` khi chưa đăng nhập thì về `/login`; đăng nhập sai hiện "Sai tên đăng nhập hoặc mật khẩu."; đăng nhập đúng quay lại `/study`; nút Đăng xuất đưa về `/login`. Phần redirect và thông báo sai mật khẩu đã thấy đúng khi thử với API của plan 1; màn `/` cần plan 2 nên chưa thấy số liệu.

- [ ] **Bước 5: Commit**

```bash
git add web/src/routes.tsx \
  web/src/main.tsx \
  web/src/queryClient.ts \
  web/src/hooks/useOnline.ts \
  web/src/hooks/useLogout.ts \
  web/src/components/ui.tsx \
  web/src/components/OfflineBanner.tsx \
  web/src/components/OfflineScreen.tsx \
  web/src/auth/useMe.ts \
  web/src/auth/guards.tsx \
  web/src/pages/Login.tsx \
  web/src/components/UserLayout.tsx \
  web/src/pages/user/Today.tsx
git commit -m "feat(web): app shell, auth gate, layouts and the Today screen"
```

---

### Task 5: Học: thẻ lật, bốn mức chấm, phím 1-4, đọc to, ôn câu sai, từ vựng, thống kê

**Files:**
- Create: `web/src/hooks/useSpeech.ts`, `web/src/components/SpeakButton.tsx`, `web/src/components/GradeButtons.tsx`, `web/src/components/StudyCard.tsx`, `web/src/components/StudySession.tsx`, `web/src/pages/user/Study.tsx`, `web/src/pages/user/ReviewWrong.tsx`, `web/src/pages/user/Vocab.tsx`, `web/src/pages/user/Stats.tsx`
- Modify: `web/src/routes.tsx`

**Interfaces:**
- Consumes: `userApi.answer` (Task 2); `GRADE_OPTIONS`, `gradeForKey`, `gradeForQuestion`, `orderForDisplay`, `summaryText`, `summarizeQueue`, `pickEnglishVoice` (Task 3); `Button`, `Card`, `Field`, `inputClass`, `LinkButton` (Task 4).
- Produces: `useSpeech() -> {canSpeak, speak}`; `SpeakButton`, `GradeButtons`, `StudyCard`, `StudySession`; các màn `Study`, `ReviewWrong`, `Vocab`, `Stats`.

- [ ] **Bước 1: Thêm route của các màn mới, để `tsc` chỉ ra file còn thiếu**

Thay `web/src/routes.tsx` bằng:

```tsx
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { RequireAuth } from "./auth/guards";
import { Spinner } from "./components/ui";

// Each screen and each layout is its own lazy chunk, so the user area never
// downloads admin code. The guards stay static: they are tiny and run first.
const Login = lazy(() => import("./pages/Login"));
const UserLayout = lazy(() => import("./components/UserLayout"));
const Today = lazy(() => import("./pages/user/Today"));
const Study = lazy(() => import("./pages/user/Study"));
const ReviewWrong = lazy(() => import("./pages/user/ReviewWrong"));
const Vocab = lazy(() => import("./pages/user/Vocab"));
const Stats = lazy(() => import("./pages/user/Stats"));

const page = (element: ReactNode) => <Suspense fallback={<Spinner />}>{element}</Suspense>;

const userRoutes: RouteObject[] = [
  { path: "/", element: page(<Today />) },
  { path: "/study", element: page(<Study />) },
  { path: "/review-wrong", element: page(<ReviewWrong />) },
  { path: "/vocab", element: page(<Vocab />) },
  { path: "/stats", element: page(<Stats />) },
];

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">Không tìm thấy trang</h1>
      <a href="/" className="text-accent underline">
        Về trang chủ
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: "/login", element: page(<Login />) },
  {
    element: <RequireAuth />,
    children: [{ element: page(<UserLayout />), children: userRoutes }],
  },
  { path: "*", element: page(<NotFound />) },
]);
```

```bash
cd web && npm run typecheck
```

Kỳ vọng: đỏ, chưa có module:

```
src/routes.tsx(11,33): error TS2307: Cannot find module './pages/user/Study' or its corresponding type declarations.
src/routes.tsx(12,39): error TS2307: Cannot find module './pages/user/ReviewWrong' or its corresponding type declarations.
src/routes.tsx(13,33): error TS2307: Cannot find module './pages/user/Vocab' or its corresponding type declarations.
  ...
```

- [ ] **Bước 2: Viết các file**

`voiceschanged` là bắt buộc: Chrome trả danh sách giọng rỗng ở lần đầu. `voice` là `null` thì nút Nghe không render:

```ts
import { useCallback, useEffect, useState } from "react";
import { pickEnglishVoice } from "../lib/speech";

const supported = typeof window !== "undefined" && "speechSynthesis" in window;

/**
 * `voice` is null until the browser has loaded voices (Chrome fires
 * `voiceschanged` late) and stays null when no English voice exists; callers
 * hide the speak button in both cases.
 */
export function useSpeech() {
  const [voice, setVoice] = useState<SpeechSynthesisVoice | null>(null);

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const refresh = () => setVoice(pickEnglishVoice(synth.getVoices()));
    refresh();
    synth.addEventListener("voiceschanged", refresh);
    return () => {
      synth.removeEventListener("voiceschanged", refresh);
      synth.cancel();
    };
  }, []);

  const speak = useCallback(
    (text: string) => {
      if (!supported || !voice) return;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    },
    [voice],
  );

  return { canSpeak: voice !== null, speak };
}
```

Tạo `web/src/components/SpeakButton.tsx`:

```tsx
import { useSpeech } from "../hooks/useSpeech";
import { Button } from "./ui";

export function SpeakButton({ text }: { text: string }) {
  const { canSpeak, speak } = useSpeech();
  if (!canSpeak) return null;
  return (
    <Button variant="secondary" onClick={() => speak(text)} aria-label={`Nghe phát âm: ${text}`}>
      Nghe
    </Button>
  );
}
```

Bốn nút lớn, phím 1-4, và bỏ qua phím khi đang gõ trong ô nhập. `aria-keyshortcuts` khai báo phím cho trình đọc màn hình:

```tsx
import { useEffect } from "react";
import type { Grade } from "../api/types";
import { GRADE_OPTIONS, gradeForKey } from "../lib/grades";

interface Props {
  onGrade: (grade: Grade) => void;
  disabled?: boolean;
}

export function GradeButtons({ onGrade, disabled = false }: Props) {
  useEffect(() => {
    if (disabled) return;
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const grade = gradeForKey(event.key);
      if (grade) onGrade(grade);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onGrade, disabled]);

  return (
    <div role="group" aria-label="Chấm mức nhớ" className="grid grid-cols-4 gap-2">
      {GRADE_OPTIONS.map((option) => (
        <button
          key={option.grade}
          type="button"
          disabled={disabled}
          onClick={() => onGrade(option.grade)}
          aria-keyshortcuts={option.key}
          className={`min-h-16 rounded-2xl px-1 text-lg font-semibold disabled:opacity-50 ${option.tone}`}
        >
          {option.label}
          <span aria-hidden="true" className="block text-xs font-normal opacity-80">
            {option.key}
          </span>
        </button>
      ))}
    </div>
  );
}
```

Phần lõi của màn học. Thẻ lật dùng `aria-expanded` + `aria-controls`; đáp án là nhóm nút `aria-pressed` (không dùng `role="radio"` vì trình đọc sẽ đòi điều hướng bằng phím mũi tên, sai với mô hình ở đây). Câu hỏi chỉ chấm `good`/`again` theo kết quả:

```tsx
import { useEffect, useRef, useState } from "react";
import type { Grade, QueueCard } from "../api/types";
import { gradeForQuestion } from "../lib/grades";
import { GradeButtons } from "./GradeButtons";
import { SpeakButton } from "./SpeakButton";
import { Button } from "./ui";

interface Props {
  card: QueueCard;
  /** Parent sets `busy` while the answer is posted; the card ignores input then. */
  busy: boolean;
  onGrade: (grade: Grade) => void;
}

function text(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function list(content: Record<string, unknown>, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Flip card (flashcard, vocab). Tap or Enter/Space reveals; then four grades. */
function FlipCard({ card, busy, onGrade }: Props) {
  const [revealed, setRevealed] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const content = card.content;
  const isVocab = card.kind === "vocab";

  const front = isVocab ? text(content, "word") : text(content, "front");
  const examples = list(content, "examples");

  useEffect(() => {
    toggle.current?.focus();
  }, []);

  return (
    <div className="grid gap-4">
      <button
        ref={toggle}
        type="button"
        onClick={() => setRevealed((value) => !value)}
        aria-expanded={revealed}
        aria-controls="card-back"
        className="min-h-64 rounded-card border border-line bg-surface p-6 text-left"
      >
        <span className="text-sm text-muted">
          {card.topic_name} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <span className="mt-4 block font-display text-3xl font-semibold">{front}</span>
        {isVocab ? (
          <span className="mt-2 block text-muted">
            {text(content, "part_of_speech")} {text(content, "ipa")}
          </span>
        ) : null}
        <span className="mt-6 block text-sm text-muted">
          {revealed ? "Chạm để ẩn đáp án" : "Chạm để lật thẻ"}
        </span>
      </button>

      {isVocab ? <SpeakButton text={front} /> : null}

      <div id="card-back" role="region" aria-label="Mặt sau của thẻ" hidden={!revealed}>
        {revealed ? (
          <div className="flip-in rounded-card border border-line bg-accent-soft p-5">
            <p className="text-xl">{isVocab ? text(content, "meaning") : text(content, "back")}</p>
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

      {revealed ? (
        <GradeButtons onGrade={onGrade} disabled={busy} />
      ) : (
        <Button onClick={() => setRevealed(true)}>Hiện đáp án</Button>
      )}
    </div>
  );
}

/** Question card: choose an option, see the answer, then grade good or again. */
function QuestionCard({ card, busy, onGrade }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const content = card.content;
  const options = list(content, "options");
  const answer = text(content, "answer");
  const explanation = text(content, "explanation");
  const revealed = picked !== null;
  const correct = picked === answer;
  const firstOption = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstOption.current?.focus();
  }, []);

  return (
    <div className="grid gap-4">
      <div className="rounded-card border border-line bg-surface p-5">
        <span className="text-sm text-muted">
          {card.topic_name} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <p id="question-prompt" className="mt-3 font-display text-2xl font-semibold">
          {text(content, "prompt")}
        </p>
      </div>

      <div role="group" aria-labelledby="question-prompt" className="grid gap-2">
        {options.map((option, index) => {
          const isAnswer = revealed && option === answer;
          const isWrongPick = revealed && option === picked && !correct;
          return (
            <button
              key={option}
              ref={index === 0 ? firstOption : undefined}
              type="button"
              aria-pressed={picked === option}
              disabled={revealed}
              onClick={() => setPicked(option)}
              className={`min-h-14 rounded-2xl border-2 px-4 py-3 text-left disabled:opacity-100 ${
                isAnswer
                  ? "border-ok bg-surface"
                  : isWrongPick
                    ? "border-danger bg-surface"
                    : "border-line bg-surface"
              }`}
            >
              {option}
              {isAnswer ? <span className="ml-2 text-ok">(đáp án đúng)</span> : null}
              {isWrongPick ? <span className="ml-2 text-danger">(bạn chọn)</span> : null}
            </button>
          );
        })}
      </div>

      {revealed ? (
        <div className="grid gap-3">
          <p role="status" className={correct ? "font-semibold text-ok" : "font-semibold text-danger"}>
            {correct ? "Đúng" : "Chưa đúng"}
          </p>
          {explanation ? <p className="text-muted">{explanation}</p> : null}
          <Button disabled={busy} onClick={() => onGrade(gradeForQuestion(correct))}>
            Tiếp tục
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function StudyCard(props: Props) {
  // key resets local state (revealed / picked) for every new card.
  return props.card.kind === "question" ? (
    <QuestionCard key={props.card.item_id} {...props} />
  ) : (
    <FlipCard key={props.card.item_id} {...props} />
  );
}
```

Đi hết danh sách thẻ đã chốt lúc mở màn, mỗi thẻ một lần `POST /api/review/answer`. Xong thì xóa cache thống kê và hàng đợi:

```tsx
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { qk, userApi } from "../api/endpoints";
import type { Grade, QueueCard, ReviewSource } from "../api/types";
import { StudyCard } from "./StudyCard";
import { Card, ErrorNote, LinkButton } from "./ui";

interface Props {
  cards: readonly QueueCard[];
  source: ReviewSource;
  doneText: string;
}

/** Walks a fixed list of cards. One POST /api/review/answer per card. */
export function StudySession({ cards, source, doneText }: Props) {
  const client = useQueryClient();
  const [index, setIndex] = useState(0);
  const [graded, setGraded] = useState(0);

  const answer = useMutation({
    mutationFn: (vars: { itemId: number; grade: Grade }) =>
      userApi.answer({ item_id: vars.itemId, grade: vars.grade, source }),
    onSuccess: () => {
      setGraded((count) => count + 1);
      setIndex((current) => current + 1);
    },
  });

  const card = cards[index];
  if (!card) {
    return (
      <Card className="grid gap-4 text-center">
        <p className="font-display text-2xl font-semibold">{doneText}</p>
        <p className="text-muted">Đã chấm {graded} thẻ trong lượt này.</p>
        <LinkButton
          to="/"
          onClick={() => {
            void client.invalidateQueries({ queryKey: qk.stats });
            void client.invalidateQueries({ queryKey: ["queue"] });
            void client.invalidateQueries({ queryKey: qk.wrong });
          }}
        >
          Về trang hôm nay
        </LinkButton>
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted" aria-live="polite">
        Thẻ {index + 1}/{cards.length}
      </p>
      <StudyCard
        card={card}
        busy={answer.isPending}
        onGrade={(grade) => answer.mutate({ itemId: card.item_id, grade })}
      />
      <ErrorNote error={answer.error} />
    </div>
  );
}
```

Hàng đợi lấy một lần cho mỗi lượt (`staleTime: Infinity`) vì refetch giữa chừng sẽ xáo lại thẻ mới. Bộ lọc chủ đề/level ghi vào URL nên chia sẻ được link:

```tsx
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { StudySession } from "../../components/StudySession";
import { Card, ErrorNote, Field, LinkButton, PageTitle, Spinner, inputClass } from "../../components/ui";
import { LEVELS } from "../../lib/levels";
import { orderForDisplay, summarizeQueue, summaryText } from "../../lib/queue";

const BATCH = 30;

export default function Study() {
  // Filters live in the URL, so a link like /study?topic_id=3&level=easy works.
  const [params, setParams] = useSearchParams();
  const topicId = Number(params.get("topic_id")) || undefined;
  const level = LEVELS.find((value) => value === params.get("level"));
  // The queue is fetched once per visit and filter: refetching mid-session would reshuffle new cards.
  const [visit] = useState(() => Date.now());

  const topics = useQuery({ queryKey: qk.topics, queryFn: userApi.topics });
  const query = { limit: BATCH, topic_id: topicId, level };
  const queue = useQuery({
    queryKey: qk.queue({ ...query, visit }),
    queryFn: () => userApi.queue(query),
    staleTime: Infinity,
    gcTime: 0,
  });

  const setFilter = (key: "topic_id" | "level", value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const cards = queue.data ? orderForDisplay(queue.data) : [];

  return (
    <div className="grid gap-4">
      <PageTitle>Học</PageTitle>
      <div className="grid grid-cols-2 gap-3" role="search" aria-label="Lọc thẻ">
        <Field label="Chủ đề">
          <select
            className={inputClass}
            value={topicId ?? ""}
            onChange={(event) => setFilter("topic_id", event.target.value)}
          >
            <option value="">Tất cả</option>
            {topics.data?.map((topic) => (
              <option key={topic.id} value={topic.id}>
                {topic.name} ({topic.published_items})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Level">
          <select
            className={inputClass}
            value={level ?? ""}
            onChange={(event) => setFilter("level", event.target.value)}
          >
            <option value="">Tất cả</option>
            {LEVELS.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </Field>
      </div>

      {queue.isPending ? <Spinner /> : null}
      <ErrorNote error={queue.error} />
      {queue.data ? (
        <>
          <p className="text-muted">{summaryText(summarizeQueue(cards))}</p>
          {cards.length === 0 ? (
            <Card className="grid gap-3">
              <p>Không có thẻ nào cần ôn lúc này.</p>
              <LinkButton to="/" variant="secondary">
                Về trang hôm nay
              </LinkButton>
            </Card>
          ) : (
            <StudySession
              key={`${topicId ?? ""}:${level ?? ""}`}
              cards={cards}
              source="study"
              doneText="Xong lượt ôn"
            />
          )}
        </>
      ) : null}
    </div>
  );
}
```

Tạo `web/src/pages/user/ReviewWrong.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { qk, userApi } from "../../api/endpoints";
import { StudySession } from "../../components/StudySession";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

export default function ReviewWrong() {
  const [visit] = useState(() => Date.now());
  const wrong = useQuery({
    queryKey: [...qk.wrong, visit],
    queryFn: () => userApi.wrong(30),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (wrong.isPending) return <Spinner />;
  if (wrong.isError) return <ErrorNote error={wrong.error} />;

  return (
    <div className="grid gap-4">
      <PageTitle>Ôn câu sai</PageTitle>
      {wrong.data.length === 0 ? (
        <Card>Chưa có câu sai nào đến hạn. Câu sai xuất hiện lại sau 10 phút.</Card>
      ) : (
        <StudySession cards={wrong.data} source="wrong_queue" doneText="Xong lượt ôn câu sai" />
      )}
    </div>
  );
}
```

Không có endpoint danh sách từ vựng: màn này lọc `kind == "vocab"` từ hàng đợi hôm nay (tối đa 100 thẻ, đúng giới hạn của `limit`):

```tsx
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { qk, userApi } from "../../api/endpoints";
import { SpeakButton } from "../../components/SpeakButton";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

interface VocabContent {
  word?: string;
  part_of_speech?: string;
  meaning?: string;
  ipa?: string;
  examples?: string[];
}

/** The API has no vocab endpoint: this lists vocab cards from the study queue. */
export default function Vocab() {
  const [visit] = useState(() => Date.now());
  const queue = useQuery({
    queryKey: qk.queue({ limit: 100, visit }),
    queryFn: () => userApi.queue({ limit: 100 }),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (queue.isPending) return <Spinner />;
  if (queue.isError) return <ErrorNote error={queue.error} />;

  const words = queue.data.filter((card) => card.kind === "vocab");
  return (
    <div className="grid gap-4">
      <PageTitle>Từ vựng</PageTitle>
      <p className="text-muted">Từ vựng trong hàng đợi ôn hôm nay.</p>
      {words.length === 0 ? <Card>Hôm nay không có từ vựng nào trong hàng đợi.</Card> : null}
      <ul className="grid gap-3">
        {words.map((card) => {
          const content = card.content as VocabContent;
          return (
            <li key={card.item_id}>
              <Card className="grid gap-1">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-display text-xl font-semibold">{content.word}</p>
                    <p className="text-sm text-muted">
                      {content.part_of_speech} {content.ipa}
                    </p>
                  </div>
                  {content.word ? <SpeakButton text={content.word} /> : null}
                </div>
                <p>{content.meaning}</p>
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
```

Tạo `web/src/pages/user/Stats.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { qk, userApi } from "../../api/endpoints";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

export default function Stats() {
  const stats = useQuery({ queryKey: qk.stats, queryFn: userApi.stats });
  if (stats.isPending) return <Spinner />;
  if (stats.isError) return <ErrorNote error={stats.error} />;
  const data = stats.data;
  const rows: [string, string][] = [
    ["Chuỗi ngày liên tiếp", `${data.streak_days} ngày`],
    ["Đã ôn hôm nay", `${data.reviews_today} lượt`],
    ["Đến hạn hôm nay", `${data.due_today} thẻ`],
    ["Thẻ mới còn lại", `${data.new_remaining} thẻ`],
    ["Tỷ lệ đúng 7 ngày", `${Math.round(data.accuracy_7d * 100)}%`],
  ];
  return (
    <div className="grid gap-4">
      <PageTitle>Thống kê</PageTitle>
      <Card>
        <dl className="grid gap-3">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 border-b border-line pb-2 last:border-0">
              <dt className="text-muted">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
```

- [ ] **Bước 3: Chạy typecheck, build và test**

```bash
cd web && npm run typecheck && npm run build && npx vitest run
```

Kỳ vọng: typecheck im lặng, build xanh, test xanh:

```
✓ built in 308ms
 Test Files  10 passed (10)
      Tests  43 passed (43)
```

- [ ] **Bước 4: Commit**

```bash
git add web/src/routes.tsx \
  web/src/hooks/useSpeech.ts \
  web/src/components/SpeakButton.tsx \
  web/src/components/GradeButtons.tsx \
  web/src/components/StudyCard.tsx \
  web/src/components/StudySession.tsx \
  web/src/pages/user/Study.tsx \
  web/src/pages/user/ReviewWrong.tsx \
  web/src/pages/user/Vocab.tsx \
  web/src/pages/user/Stats.tsx
git commit -m "feat(web): study screen with flip cards, four grades, speech and stats"
```

---

### Task 6: Làm đề: lưu từng đáp án, làm tiếp, nộp, xem kết quả

**Files:**
- Create: `web/src/pages/user/Exams.tsx`, `web/src/pages/user/ExamPage.tsx`, `web/src/components/ExamRunner.tsx`
- Modify: `web/src/routes.tsx`

**Interfaces:**
- Consumes: `userApi.exam/startAttempt/saveAnswer/submitAttempt` (Task 2); `answeredCount`, `firstUnanswered`, `formatResult`, `countCorrect` (Task 3).
- Produces: `ExamRunner({title, initial, onLeave})`; các màn `Exams` (danh sách), `ExamPage` (bắt đầu hoặc làm tiếp, rồi nộp).

- [ ] **Bước 1: Thêm route, để `tsc` chỉ ra file còn thiếu**

Thay `web/src/routes.tsx` bằng:

```tsx
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { RequireAuth } from "./auth/guards";
import { Spinner } from "./components/ui";

// Each screen and each layout is its own lazy chunk, so the user area never
// downloads admin code. The guards stay static: they are tiny and run first.
const Login = lazy(() => import("./pages/Login"));
const UserLayout = lazy(() => import("./components/UserLayout"));
const Today = lazy(() => import("./pages/user/Today"));
const Study = lazy(() => import("./pages/user/Study"));
const ReviewWrong = lazy(() => import("./pages/user/ReviewWrong"));
const Vocab = lazy(() => import("./pages/user/Vocab"));
const Stats = lazy(() => import("./pages/user/Stats"));
const Exams = lazy(() => import("./pages/user/Exams"));
const ExamPage = lazy(() => import("./pages/user/ExamPage"));

const page = (element: ReactNode) => <Suspense fallback={<Spinner />}>{element}</Suspense>;

const userRoutes: RouteObject[] = [
  { path: "/", element: page(<Today />) },
  { path: "/study", element: page(<Study />) },
  { path: "/review-wrong", element: page(<ReviewWrong />) },
  { path: "/vocab", element: page(<Vocab />) },
  { path: "/stats", element: page(<Stats />) },
  { path: "/exams", element: page(<Exams />) },
  { path: "/exams/:id", element: page(<ExamPage />) },
];

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">Không tìm thấy trang</h1>
      <a href="/" className="text-accent underline">
        Về trang chủ
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: "/login", element: page(<Login />) },
  {
    element: <RequireAuth />,
    children: [{ element: page(<UserLayout />), children: userRoutes }],
  },
  { path: "*", element: page(<NotFound />) },
]);
```

```bash
cd web && npm run typecheck
```

Kỳ vọng: đỏ, chưa có module:

```
src/routes.tsx(15,33): error TS2307: Cannot find module './pages/user/Exams' or its corresponding type declarations.
src/routes.tsx(16,36): error TS2307: Cannot find module './pages/user/ExamPage' or its corresponding type declarations.
  ...
```

- [ ] **Bước 2: Viết các file**

Tạo `web/src/pages/user/Exams.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

export default function Exams() {
  const exams = useQuery({ queryKey: qk.exams, queryFn: userApi.exams });
  if (exams.isPending) return <Spinner />;
  if (exams.isError) return <ErrorNote error={exams.error} />;
  return (
    <div className="grid gap-4">
      <PageTitle>Đề kiểm tra</PageTitle>
      {exams.data.length === 0 ? <Card>Chưa có đề nào được xuất bản.</Card> : null}
      <ul className="grid gap-3">
        {exams.data.map((exam) => (
          <li key={exam.id}>
            <Link
              to={`/exams/${exam.id}`}
              className="block min-h-14 rounded-card border border-line bg-surface p-4"
            >
              <span className="block font-semibold">{exam.title}</span>
              <span className="text-sm text-muted">{exam.item_count} câu</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

`POST /api/exams/{id}/attempts` trả 201 cho lần mới và 200 cho lần đang dở, nên cùng một nút là "bắt đầu" và "làm tiếp":

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { ExamRunner } from "../../components/ExamRunner";
import { Button, Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

export default function ExamPage() {
  const examId = Number(useParams().id);
  const client = useQueryClient();
  const exam = useQuery({
    queryKey: qk.exam(examId),
    queryFn: () => userApi.exam(examId),
    enabled: Number.isInteger(examId),
  });
  // POST /api/exams/{id}/attempts returns 201 for a new attempt and 200 when
  // an unfinished one exists, so "start" is also "resume".
  const start = useMutation({ mutationFn: () => userApi.startAttempt(examId) });

  if (!Number.isInteger(examId)) return <ErrorNote error={new Error("bad id")} />;
  if (exam.isPending) return <Spinner />;
  if (exam.isError) return <ErrorNote error={exam.error} />;

  if (start.data) {
    return (
      <ExamRunner
        key={start.data.id}
        title={exam.data.title}
        initial={start.data}
        onLeave={() => {
          void client.invalidateQueries({ queryKey: qk.stats });
          void client.invalidateQueries({ queryKey: qk.wrong });
        }}
      />
    );
  }

  return (
    <div className="grid gap-4">
      <PageTitle>{exam.data.title}</PageTitle>
      <Card className="grid gap-3">
        <p>{exam.data.items.length} câu trắc nghiệm. Không giới hạn thời gian.</p>
        <p className="text-muted">
          Đáp án được lưu ngay khi bạn chọn. Nếu thoát giữa chừng, bấm lại để làm tiếp. Điểm và
          đáp án chỉ hiện sau khi nộp bài.
        </p>
        <Button
          disabled={start.isPending}
          onClick={() => start.mutate()}
        >
          {start.isPending ? "Đang mở…" : "Bắt đầu / làm tiếp"}
        </Button>
        <ErrorNote error={start.error} />
        <Link to="/exams" className="text-accent underline underline-offset-2">
          ← Danh sách đề
        </Link>
      </Card>
    </div>
  );
}
```

Trình làm bài: chọn là `PUT` ngay, lưu lỗi hiện rõ và chặn nút Nộp, đáp án đúng chỉ có sau khi nộp. Trạng thái lưu theo từng câu để không mất lựa chọn nào:

```tsx
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { userApi } from "../api/endpoints";
import { messageFor } from "../api/errors";
import type { Attempt, AttemptItem } from "../api/types";
import { answeredCount, firstUnanswered, formatResult } from "../lib/exam";
import { Button, Card, ErrorNote, LinkButton } from "./ui";

interface Props {
  title: string;
  initial: Attempt;
  onLeave: () => void;
}

type SaveState = "saved" | "saving" | "failed";

/**
 * Runs one attempt. Each choice is PUT immediately; a failed save keeps the
 * choice on screen and is retried by tapping "Lưu lại". Nothing is graded
 * client-side: the server returns `correct`, `answer`, `explanation` on submit.
 */
export function ExamRunner({ title, initial, onLeave }: Props) {
  const [attempt, setAttempt] = useState<Attempt>(initial);
  const [local, setLocal] = useState<Record<number, string>>({});
  const [saveState, setSaveState] = useState<Record<number, SaveState>>({});
  const [index, setIndex] = useState(() => firstUnanswered(initial.items, {}));

  const submitted = attempt.submitted_at !== null;

  const save = useMutation({
    mutationFn: (vars: { itemId: number; answer: string }) =>
      userApi.saveAnswer(attempt.id, vars.itemId, vars.answer),
    onMutate: ({ itemId }) => setSaveState((s) => ({ ...s, [itemId]: "saving" })),
    onSuccess: (_data, { itemId }) => setSaveState((s) => ({ ...s, [itemId]: "saved" })),
    onError: (_error, { itemId }) => setSaveState((s) => ({ ...s, [itemId]: "failed" })),
  });

  const submit = useMutation({
    mutationFn: () => userApi.submitAttempt(attempt.id),
    onSuccess: (graded) => setAttempt(graded),
  });

  if (submitted) {
    return <ExamResult title={title} attempt={attempt} onLeave={onLeave} />;
  }

  const items = attempt.items;
  const item = items[index];
  if (!item) return <ErrorNote error={new Error("empty exam")} />;
  const chosen = local[item.item_id] ?? item.saved_answer ?? null;
  const state = saveState[item.item_id];
  const answered = answeredCount(items, local);
  const anyFailed = Object.values(saveState).includes("failed");
  const last = index === items.length - 1;

  const choose = (option: string) => {
    setLocal((l) => ({ ...l, [item.item_id]: option }));
    save.mutate({ itemId: item.item_id, answer: option });
  };

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="font-display text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted" aria-live="polite">
          Câu {index + 1}/{items.length} · đã trả lời {answered}/{items.length}
        </p>
      </div>

      <Card>
        <p id="exam-prompt" className="font-display text-2xl font-semibold">
          {item.prompt}
        </p>
      </Card>

      <div role="group" aria-labelledby="exam-prompt" className="grid gap-2">
        {item.options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={chosen === option}
            disabled={save.isPending}
            onClick={() => choose(option)}
            className={`min-h-14 rounded-2xl border-2 px-4 py-3 text-left disabled:opacity-100 ${
              chosen === option ? "border-accent bg-accent-soft" : "border-line bg-surface"
            }`}
          >
            {option}
          </button>
        ))}
      </div>

      <p role="status" className="min-h-6 text-sm">
        {state === "saving" ? <span className="text-muted">Đang lưu…</span> : null}
        {state === "saved" ? <span className="text-ok">Đã lưu</span> : null}
        {state === "failed" ? (
          <span className="text-danger">
            Chưa lưu được.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => chosen && save.mutate({ itemId: item.item_id, answer: chosen })}
            >
              Lưu lại
            </button>
          </span>
        ) : null}
      </p>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>
          Câu trước
        </Button>
        <Button variant="secondary" disabled={last} onClick={() => setIndex(index + 1)}>
          Câu sau
        </Button>
      </div>

      <nav aria-label="Chọn câu" className="flex flex-wrap gap-2">
        {items.map((entry, i) => {
          const done = (local[entry.item_id] ?? entry.saved_answer) != null;
          return (
            <button
              key={entry.item_id}
              type="button"
              aria-current={i === index ? "step" : undefined}
              aria-label={`Câu ${i + 1}${done ? ", đã trả lời" : ", chưa trả lời"}`}
              onClick={() => setIndex(i)}
              className={`size-11 rounded-xl border-2 text-sm ${
                i === index ? "border-accent" : "border-line"
              } ${done ? "bg-accent-soft" : "bg-surface"}`}
            >
              {i + 1}
            </button>
          );
        })}
      </nav>

      {last || answered === items.length ? (
        <div className="grid gap-2">
          {answered < items.length ? (
            <p className="text-warn">
              Còn {items.length - answered} câu chưa trả lời. Câu bỏ trống tính là sai.
            </p>
          ) : null}
          {anyFailed ? (
            <p className="text-danger">Có câu chưa lưu được. Lưu lại trước khi nộp.</p>
          ) : null}
          <Button disabled={submit.isPending || anyFailed || save.isPending} onClick={() => submit.mutate()}>
            {submit.isPending ? "Đang nộp…" : "Nộp bài"}
          </Button>
          {submit.error ? (
            <p role="alert" className="text-danger">
              {messageFor(submit.error)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ExamResult({
  title,
  attempt,
  onLeave,
}: {
  title: string;
  attempt: Attempt;
  onLeave: () => void;
}) {
  return (
    <div className="grid gap-4">
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <Card className="grid gap-1">
        <p className="text-sm text-muted">Kết quả</p>
        <p className="text-2xl font-semibold" data-testid="exam-result">
          {formatResult(attempt.items, attempt.score)}
        </p>
        <p className="text-muted">Câu sai sẽ vào mục Ôn câu sai sau 10 phút.</p>
      </Card>
      <ol className="grid gap-3">
        {attempt.items.map((item) => (
          <li key={item.item_id}>
            <ResultItem item={item} />
          </li>
        ))}
      </ol>
      <LinkButton to="/exams" onClick={onLeave}>
        Về danh sách đề
      </LinkButton>
    </div>
  );
}

function ResultItem({ item }: { item: AttemptItem }) {
  const right = item.correct === true;
  return (
    <Card className="grid gap-1">
      <p className="font-semibold">
        {item.position}. {item.prompt}
      </p>
      <p className={right ? "text-ok" : "text-danger"}>
        {right ? "Đúng" : "Sai"} · bạn chọn: {item.saved_answer ?? "(bỏ trống)"}
      </p>
      {!right && item.answer ? <p>Đáp án: {item.answer}</p> : null}
      {item.explanation ? <p className="text-muted">{item.explanation}</p> : null}
    </Card>
  );
}
```

- [ ] **Bước 3: Chạy typecheck, build và test**

```bash
cd web && npm run typecheck && npm run build && npx vitest run
```

Kỳ vọng: typecheck im lặng, build xanh, test xanh:

```
✓ built in 527ms
 Test Files  10 passed (10)
      Tests  43 passed (43)
```

- [ ] **Bước 4: Commit**

```bash
git add web/src/routes.tsx \
  web/src/pages/user/Exams.tsx \
  web/src/pages/user/ExamPage.tsx \
  web/src/components/ExamRunner.tsx
git commit -m "feat(web): exam runner that saves each answer and grades on the server"
```

---

### Task 7: PWA: chỉ precache app shell, `/api` đi mạng, màn offline, nhắc bản mới

**Files:**
- Create: `web/scripts/check-pwa.mjs`, `web/src/pwa/updateStore.ts`, `web/src/pwa/register.ts`, `web/src/components/UpdatePrompt.tsx`
- Modify: `web/vite.config.ts`, `web/package.json`, `web/src/main.tsx`

**Interfaces:**
- Consumes: `vite-plugin-pwa` (đã cài ở Task 1), `OfflineBanner`, `OfflineScreen` (Task 4).
- Produces: plugin `VitePWA` trong `vite.config.ts` (manifest, `registerType: "prompt"`, `NetworkOnly` cho `/api`, `navigateFallbackDenylist` cho `/api/`); `registerServiceWorker()`; `announceUpdate`, `useNeedRefresh`, `reloadForUpdate`; `UpdatePrompt`; `scripts/check-pwa.mjs`.

- [ ] **Bước 1: Viết `check-pwa.mjs`, chạy trên bản build hiện tại (đỏ)**

Script này là cổng chặn của toàn plan: build xong mà `/api` lọt vào precache, hoặc thiếu `sw.js`/manifest, hoặc fallback không loại `/api`, thì `npm run build` thất bại:

```js
// Post-build guard for the PWA contract: the app shell is precached, nothing
// under /api is, and /api is routed NetworkOnly. Run by `npm run build`.
import { existsSync, readFileSync } from "node:fs";

const fail = (message) => {
  console.error(`check-pwa: ${message}`);
  process.exit(1);
};

const dist = new URL("../dist/", import.meta.url);
for (const file of ["index.html", "sw.js", "manifest.webmanifest"]) {
  if (!existsSync(new URL(file, dist))) fail(`dist/${file} is missing`);
}

const sw = readFileSync(new URL("sw.js", dist), "utf8");
const precached = [...sw.matchAll(/url:"([^"]+)"/g)].map((match) => match[1]);

if (!precached.includes("index.html")) fail("index.html is not precached");
if (!precached.some((url) => url.startsWith("assets/") && url.endsWith(".js"))) {
  fail("no JS chunk is precached");
}
const apiEntries = precached.filter((url) => url.includes("api"));
if (apiEntries.length > 0) fail(`/api entries are precached: ${apiEntries.join(", ")}`);
if (!sw.includes("NetworkOnly")) fail("no NetworkOnly route in sw.js");
if (!/denylist:\[\/\^\\\/api\\\/\/\]/.test(sw)) fail("navigation fallback does not deny /api/");

const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", dist), "utf8"));
if (manifest.display !== "standalone") fail("manifest.display must be standalone");
if (!manifest.icons.some((icon) => icon.purpose === "maskable")) fail("no maskable icon");

console.log(`check-pwa: ok (${precached.length} precached files, /api is NetworkOnly)`);
```

```bash
cd web && node scripts/check-pwa.mjs
```

Kỳ vọng: đỏ, vì bản build hiện tại chưa có service worker:

```
check-pwa: dist/sw.js is missing
```

- [ ] **Bước 2: Bật PWA, thêm nhắc cập nhật, thêm `check-pwa` vào `build`**

Tạo `web/vite.config.ts`:

```ts
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      // "prompt": the new service worker waits until the user taps "Tải lại".
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        name: "Quizzes and Flashcards",
        short_name: "Quizz",
        description: "Ôn tập ngắt quãng với thẻ ghi nhớ và câu hỏi.",
        lang: "vi",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#f6f3ec",
        theme_color: "#1d5c47",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // App shell only. Nothing under /api is ever precached or runtime-cached.
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/api/"),
            handler: "NetworkOnly",
          },
        ],
      },
    }),
  ],
  server: {
    // The API only accepts writes whose Origin equals QUIZZ_APP_ORIGIN, so open the
    // dev server on that exact origin: npm run dev -- --host 127.0.0.1 --port 8088 --strictPort
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
```

Sửa `web/package.json` để `build` chạy thêm `check-pwa`:

```diff
--- a/web/package.json
+++ b/web/package.json
@@ -15,5 +15,5 @@
     "typecheck": "tsc --noEmit",
     "test": "vitest run",
-    "build": "tsc --noEmit && vite build",
+    "build": "tsc --noEmit && vite build && node scripts/check-pwa.mjs",
     "preview": "vite preview",
     "e2e": "playwright test"
```

Tạo `web/src/pwa/updateStore.ts`:

```ts
import { useSyncExternalStore } from "react";

let needRefresh = false;
let applyUpdate: (() => void) | null = null;
const listeners = new Set<() => void>();

export function announceUpdate(apply: () => void): void {
  needRefresh = true;
  applyUpdate = apply;
  for (const listener of listeners) listener();
}

export function useNeedRefresh(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => needRefresh,
    () => false,
  );
}

export function reloadForUpdate(): void {
  applyUpdate?.();
}
```

`registerType: "prompt"` nghĩa là bản mới chờ người dùng bấm Tải lại; đăng ký này chỉ chạy ở bản production. Kiểm tra bản mới mỗi giờ vì PWA đã cài có thể mở nhiều ngày:

```ts
import { registerSW } from "virtual:pwa-register";
import { announceUpdate } from "./updateStore";

const HOUR_MS = 60 * 60 * 1000;

/** Registers the service worker in production builds only. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return;
  const update = registerSW({
    onNeedRefresh() {
      announceUpdate(() => void update(true));
    },
    // An installed PWA can stay open for days: look for a new version hourly.
    onRegisteredSW(_url, registration) {
      if (registration) setInterval(() => void registration.update(), HOUR_MS);
    },
  });
}
```

Tạo `web/src/components/UpdatePrompt.tsx`:

```tsx
import { reloadForUpdate, useNeedRefresh } from "../pwa/updateStore";
import { Button } from "./ui";

export function UpdatePrompt() {
  if (!useNeedRefresh()) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-20 z-50 flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-3 shadow-lg md:bottom-4 md:left-auto md:max-w-sm"
    >
      <span>Có bản mới của ứng dụng.</span>
      <Button onClick={reloadForUpdate}>Tải lại</Button>
    </div>
  );
}
```

Sửa `web/src/main.tsx` để đăng ký service worker và hiện nhắc cập nhật:

```diff
--- a/web/src/main.tsx
+++ b/web/src/main.tsx
@@ -5,6 +5,10 @@
 import "./index.css";
 import { OfflineBanner } from "./components/OfflineBanner";
+import { UpdatePrompt } from "./components/UpdatePrompt";
+import { registerServiceWorker } from "./pwa/register";
 import { queryClient } from "./queryClient";
 import { router } from "./routes";
+
+registerServiceWorker();
 
 createRoot(document.getElementById("root")!).render(
@@ -13,4 +17,5 @@
       <OfflineBanner />
       <RouterProvider router={router} />
+      <UpdatePrompt />
     </QueryClientProvider>
   </StrictMode>,
```

- [ ] **Bước 3: Build và kiểm hai chiều**

```bash
cd web && npm run build
```

Kỳ vọng:

```
> tsc --noEmit && vite build && node scripts/check-pwa.mjs
✓ built in 404ms
precache  23 entries (400.42 KiB)
check-pwa: ok (23 precached files, /api is NetworkOnly)
```

Thử chiều ngược (phải đỏ): sửa `dist/sw.js` để thêm một mục `/api/` vào precache rồi chạy lại script, sau đó build lại:

```bash
python3 -c "p='dist/sw.js'; s=open(p).read(); open(p,'w').write(s.replace('url:\"index.html\"','url:\"api/leak\"',1))"
node scripts/check-pwa.mjs
```

Kỳ vọng: đỏ và nêu tên mục sai:

```
check-pwa: index.html is not precached
```

Build lại để trả `dist/` về trạng thái đúng: `check-pwa: ok (23 precached files, /api is NetworkOnly)`.

- [ ] **Bước 4: Commit**

```bash
git add web/scripts/check-pwa.mjs \
  web/vite.config.ts \
  web/package.json \
  web/src/pwa/updateStore.ts \
  web/src/pwa/register.ts \
  web/src/components/UpdatePrompt.tsx \
  web/src/main.tsx
git commit -m "feat(web): PWA that precaches only the app shell and never caches /api"
```

---

### Task 8: Khu admin: layout rộng, tổng quan, tài khoản, chủ đề

**Files:**
- Create: `web/src/components/AdminLayout.tsx`, `web/src/pages/admin/Overview.tsx`, `web/src/pages/admin/Users.tsx`, `web/src/pages/admin/Topics.tsx`
- Modify: `web/src/routes.tsx`

**Interfaces:**
- Consumes: `adminApi.users/createUser/patchUser/topics/createTopic/renameTopic/deleteTopic`, `qk` (Task 2); `RequireAdmin` (Task 4).
- Produces: `AdminLayout` (nav dọc trên màn rộng, cuộn ngang trên điện thoại); các màn `Overview`, `Users`, `Topics`.

- [ ] **Bước 1: Khai báo route admin đầu tiên, để `tsc` chỉ ra file còn thiếu**

Thay `web/src/routes.tsx` bằng:

```tsx
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { RequireAdmin, RequireAuth } from "./auth/guards";
import { Spinner } from "./components/ui";

// Each screen and each layout is its own lazy chunk, so the user area never
// downloads admin code. The guards stay static: they are tiny and run first.
const Login = lazy(() => import("./pages/Login"));
const UserLayout = lazy(() => import("./components/UserLayout"));
const Today = lazy(() => import("./pages/user/Today"));
const Study = lazy(() => import("./pages/user/Study"));
const ReviewWrong = lazy(() => import("./pages/user/ReviewWrong"));
const Vocab = lazy(() => import("./pages/user/Vocab"));
const Stats = lazy(() => import("./pages/user/Stats"));
const Exams = lazy(() => import("./pages/user/Exams"));
const ExamPage = lazy(() => import("./pages/user/ExamPage"));
const AdminLayout = lazy(() => import("./components/AdminLayout"));
const Overview = lazy(() => import("./pages/admin/Overview"));
const AdminTopics = lazy(() => import("./pages/admin/Topics"));
const AdminUsers = lazy(() => import("./pages/admin/Users"));

const page = (element: ReactNode) => <Suspense fallback={<Spinner />}>{element}</Suspense>;

const userRoutes: RouteObject[] = [
  { path: "/", element: page(<Today />) },
  { path: "/study", element: page(<Study />) },
  { path: "/review-wrong", element: page(<ReviewWrong />) },
  { path: "/vocab", element: page(<Vocab />) },
  { path: "/stats", element: page(<Stats />) },
  { path: "/exams", element: page(<Exams />) },
  { path: "/exams/:id", element: page(<ExamPage />) },
];

const adminRoutes: RouteObject[] = [
  { path: "/admin", element: page(<Overview />) },
  { path: "/admin/topics", element: page(<AdminTopics />) },
  { path: "/admin/users", element: page(<AdminUsers />) },
];

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">Không tìm thấy trang</h1>
      <a href="/" className="text-accent underline">
        Về trang chủ
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: "/login", element: page(<Login />) },
  {
    element: <RequireAuth />,
    children: [
      { element: page(<UserLayout />), children: userRoutes },
      {
        element: <RequireAdmin />,
        children: [{ element: page(<AdminLayout />), children: adminRoutes }],
      },
    ],
  },
  { path: "*", element: page(<NotFound />) },
]);
```

```bash
cd web && npm run typecheck
```

Kỳ vọng: đỏ, chưa có module:

```
src/routes.tsx(17,39): error TS2307: Cannot find module './components/AdminLayout' or its corresponding type declarations.
src/routes.tsx(18,36): error TS2307: Cannot find module './pages/admin/Overview' or its corresponding type declarations.
src/routes.tsx(19,39): error TS2307: Cannot find module './pages/admin/Topics' or its corresponding type declarations.
  ...
```

- [ ] **Bước 2: Viết các file**

Tạo `web/src/components/AdminLayout.tsx`:

```tsx
import { NavLink, Outlet } from "react-router-dom";
import { useMe } from "../auth/useMe";
import { useLogout } from "../hooks/useLogout";
import { Button, ErrorNote } from "./ui";

const ADMIN_LINKS = [
  { to: "/admin", label: "Tổng quan", end: true },
  { to: "/admin/sources", label: "Nguồn & sinh", end: false },
  { to: "/admin/drafts", label: "Duyệt nháp", end: false },
  { to: "/admin/items", label: "Item", end: false },
  { to: "/admin/topics", label: "Chủ đề", end: false },
  { to: "/admin/exams", label: "Đề kiểm tra", end: false },
  { to: "/admin/users", label: "Tài khoản", end: false },
] as const;

const sideClass = ({ isActive }: { isActive: boolean }) =>
  `block rounded-xl px-3 py-2 ${isActive ? "bg-accent-soft font-semibold text-fg" : "text-muted"}`;

export default function AdminLayout() {
  const me = useMe();
  const logout = useLogout();
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[14rem_1fr]">
      <aside className="border-b border-line bg-surface p-4 md:border-r md:border-b-0">
        <p className="font-display text-xl font-semibold">Quản trị</p>
        <p className="mb-4 text-sm text-muted">{me.data?.username}</p>
        <nav aria-label="Điều hướng quản trị" className="flex flex-wrap gap-1 md:grid">
          {ADMIN_LINKS.map((link) => (
            <NavLink key={link.to} to={link.to} end={link.end} className={sideClass}>
              {link.label}
            </NavLink>
          ))}
          <NavLink to="/" className={sideClass}>
            ← Khu học
          </NavLink>
        </nav>
        <Button variant="secondary" className="mt-4" onClick={() => logout.mutate()}>
          Đăng xuất
        </Button>
        <ErrorNote error={logout.error} />
      </aside>
      <main className="min-w-0 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}
```

Hai con số cho admin: số nháp chờ duyệt và số job đang chạy. Nó dùng luôn `GET /api/admin/items?status=draft` và `GET /api/admin/jobs`, nên cũng là chỗ phát hiện sớm nếu plan 2 hoặc 3 chưa sẵn sàng:

```tsx
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { adminApi, qk } from "../../api/endpoints";
import { Card, PageTitle } from "../../components/ui";

export default function Overview() {
  const drafts = useQuery({
    queryKey: qk.admin.items({ status: "draft", limit: 200 }),
    queryFn: () => adminApi.items({ status: "draft", limit: 200 }),
  });
  const jobs = useQuery({ queryKey: qk.admin.jobs, queryFn: () => adminApi.jobs({ limit: 20 }) });
  const active = jobs.data?.filter((j) => j.status === "queued" || j.status === "running").length;
  return (
    <div className="grid gap-4">
      <PageTitle>Tổng quan quản trị</PageTitle>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <p className="text-sm text-muted">Nháp chờ duyệt</p>
          <p className="text-4xl font-semibold">{drafts.data ? drafts.data.length : "…"}</p>
          <Link to="/admin/drafts" className="text-accent underline">
            Mở hàng đợi duyệt
          </Link>
        </Card>
        <Card>
          <p className="text-sm text-muted">Job sinh nội dung đang chạy</p>
          <p className="text-4xl font-semibold">{active ?? "…"}</p>
          <Link to="/admin/sources" className="text-accent underline">
            Nguồn và job
          </Link>
        </Card>
      </div>
    </div>
  );
}
```

Bảng tài khoản với tạo mới, khóa/mở, đặt lại mật khẩu và `daily_new_limit`. Mật khẩu mới chỉ gửi khi đã đủ 8 ký tự; không log ra đâu khác:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminUser } from "../../api/types";
import { Button, Card, ErrorNote, Field, PageTitle, Spinner, inputClass } from "../../components/ui";

function UserRow({ user }: { user: AdminUser }) {
  const client = useQueryClient();
  const [password, setPassword] = useState("");
  const [limit, setLimit] = useState(String(user.daily_new_limit));
  const patch = useMutation({
    mutationFn: (body: Parameters<typeof adminApi.patchUser>[1]) => adminApi.patchUser(user.id, body),
    onSuccess: () => {
      setPassword("");
      void client.invalidateQueries({ queryKey: qk.admin.users });
    },
  });
  return (
    <tr className="border-t border-line align-top">
      <td className="p-2 font-medium">{user.username}</td>
      <td className="p-2">{user.role}</td>
      <td className="p-2">{user.is_active ? "Hoạt động" : "Đã khóa"}</td>
      <td className="p-2">
        <div className="flex gap-1">
          <input
            aria-label={`Số thẻ mới mỗi ngày của ${user.username}`}
            className={`${inputClass} w-20`}
            inputMode="numeric"
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
          />
          <Button
            variant="secondary"
            className="min-h-11"
            onClick={() => patch.mutate({ daily_new_limit: Number(limit) })}
          >
            Lưu
          </Button>
        </div>
      </td>
      <td className="p-2">
        <div className="flex gap-1">
          <input
            aria-label={`Mật khẩu mới của ${user.username}`}
            className={inputClass}
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Mật khẩu mới (8-128)"
          />
          <Button
            variant="secondary"
            disabled={password.length < 8}
            onClick={() => patch.mutate({ password })}
          >
            Đặt
          </Button>
        </div>
      </td>
      <td className="p-2">
        <Button
          variant={user.is_active ? "danger" : "primary"}
          onClick={() => patch.mutate({ is_active: !user.is_active })}
        >
          {user.is_active ? "Khóa" : "Mở khóa"}
        </Button>
        <ErrorNote error={patch.error} />
      </td>
    </tr>
  );
}

export default function Users() {
  const client = useQueryClient();
  const users = useQuery({ queryKey: qk.admin.users, queryFn: adminApi.users });
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const create = useMutation({
    mutationFn: () => adminApi.createUser({ username, password, role }),
    onSuccess: () => {
      setUsername("");
      setPassword("");
      void client.invalidateQueries({ queryKey: qk.admin.users });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <div className="grid gap-6">
      <PageTitle>Tài khoản</PageTitle>
      <Card>
        <form onSubmit={submit} className="grid gap-3 md:grid-cols-4 md:items-end" aria-label="Tạo tài khoản">
          <Field label="Tên đăng nhập" hint="3-64 ký tự a-z 0-9 _ . -">
            <input className={inputClass} value={username} onChange={(e) => setUsername(e.target.value)} required />
          </Field>
          <Field label="Mật khẩu" hint="8-128 ký tự">
            <input
              className={inputClass}
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          <Field label="Vai trò">
            <select className={inputClass} value={role} onChange={(e) => setRole(e.target.value as "user" | "admin")}>
              <option value="user">user</option>
              <option value="admin">admin</option>
            </select>
          </Field>
          <Button type="submit" disabled={create.isPending}>
            Tạo
          </Button>
        </form>
        <ErrorNote error={create.error} />
      </Card>
      {users.isPending ? <Spinner /> : null}
      <ErrorNote error={users.error} />
      {users.data ? (
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="p-2">Tên</th>
                <th className="p-2">Vai trò</th>
                <th className="p-2">Trạng thái</th>
                <th className="p-2">Thẻ mới/ngày</th>
                <th className="p-2">Đổi mật khẩu</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {users.data.map((user) => (
                <UserRow key={user.id} user={user} />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
```

Sửa tên tại chỗ và xóa. Xóa chủ đề còn item sẽ trả 409 và hiện nguyên văn lỗi của server, nên admin biết phải dọn item trước:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminTopic } from "../../api/types";
import { Button, Card, ErrorNote, Field, PageTitle, Spinner, inputClass } from "../../components/ui";

function TopicRow({ topic }: { topic: AdminTopic }) {
  const client = useQueryClient();
  const [name, setName] = useState(topic.name);
  const refresh = () => void client.invalidateQueries({ queryKey: qk.admin.topics });
  const rename = useMutation({ mutationFn: () => adminApi.renameTopic(topic.id, name), onSuccess: refresh });
  const remove = useMutation({ mutationFn: () => adminApi.deleteTopic(topic.id), onSuccess: refresh });
  return (
    <tr className="border-t border-line align-top">
      <td className="p-2">
        <input
          aria-label={`Tên chủ đề ${topic.slug}`}
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </td>
      <td className="p-2 text-muted">{topic.slug}</td>
      <td className="p-2">
        <div className="flex gap-2">
          <Button variant="secondary" disabled={name === topic.name || !name.trim()} onClick={() => rename.mutate()}>
            Đổi tên
          </Button>
          <Button variant="danger" onClick={() => remove.mutate()}>
            Xóa
          </Button>
        </div>
        <ErrorNote error={rename.error ?? remove.error} />
      </td>
    </tr>
  );
}

export default function Topics() {
  const client = useQueryClient();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => adminApi.createTopic(name),
    onSuccess: () => {
      setName("");
      void client.invalidateQueries({ queryKey: qk.admin.topics });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <div className="grid max-w-3xl gap-6">
      <PageTitle>Chủ đề</PageTitle>
      <Card>
        <form onSubmit={submit} className="flex items-end gap-3" aria-label="Thêm chủ đề">
          <div className="flex-1">
            <Field label="Tên chủ đề mới">
              <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
          </div>
          <Button type="submit" disabled={create.isPending}>
            Thêm
          </Button>
        </form>
        <ErrorNote error={create.error} />
      </Card>
      {topics.isPending ? <Spinner /> : null}
      <ErrorNote error={topics.error} />
      {topics.data ? (
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="p-2">Tên</th>
                <th className="p-2">Slug</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {topics.data.map((topic) => (
                <TopicRow key={topic.id} topic={topic} />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="text-sm text-muted">Chỉ xóa được chủ đề không còn item.</p>
    </div>
  );
}
```

- [ ] **Bước 3: Chạy typecheck, build và test**

```bash
cd web && npm run typecheck && npm run build && npx vitest run
```

Kỳ vọng: typecheck im lặng, build xanh, test xanh:

```
> tsc --noEmit && vite build && node scripts/check-pwa.mjs
✓ built in 346ms
check-pwa: ok (28 precached files, /api is NetworkOnly)
 Test Files  10 passed (10)
      Tests  43 passed (43)
```

- [ ] **Bước 4: Commit**

```bash
git add web/src/routes.tsx \
  web/src/components/AdminLayout.tsx \
  web/src/pages/admin/Overview.tsx \
  web/src/pages/admin/Users.tsx \
  web/src/pages/admin/Topics.tsx
git commit -m "feat(web): admin shell with overview, accounts and topics"
```

---

### Task 9: Duyệt nội dung: danh sách item, sửa, xuất bản, lưu trữ và hàng đợi nháp

**Files:**
- Create: `web/src/components/ItemViews.tsx`, `web/src/pages/admin/Items.tsx`, `web/src/pages/admin/Drafts.tsx`
- Modify: `web/src/routes.tsx`

**Interfaces:**
- Consumes: `adminApi.items/patchItem/publishItem/archiveItem`, `qk.admin.items`, `qk.admin.itemsAll` (Task 2).
- Produces: `itemTitle(item)`, `ItemPreview`, `ItemEditor`, `ItemRow`; màn `Items` (lọc + phân trang) và `Drafts` (hàng đợi duyệt).

- [ ] **Bước 1: Thêm route, để `tsc` chỉ ra file còn thiếu**

Thay `web/src/routes.tsx` bằng:

```tsx
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { RequireAdmin, RequireAuth } from "./auth/guards";
import { Spinner } from "./components/ui";

// Each screen and each layout is its own lazy chunk, so the user area never
// downloads admin code. The guards stay static: they are tiny and run first.
const Login = lazy(() => import("./pages/Login"));
const UserLayout = lazy(() => import("./components/UserLayout"));
const Today = lazy(() => import("./pages/user/Today"));
const Study = lazy(() => import("./pages/user/Study"));
const ReviewWrong = lazy(() => import("./pages/user/ReviewWrong"));
const Vocab = lazy(() => import("./pages/user/Vocab"));
const Stats = lazy(() => import("./pages/user/Stats"));
const Exams = lazy(() => import("./pages/user/Exams"));
const ExamPage = lazy(() => import("./pages/user/ExamPage"));
const AdminLayout = lazy(() => import("./components/AdminLayout"));
const Overview = lazy(() => import("./pages/admin/Overview"));
const AdminTopics = lazy(() => import("./pages/admin/Topics"));
const AdminUsers = lazy(() => import("./pages/admin/Users"));
const AdminItems = lazy(() => import("./pages/admin/Items"));
const AdminDrafts = lazy(() => import("./pages/admin/Drafts"));

const page = (element: ReactNode) => <Suspense fallback={<Spinner />}>{element}</Suspense>;

const userRoutes: RouteObject[] = [
  { path: "/", element: page(<Today />) },
  { path: "/study", element: page(<Study />) },
  { path: "/review-wrong", element: page(<ReviewWrong />) },
  { path: "/vocab", element: page(<Vocab />) },
  { path: "/stats", element: page(<Stats />) },
  { path: "/exams", element: page(<Exams />) },
  { path: "/exams/:id", element: page(<ExamPage />) },
];

const adminRoutes: RouteObject[] = [
  { path: "/admin", element: page(<Overview />) },
  { path: "/admin/topics", element: page(<AdminTopics />) },
  { path: "/admin/users", element: page(<AdminUsers />) },
  { path: "/admin/items", element: page(<AdminItems />) },
  { path: "/admin/drafts", element: page(<AdminDrafts />) },
];

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">Không tìm thấy trang</h1>
      <a href="/" className="text-accent underline">
        Về trang chủ
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: "/login", element: page(<Login />) },
  {
    element: <RequireAuth />,
    children: [
      { element: page(<UserLayout />), children: userRoutes },
      {
        element: <RequireAdmin />,
        children: [{ element: page(<AdminLayout />), children: adminRoutes }],
      },
    ],
  },
  { path: "*", element: page(<NotFound />) },
]);
```

```bash
cd web && npm run typecheck
```

Kỳ vọng: đỏ, chưa có module:

```
src/routes.tsx(21,38): error TS2307: Cannot find module './pages/admin/Items' or its corresponding type declarations.
src/routes.tsx(22,39): error TS2307: Cannot find module './pages/admin/Drafts' or its corresponding type declarations.
  ...
```

- [ ] **Bước 2: Viết các file**

Phần sửa item giữ nguyên `kind` và `topic_id` (đổi loại là tạo item khác), chỉ sửa `level` và JSON `content`. JSON sai cú pháp bị chặn ở client; JSON đúng cú pháp nhưng sai schema để server trả 422 và hiện thông báo. Sửa `answer` của câu đang nằm trong đề đã publish trả 409, hiện nguyên văn:

```tsx
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../api/endpoints";
import { ApiError, messageFor } from "../api/errors";
import type { AdminItem } from "../api/types";
import { LEVELS, type Level } from "../lib/levels";
import { Button, Field, inputClass } from "./ui";

function str(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

/** One-line human summary of an item's content, by kind. */
export function itemTitle(item: Pick<AdminItem, "kind" | "content">): string {
  const c = item.content as Record<string, unknown>;
  if (item.kind === "vocab") return `${str(c, "word")} (${str(c, "part_of_speech")})`;
  if (item.kind === "question") return str(c, "prompt");
  return str(c, "front");
}

export function ItemPreview({ item }: { item: AdminItem }) {
  const c = item.content as Record<string, unknown>;
  if (item.kind === "question") {
    const options = Array.isArray(c.options) ? (c.options as string[]) : [];
    return (
      <div className="grid gap-1 text-sm">
        <ul className="list-disc pl-5">
          {options.map((option) => (
            <li key={option} className={option === c.answer ? "font-semibold text-ok" : ""}>
              {option}
              {option === c.answer ? " (đáp án)" : ""}
            </li>
          ))}
        </ul>
        {str(c, "explanation") ? <p className="text-muted">{str(c, "explanation")}</p> : null}
      </div>
    );
  }
  if (item.kind === "vocab") {
    return (
      <p className="text-sm">
        {str(c, "ipa")} {str(c, "meaning")}
      </p>
    );
  }
  return <p className="text-sm">{str(c, "back")}</p>;
}

/** Edits level and the raw content JSON; the server validates content by kind. */
export function ItemEditor({ item, onDone }: { item: AdminItem; onDone: () => void }) {
  const client = useQueryClient();
  const [level, setLevel] = useState<Level>(item.level as Level);
  const [text, setText] = useState(() => JSON.stringify(item.content, null, 2));
  const [parseError, setParseError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => {
      const content = JSON.parse(text) as Record<string, unknown>;
      return adminApi.patchItem(item.id, { level, content });
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: qk.admin.itemsAll });
      onDone();
    },
  });

  const submit = () => {
    try {
      JSON.parse(text);
    } catch {
      setParseError("JSON không hợp lệ.");
      return;
    }
    setParseError(null);
    save.mutate();
  };

  const serverError =
    save.error instanceof ApiError ? messageFor(save.error) : save.error ? "Không lưu được." : null;

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <Field label="Level">
        <select className={inputClass} value={level} onChange={(e) => setLevel(e.target.value as Level)}>
          {LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </Field>
      <Field label="Nội dung (JSON)" hint="Loại item không đổi được. Server kiểm tra theo kind.">
        <textarea
          className={`${inputClass} font-mono text-sm`}
          rows={10}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
        />
      </Field>
      {parseError || serverError ? (
        <p role="alert" className="text-danger">
          {parseError ?? serverError}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button onClick={submit} disabled={save.isPending}>
          Lưu
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Hủy
        </Button>
      </div>
    </div>
  );
}

export function ItemRow({
  item,
  topicName,
  actions,
}: {
  item: AdminItem;
  topicName: string;
  actions: ("edit" | "publish" | "archive")[];
}) {
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const refresh = () => void client.invalidateQueries({ queryKey: qk.admin.itemsAll });
  const publish = useMutation({
    mutationFn: () => adminApi.publishItem(item.id),
    onSuccess: refresh,
  });
  const archive = useMutation({
    mutationFn: () => adminApi.archiveItem(item.id),
    onSuccess: refresh,
  });
  const error = publish.error ?? archive.error;

  return (
    <article className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">
          #{item.id} · {item.kind} · {item.level} · {topicName} · {item.status}
        </p>
        <div className="flex gap-2">
          {actions.includes("edit") ? (
            <Button variant="secondary" className="min-h-9" onClick={() => setEditing(!editing)}>
              Sửa
            </Button>
          ) : null}
          {actions.includes("publish") && item.status !== "published" ? (
            <Button className="min-h-9" disabled={publish.isPending} onClick={() => publish.mutate()}>
              Xuất bản
            </Button>
          ) : null}
          {actions.includes("archive") && item.status !== "archived" ? (
            <Button
              variant="danger"
              className="min-h-9"
              disabled={archive.isPending}
              onClick={() => archive.mutate()}
            >
              {item.status === "draft" ? "Bỏ" : "Lưu trữ"}
            </Button>
          ) : null}
        </div>
      </header>
      <p className="font-semibold">{itemTitle(item)}</p>
      <ItemPreview item={item} />
      {error ? (
        <p role="alert" className="text-danger">
          {messageFor(error)}
        </p>
      ) : null}
      {editing ? <ItemEditor item={item} onDone={() => setEditing(false)} /> : null}
    </article>
  );
}
```

Tạo `web/src/pages/admin/Items.tsx`:

```tsx
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import { ItemRow } from "../../components/ItemViews";
import { Button, ErrorNote, PageTitle, Spinner, inputClass } from "../../components/ui";
import { LEVELS } from "../../lib/levels";

const PAGE = 25;

export default function Items() {
  const [status, setStatus] = useState("");
  const [topicId, setTopicId] = useState("");
  const [kind, setKind] = useState("");
  const [level, setLevel] = useState("");
  const [offset, setOffset] = useState(0);

  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const query = {
    status: (status || undefined) as "draft" | "published" | "archived" | undefined,
    topic_id: topicId ? Number(topicId) : undefined,
    kind: (kind || undefined) as "flashcard" | "vocab" | "question" | undefined,
    level: (level || undefined) as "easy" | "medium" | "hard" | "expert" | undefined,
    limit: PAGE,
    offset,
  };
  const items = useQuery({ queryKey: qk.admin.items(query), queryFn: () => adminApi.items(query) });
  const names = new Map(topics.data?.map((t) => [t.id, t.name]));

  const filter = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    setOffset(0);
  };

  return (
    <div className="grid max-w-4xl gap-4">
      <PageTitle>Item</PageTitle>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4" role="search" aria-label="Lọc item">
        <select aria-label="Trạng thái" className={inputClass} value={status} onChange={(e) => filter(setStatus)(e.target.value)}>
          <option value="">Mọi trạng thái</option>
          <option value="draft">draft</option>
          <option value="published">published</option>
          <option value="archived">archived</option>
        </select>
        <select aria-label="Chủ đề" className={inputClass} value={topicId} onChange={(e) => filter(setTopicId)(e.target.value)}>
          <option value="">Mọi chủ đề</option>
          {topics.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select aria-label="Loại" className={inputClass} value={kind} onChange={(e) => filter(setKind)(e.target.value)}>
          <option value="">Mọi loại</option>
          <option value="flashcard">flashcard</option>
          <option value="vocab">vocab</option>
          <option value="question">question</option>
        </select>
        <select aria-label="Level" className={inputClass} value={level} onChange={(e) => filter(setLevel)(e.target.value)}>
          <option value="">Mọi level</option>
          {LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </div>
      {items.isPending ? <Spinner /> : null}
      <ErrorNote error={items.error} />
      {items.data?.length === 0 ? <p className="text-muted">Không có item nào.</p> : null}
      <div className="grid gap-3">
        {items.data?.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            topicName={names.get(item.topic_id) ?? `#${item.topic_id}`}
            actions={["edit", "publish", "archive"]}
          />
        ))}
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
          Trang trước
        </Button>
        <Button variant="secondary" disabled={(items.data?.length ?? 0) < PAGE} onClick={() => setOffset(offset + PAGE)}>
          Trang sau
        </Button>
      </div>
    </div>
  );
}
```

Đây là chốt kiểm soát chất lượng: mọi item AI sinh ra đều là `draft`, và màn này chỉ hiện `status=draft` mới nhất trước (tối đa 50). Không có nút duyệt hàng loạt:

```tsx
import { useQuery } from "@tanstack/react-query";
import { adminApi, qk } from "../../api/endpoints";
import { ItemRow } from "../../components/ItemViews";
import { ErrorNote, PageTitle, Spinner } from "../../components/ui";

const QUERY = { status: "draft", limit: 50 } as const;

/** Approval queue: AI output is always a draft until an admin publishes it. */
export default function Drafts() {
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const drafts = useQuery({
    queryKey: qk.admin.items(QUERY),
    queryFn: () => adminApi.items(QUERY),
  });
  const names = new Map(topics.data?.map((t) => [t.id, t.name]));
  return (
    <div className="grid max-w-4xl gap-4">
      <PageTitle>Duyệt nháp</PageTitle>
      <p className="text-muted">
        Kiểm tra từng mục, nhất là tài chính và toán, rồi xuất bản hoặc bỏ. Đã duyệt thì rời hàng đợi.
      </p>
      {drafts.isPending ? <Spinner /> : null}
      <ErrorNote error={drafts.error} />
      {drafts.data?.length === 0 ? <p>Hàng đợi trống.</p> : null}
      <div className="grid gap-3">
        {drafts.data?.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            topicName={names.get(item.topic_id) ?? `#${item.topic_id}`}
            actions={["edit", "publish", "archive"]}
          />
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Bước 3: Chạy typecheck, build và test**

```bash
cd web && npm run typecheck && npm run build && npx vitest run
```

Kỳ vọng: typecheck im lặng, build xanh, test xanh:

```
> tsc --noEmit && vite build && node scripts/check-pwa.mjs
✓ built in 342ms
check-pwa: ok (32 precached files, /api is NetworkOnly)
 Test Files  10 passed (10)
      Tests  43 passed (43)
```

- [ ] **Bước 4: Commit**

```bash
git add web/src/routes.tsx \
  web/src/components/ItemViews.tsx \
  web/src/pages/admin/Items.tsx \
  web/src/pages/admin/Drafts.tsx
git commit -m "feat(web): admin item list, editor and the draft approval queue"
```

---

### Task 10: Nguồn nội dung và job sinh: dán văn bản, URL, PDF, theo dõi 2 giây

**Files:**
- Create: `web/src/pages/admin/Sources.tsx`
- Modify: `web/src/routes.tsx`

**Interfaces:**
- Consumes: `adminApi.sources/sourceFromText/sourceFromUrl/sourceFromPdf/jobs/createJob/job` (Task 2); `jobRefetchInterval`, `jobsRefetchInterval`, `jobStatusText` (Task 3); `LEVELS` (Task 3).
- Produces: màn `Sources` với ba tab nguồn, form tạo job, `JobWatcher` theo `GET /api/admin/jobs/{id}` mỗi 2 giây, và danh sách job gần đây.

Hai chi tiết của hợp đồng plan 3 quyết định code ở đây: PDF là `multipart/form-data` với đúng một trường tên `file`; và `GET /api/admin/sources` trả `SourceListItem` **không có** `preview`, nên chỉ nguồn vừa tạo mới có bản xem trước.

- [ ] **Bước 1: Thêm route, để `tsc` chỉ ra file còn thiếu**

Thay `web/src/routes.tsx` bằng:

```tsx
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { RequireAdmin, RequireAuth } from "./auth/guards";
import { Spinner } from "./components/ui";

// Each screen and each layout is its own lazy chunk, so the user area never
// downloads admin code. The guards stay static: they are tiny and run first.
const Login = lazy(() => import("./pages/Login"));
const UserLayout = lazy(() => import("./components/UserLayout"));
const Today = lazy(() => import("./pages/user/Today"));
const Study = lazy(() => import("./pages/user/Study"));
const ReviewWrong = lazy(() => import("./pages/user/ReviewWrong"));
const Vocab = lazy(() => import("./pages/user/Vocab"));
const Stats = lazy(() => import("./pages/user/Stats"));
const Exams = lazy(() => import("./pages/user/Exams"));
const ExamPage = lazy(() => import("./pages/user/ExamPage"));
const AdminLayout = lazy(() => import("./components/AdminLayout"));
const Overview = lazy(() => import("./pages/admin/Overview"));
const AdminTopics = lazy(() => import("./pages/admin/Topics"));
const AdminUsers = lazy(() => import("./pages/admin/Users"));
const AdminItems = lazy(() => import("./pages/admin/Items"));
const AdminDrafts = lazy(() => import("./pages/admin/Drafts"));
const AdminSources = lazy(() => import("./pages/admin/Sources"));

const page = (element: ReactNode) => <Suspense fallback={<Spinner />}>{element}</Suspense>;

const userRoutes: RouteObject[] = [
  { path: "/", element: page(<Today />) },
  { path: "/study", element: page(<Study />) },
  { path: "/review-wrong", element: page(<ReviewWrong />) },
  { path: "/vocab", element: page(<Vocab />) },
  { path: "/stats", element: page(<Stats />) },
  { path: "/exams", element: page(<Exams />) },
  { path: "/exams/:id", element: page(<ExamPage />) },
];

const adminRoutes: RouteObject[] = [
  { path: "/admin", element: page(<Overview />) },
  { path: "/admin/topics", element: page(<AdminTopics />) },
  { path: "/admin/users", element: page(<AdminUsers />) },
  { path: "/admin/items", element: page(<AdminItems />) },
  { path: "/admin/drafts", element: page(<AdminDrafts />) },
  { path: "/admin/sources", element: page(<AdminSources />) },
];

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">Không tìm thấy trang</h1>
      <a href="/" className="text-accent underline">
        Về trang chủ
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: "/login", element: page(<Login />) },
  {
    element: <RequireAuth />,
    children: [
      { element: page(<UserLayout />), children: userRoutes },
      {
        element: <RequireAdmin />,
        children: [{ element: page(<AdminLayout />), children: adminRoutes }],
      },
    ],
  },
  { path: "*", element: page(<NotFound />) },
]);
```

```bash
cd web && npm run typecheck
```

Kỳ vọng: đỏ, chưa có module:

```
src/routes.tsx(23,40): error TS2307: Cannot find module './pages/admin/Sources' or its corresponding type declarations.
  ...
```

- [ ] **Bước 2: Viết các file**

`FormData` do trình duyệt tự đặt boundary, nên wrapper không được gắn `Content-Type`. `JobWatcher` dừng poll khi job xong hoặc lỗi, rồi xóa cache danh sách job và item để màn nháp thấy kết quả mới. Tổng số item mỗi job bị chặn ở 50 ngay trên form:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { Source } from "../../api/types";

/** What the job form needs from a source. `preview` only exists right after creation. */
interface PickedSource {
  id: number;
  chars: number;
  preview?: string;
}
import { Button, Card, ErrorNote, Field, PageTitle, inputClass } from "../../components/ui";
import { LEVELS, type Level } from "../../lib/levels";
import { jobRefetchInterval, jobStatusText, jobsRefetchInterval } from "../../lib/jobs";

type Mode = "text" | "url" | "pdf";

function SourceForm({ onCreated }: { onCreated: (source: Source) => void }) {
  const client = useQueryClient();
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const create = useMutation({
    mutationFn: () => {
      if (mode === "text") return adminApi.sourceFromText(text);
      if (mode === "url") return adminApi.sourceFromUrl(url);
      if (!file) throw new Error("no file");
      return adminApi.sourceFromPdf(file);
    },
    onSuccess: (source) => {
      void client.invalidateQueries({ queryKey: qk.admin.sources });
      onCreated(source);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };

  const ready = mode === "text" ? text.trim() !== "" : mode === "url" ? url.trim() !== "" : file !== null;

  return (
    <Card>
      <form onSubmit={submit} className="grid gap-3" aria-label="Tạo nguồn">
        <div role="tablist" aria-label="Loại nguồn" className="flex gap-2">
          {(["text", "url", "pdf"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`min-h-11 rounded-xl border-2 px-4 ${mode === m ? "border-accent bg-accent-soft" : "border-line"}`}
            >
              {m === "text" ? "Dán văn bản" : m === "url" ? "URL" : "Tải PDF"}
            </button>
          ))}
        </div>
        {mode === "text" ? (
          <Field label="Văn bản nguồn" hint="Tối đa 200.000 ký tự.">
            <textarea className={inputClass} rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
        ) : null}
        {mode === "url" ? (
          <Field label="URL" hint="Chỉ http/https. Server từ chối địa chỉ nội bộ.">
            <input className={inputClass} type="url" value={url} onChange={(e) => setUrl(e.target.value)} />
          </Field>
        ) : null}
        {mode === "pdf" ? (
          <Field label="Tệp PDF" hint="Tối đa 20 MB, cần có lớp văn bản (không OCR).">
            <input
              className={inputClass}
              type="file"
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </Field>
        ) : null}
        <Button type="submit" disabled={!ready || create.isPending}>
          {create.isPending ? "Đang trích xuất…" : "Tạo nguồn"}
        </Button>
        <ErrorNote error={create.error} />
      </form>
    </Card>
  );
}

function JobForm({ source, onCreated }: { source: PickedSource; onCreated: (jobId: number) => void }) {
  const client = useQueryClient();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [topicId, setTopicId] = useState("");
  const [kind, setKind] = useState<"flashcard" | "vocab" | "question">("question");
  const [counts, setCounts] = useState<Record<Level, string>>({ easy: "5", medium: "5", hard: "0", expert: "0" });

  const levels = LEVELS.map((level) => ({ level, count: Number(counts[level]) })).filter(
    (row) => Number.isInteger(row.count) && row.count > 0,
  );
  const total = levels.reduce((sum, row) => sum + row.count, 0);

  const create = useMutation({
    mutationFn: () =>
      adminApi.createJob({
        source_id: source.id,
        topic_id: Number(topicId),
        params: { kind, levels },
      }),
    onSuccess: (job) => {
      void client.invalidateQueries({ queryKey: qk.admin.jobs });
      onCreated(job.id);
    },
  });

  return (
    <Card className="grid gap-3">
      <p className="font-semibold">
        Sinh nội dung từ nguồn #{source.id} ({source.chars} ký tự)
      </p>
      {source.preview ? <p className="rounded-xl bg-accent-soft p-3 text-sm">{source.preview}</p> : null}
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Chủ đề">
          <select className={inputClass} value={topicId} onChange={(e) => setTopicId(e.target.value)}>
            <option value="">Chọn chủ đề</option>
            {topics.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Loại nội dung">
          <select className={inputClass} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="question">question</option>
            <option value="flashcard">flashcard</option>
            <option value="vocab">vocab</option>
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {LEVELS.map((level) => (
          <Field key={level} label={`Số ${level}`}>
            <input
              className={inputClass}
              inputMode="numeric"
              value={counts[level]}
              onChange={(e) => setCounts({ ...counts, [level]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      <p className="text-sm text-muted">Tổng {total} item (tối đa 50 mỗi job). Kết quả vào hàng đợi nháp.</p>
      <Button disabled={!topicId || total === 0 || total > 50 || create.isPending} onClick={() => create.mutate()}>
        Tạo job
      </Button>
      <ErrorNote error={create.error} />
    </Card>
  );
}

/** Follows the job just created with GET /api/admin/jobs/{id}, every 2 s until it settles. */
function JobWatcher({ id }: { id: number }) {
  const client = useQueryClient();
  const job = useQuery({
    queryKey: ["admin", "job", id],
    queryFn: () => adminApi.job(id),
    refetchInterval: (query) => jobRefetchInterval(query.state.data),
    staleTime: 0,
  });
  const status = job.data?.status;
  // A finished job means new drafts and a changed job list.
  useEffect(() => {
    if (status === "succeeded" || status === "failed") {
      void client.invalidateQueries({ queryKey: qk.admin.jobs });
      void client.invalidateQueries({ queryKey: qk.admin.itemsAll });
    }
  }, [status, client]);
  return (
    <Card className="grid gap-1" aria-live="polite">
      <p className="font-semibold">Job #{id}</p>
      <ErrorNote error={job.error} />
      <p role="status" data-testid="job-status">
        {job.data ? jobStatusText(job.data) : "Đang tải…"}
      </p>
    </Card>
  );
}

function Jobs() {
  const jobs = useQuery({
    queryKey: qk.admin.jobs,
    queryFn: () => adminApi.jobs({ limit: 20 }),
    refetchInterval: (query) => jobsRefetchInterval(query.state.data),
    staleTime: 0,
  });
  return (
    <Card className="grid gap-2">
      <p className="font-semibold">Job gần đây</p>
      <ErrorNote error={jobs.error} />
      {jobs.data?.length === 0 ? <p className="text-muted">Chưa có job.</p> : null}
      <ul className="grid gap-2">
        {jobs.data?.map((job) => (
          <li key={job.id} className="flex flex-wrap justify-between gap-2 border-b border-line pb-2 text-sm last:border-0">
            <span>
              #{job.id} · nguồn #{job.source_id} · chủ đề #{job.topic_id}
            </span>
            <span role="status">{jobStatusText(job)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function Sources() {
  const sources = useQuery({ queryKey: qk.admin.sources, queryFn: adminApi.sources });
  const [selected, setSelected] = useState<PickedSource | null>(null);
  const [watching, setWatching] = useState<number | null>(null);
  return (
    <div className="grid max-w-4xl gap-4">
      <PageTitle>Nguồn và sinh nội dung</PageTitle>
      <SourceForm onCreated={setSelected} />
      {selected ? <JobForm key={selected.id} source={selected} onCreated={setWatching} /> : null}
      {watching !== null ? <JobWatcher key={watching} id={watching} /> : null}
      <Jobs />
      <Card className="grid gap-2">
        <p className="font-semibold">Nguồn đã tạo</p>
        <ErrorNote error={sources.error} />
        <ul className="grid gap-2">
          {sources.data?.map((source) => (
            <li key={source.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="truncate">
                #{source.id} · {source.kind} · {source.chars} ký tự {source.url ? `· ${source.url}` : ""}
              </span>
              <Button variant="secondary" className="min-h-9" onClick={() => setSelected(source)}>
                Sinh từ nguồn này
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
```

- [ ] **Bước 3: Chạy typecheck, build và test**

```bash
cd web && npm run typecheck && npm run build && npx vitest run
```

Kỳ vọng: typecheck im lặng, build xanh, test xanh:

```
> tsc --noEmit && vite build && node scripts/check-pwa.mjs
✓ built in 356ms
check-pwa: ok (33 precached files, /api is NetworkOnly)
 Test Files  10 passed (10)
      Tests  43 passed (43)
```

- [ ] **Bước 4: Commit**

```bash
git add web/src/routes.tsx \
  web/src/pages/admin/Sources.tsx
git commit -m "feat(web): admin sources (text, URL, PDF) and generation job polling"
```

---

### Task 11: Dựng đề: tổng trực tiếp, thiếu câu, đổi từng câu, xuất bản

**Files:**
- Create: `web/src/components/ExamBuilder.tsx`, `web/src/pages/admin/Exams.tsx`
- Modify: `web/src/routes.tsx`

**Interfaces:**
- Consumes: `adminApi.previewExam/createExam/patchExam/publishExam/archiveExam/deleteExam/getExam`, `qk.admin.exams` (Task 2); `totalsOf`, `duplicateKeys`, `rowsAreValid`, `shortagesFromPreview` (Task 3); `itemTitle` (Task 9).
- Produces: `ExamBuilder({onCreated})`; màn `admin/Exams` (builder + danh sách đề, xem câu, xuất bản, lưu trữ, xóa nháp).

Một điểm phải xử lý đúng: `POST /api/admin/exams` tự bốc lại câu ngẫu nhiên từ `build_config`, nên danh sách đã xem trước (và đã đổi tay) không chắc trùng. Sau khi tạo, nếu khác thì `PATCH /api/admin/exams/{id} {item_ids}` để áp đúng danh sách admin đã duyệt, trước khi xuất bản.

- [ ] **Bước 1: Thêm route cuối, để `tsc` chỉ ra file còn thiếu**

Thay `web/src/routes.tsx` bằng (đây là bản cuối cùng, đủ bảy route admin):

```tsx
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { RequireAdmin, RequireAuth } from "./auth/guards";
import { Spinner } from "./components/ui";

// Each screen and each layout is its own lazy chunk, so the user area never
// downloads admin code. The guards stay static: they are tiny and run first.
const Login = lazy(() => import("./pages/Login"));
const UserLayout = lazy(() => import("./components/UserLayout"));
const Today = lazy(() => import("./pages/user/Today"));
const Study = lazy(() => import("./pages/user/Study"));
const ReviewWrong = lazy(() => import("./pages/user/ReviewWrong"));
const Vocab = lazy(() => import("./pages/user/Vocab"));
const Stats = lazy(() => import("./pages/user/Stats"));
const Exams = lazy(() => import("./pages/user/Exams"));
const ExamPage = lazy(() => import("./pages/user/ExamPage"));
const AdminLayout = lazy(() => import("./components/AdminLayout"));
const Overview = lazy(() => import("./pages/admin/Overview"));
const AdminTopics = lazy(() => import("./pages/admin/Topics"));
const AdminUsers = lazy(() => import("./pages/admin/Users"));
const AdminItems = lazy(() => import("./pages/admin/Items"));
const AdminDrafts = lazy(() => import("./pages/admin/Drafts"));
const AdminSources = lazy(() => import("./pages/admin/Sources"));
const AdminExams = lazy(() => import("./pages/admin/Exams"));

const page = (element: ReactNode) => <Suspense fallback={<Spinner />}>{element}</Suspense>;

const userRoutes: RouteObject[] = [
  { path: "/", element: page(<Today />) },
  { path: "/study", element: page(<Study />) },
  { path: "/review-wrong", element: page(<ReviewWrong />) },
  { path: "/vocab", element: page(<Vocab />) },
  { path: "/stats", element: page(<Stats />) },
  { path: "/exams", element: page(<Exams />) },
  { path: "/exams/:id", element: page(<ExamPage />) },
];

const adminRoutes: RouteObject[] = [
  { path: "/admin", element: page(<Overview />) },
  { path: "/admin/topics", element: page(<AdminTopics />) },
  { path: "/admin/users", element: page(<AdminUsers />) },
  { path: "/admin/items", element: page(<AdminItems />) },
  { path: "/admin/drafts", element: page(<AdminDrafts />) },
  { path: "/admin/sources", element: page(<AdminSources />) },
  { path: "/admin/exams", element: page(<AdminExams />) },
];

function NotFound() {
  return (
    <main className="grid min-h-dvh place-content-center gap-2 p-6 text-center">
      <h1 className="font-display text-2xl font-semibold">Không tìm thấy trang</h1>
      <a href="/" className="text-accent underline">
        Về trang chủ
      </a>
    </main>
  );
}

export const router = createBrowserRouter([
  { path: "/login", element: page(<Login />) },
  {
    element: <RequireAuth />,
    children: [
      { element: page(<UserLayout />), children: userRoutes },
      {
        element: <RequireAdmin />,
        children: [{ element: page(<AdminLayout />), children: adminRoutes }],
      },
    ],
  },
  { path: "*", element: page(<NotFound />) },
]);
```

```bash
cd web && npm run typecheck
```

Kỳ vọng: đỏ, chưa có module:

```
src/routes.tsx(24,38): error TS2307: Cannot find module './pages/admin/Exams' or its corresponding type declarations.
  ...
```

- [ ] **Bước 2: Viết các file**

Builder: tổng theo level và chủ đề tính ngay khi gõ; mỗi dòng thiếu câu hiện đúng số thiếu và nút tạo bị khóa; "Đổi câu" chỉ lấy câu đã publish cùng chủ đề và level, chưa có trong danh sách. Không có đường nào tự bù từ nơi khác:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../api/endpoints";
import { messageFor, shortagesOf } from "../api/errors";
import type { AdminExamDetail, AdminItem, ExamPreview } from "../api/types";
import {
  duplicateKeys,
  rowsAreValid,
  shortagesFromPreview,
  totalsOf,
  type BuildRow,
} from "../lib/examBuilder";
import { LEVELS, type Level } from "../lib/levels";
import { itemTitle } from "./ItemViews";
import { Button, Card, ErrorNote, Field, inputClass } from "./ui";

/** Rows shown as strings so a half-typed count never becomes NaN in state. */
interface Row {
  key: number;
  topic_id: string;
  level: Level;
  count: string;
}

function toBuildRows(rows: readonly Row[]): BuildRow[] {
  return rows.map((row) => ({
    topic_id: Number(row.topic_id),
    level: row.level,
    count: row.count.trim() === "" ? 0 : Number(row.count),
  }));
}

let nextKey = 1;
const newRow = (): Row => ({ key: nextKey++, topic_id: "", level: "easy", count: "5" });

export function ExamBuilder({ onCreated }: { onCreated: (exam: AdminExamDetail) => void }) {
  const client = useQueryClient();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const topicName = (id: number) => topics.data?.find((t) => t.id === id)?.name ?? `#${id}`;

  const [title, setTitle] = useState("");
  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  const [preferWeak, setPreferWeak] = useState(false);
  // `picked` is the working item list once a preview exists; replacing one question edits it.
  const [preview, setPreview] = useState<ExamPreview | null>(null);
  const [picked, setPicked] = useState<AdminItem[]>([]);

  const build = toBuildRows(rows);
  const complete = rows.every((row) => row.topic_id !== "");
  const valid = complete && rowsAreValid(build);
  const totals = totalsOf(build);
  const dups = duplicateKeys(build);
  const request = { build_config: build, prefer_weak: preferWeak };

  const previewMutation = useMutation({
    mutationFn: () => adminApi.previewExam(request),
    onSuccess: (data) => {
      setPreview(data);
      setPicked(data.items);
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const exam = await adminApi.createExam({ title, ...request });
      const ids = picked.map((item) => item.id);
      const same = exam.items.length === ids.length && exam.items.every((item, i) => item.id === ids[i]);
      // The server re-drew the questions on create; apply the admin's previewed list.
      return same ? exam : adminApi.patchExam(exam.id, { item_ids: ids });
    },
    onSuccess: (exam) => {
      void client.invalidateQueries({ queryKey: qk.admin.exams });
      onCreated(exam);
    },
  });

  const replace = useMutation({
    mutationFn: async (item: AdminItem) => {
      // Same topic + level, not already picked. A draw bigger than the pool shows every candidate.
      const rowLevel = item.level as Level;
      const pool = await adminApi.items({
        status: "published",
        kind: "question",
        topic_id: item.topic_id,
        level: rowLevel,
        limit: 200,
      });
      const used = new Set(picked.map((p) => p.id));
      const candidates = pool.filter((p) => !used.has(p.id));
      if (candidates.length === 0) throw new Error("none");
      const choice = candidates[Math.floor(Math.random() * candidates.length)]!;
      return { old: item.id, choice };
    },
    onSuccess: ({ old, choice }) =>
      setPicked((current) => current.map((p) => (p.id === old ? choice : p))),
  });

  const patchRow = (key: number, patch: Partial<Row>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    setPreview(null);
    setPicked([]);
  };

  const shortages = preview ? shortagesFromPreview(preview.lines) : [];
  const createShortages = shortagesOf(create.error);
  const blocked = shortages.length > 0 || createShortages.length > 0;

  return (
    <Card className="grid gap-4">
      <Field label="Tiêu đề đề kiểm tra">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-muted">
            <tr>
              <th className="p-1">Chủ đề</th>
              <th className="p-1">Level</th>
              <th className="p-1">Số câu</th>
              <th className="p-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <td className="p-1">
                  <select
                    aria-label="Chủ đề của dòng"
                    className={inputClass}
                    value={row.topic_id}
                    onChange={(e) => patchRow(row.key, { topic_id: e.target.value })}
                  >
                    <option value="">Chọn chủ đề</option>
                    {topics.data?.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-1">
                  <select
                    aria-label="Level của dòng"
                    className={inputClass}
                    value={row.level}
                    onChange={(e) => patchRow(row.key, { level: e.target.value as Level })}
                  >
                    {LEVELS.map((l) => (
                      <option key={l}>{l}</option>
                    ))}
                  </select>
                </td>
                <td className="p-1">
                  <input
                    aria-label="Số câu của dòng"
                    className={`${inputClass} w-24`}
                    inputMode="numeric"
                    value={row.count}
                    onChange={(e) => patchRow(row.key, { count: e.target.value })}
                  />
                </td>
                <td className="p-1">
                  <Button
                    variant="ghost"
                    disabled={rows.length === 1}
                    onClick={() => {
                      setRows(rows.filter((r) => r.key !== row.key));
                      setPreview(null);
                      setPicked([]);
                    }}
                  >
                    Xóa dòng
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <Button
          variant="secondary"
          disabled={rows.length >= 50}
          onClick={() => setRows([...rows, newRow()])}
        >
          Thêm dòng
        </Button>
      </div>

      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          className="size-5"
          checked={preferWeak}
          onChange={(e) => {
            setPreferWeak(e.target.checked);
            setPreview(null);
            setPicked([]);
          }}
        />
        Ưu tiên câu hay sai (theo tỷ lệ sai toàn hệ thống)
      </label>

      <section aria-label="Tổng số câu" className="rounded-xl bg-accent-soft p-3 text-sm" data-testid="totals">
        <p className="font-semibold">Tổng: {totals.total} câu</p>
        <p>
          Theo level:{" "}
          {LEVELS.map((l) => `${l} ${totals.byLevel[l]}`).join(" · ")}
        </p>
        <p>
          Theo chủ đề:{" "}
          {Object.entries(totals.byTopic)
            .filter(([id]) => Number(id) > 0)
            .map(([id, n]) => `${topicName(Number(id))} ${n}`)
            .join(" · ") || "—"}
        </p>
        {dups.length > 0 ? (
          <p role="alert" className="text-danger">
            Mỗi cặp chủ đề và level chỉ được xuất hiện một lần.
          </p>
        ) : null}
      </section>

      <div className="flex flex-wrap gap-2">
        <Button disabled={!valid || previewMutation.isPending} onClick={() => previewMutation.mutate()}>
          {previewMutation.isPending ? "Đang bốc câu…" : "Xem trước"}
        </Button>
      </div>
      <ErrorNote error={previewMutation.error} />

      {shortages.length > 0 ? (
        <div role="alert" className="rounded-xl border border-danger p-3 text-danger">
          <p className="font-semibold">Không đủ câu đã xuất bản. Hệ thống không bù từ level hay chủ đề khác.</p>
          <ul className="list-disc pl-5">
            {shortages.map((s) => (
              <li key={`${s.topic_id}:${s.level}`}>
                {topicName(s.topic_id)} · {s.level}: thiếu {s.missing} câu
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {preview ? (
        <div className="grid gap-2">
          <p className="font-semibold">Bản xem trước: {picked.length} câu</p>
          <ol className="grid gap-2">
            {picked.map((item, index) => (
              <li key={item.id} className="flex items-start justify-between gap-2 rounded-xl border border-line p-3">
                <span>
                  <span className="text-sm text-muted">
                    {index + 1}. {topicName(item.topic_id)} · {item.level}
                  </span>
                  <span className="block">{itemTitle(item)}</span>
                </span>
                <Button
                  variant="secondary"
                  className="min-h-9 shrink-0"
                  disabled={replace.isPending}
                  onClick={() => replace.mutate(item)}
                >
                  Đổi câu
                </Button>
              </li>
            ))}
          </ol>
          {replace.error ? (
            <p role="alert" className="text-danger">
              Không còn câu nào khác cùng chủ đề và level để thay.
            </p>
          ) : null}
        </div>
      ) : null}

      {createShortages.length > 0 ? (
        <div role="alert" className="rounded-xl border border-danger p-3 text-danger">
          <p className="font-semibold">Server báo thiếu câu:</p>
          <ul className="list-disc pl-5">
            {createShortages.map((s) => (
              <li key={`${s.topic_id}:${s.level}`}>
                {topicName(s.topic_id)} · {s.level}: cần {s.requested}, có {s.available}, thiếu {s.missing}
              </li>
            ))}
          </ul>
        </div>
      ) : create.error ? (
        <p role="alert" className="text-danger">
          {messageFor(create.error)}
        </p>
      ) : null}

      <Button
        disabled={
          !preview ||
          blocked ||
          picked.length === 0 ||
          title.trim() === "" ||
          title.length > 200 ||
          create.isPending
        }
        onClick={() => create.mutate()}
      >
        {create.isPending ? "Đang tạo…" : "Tạo đề nháp"}
      </Button>
    </Card>
  );
}
```

Danh sách đề kèm xem câu, xuất bản (khóa danh sách), lưu trữ và xóa nháp:

```tsx
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminExamSummary } from "../../api/types";
import { ExamBuilder } from "../../components/ExamBuilder";
import { itemTitle } from "../../components/ItemViews";
import { Button, Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

function ExamRow({ exam }: { exam: AdminExamSummary }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const refresh = () => void client.invalidateQueries({ queryKey: qk.admin.exams });
  const detail = useQuery({
    queryKey: ["admin", "exam", exam.id],
    queryFn: () => adminApi.getExam(exam.id),
    enabled: open,
  });
  const publish = useMutation({ mutationFn: () => adminApi.publishExam(exam.id), onSuccess: refresh });
  const archive = useMutation({ mutationFn: () => adminApi.archiveExam(exam.id), onSuccess: refresh });
  const remove = useMutation({ mutationFn: () => adminApi.deleteExam(exam.id), onSuccess: refresh });
  const error = publish.error ?? archive.error ?? remove.error;
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-semibold">{exam.title}</span>
          <span className="ml-2 text-sm text-muted">
            {exam.status} · {exam.item_count} câu
          </span>
        </span>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" className="min-h-9" onClick={() => setOpen(!open)}>
            {open ? "Ẩn" : "Xem câu"}
          </Button>
          {exam.status === "draft" ? (
            <>
              <Button className="min-h-9" disabled={publish.isPending} onClick={() => publish.mutate()}>
                Xuất bản (khóa danh sách)
              </Button>
              <Button variant="danger" className="min-h-9" onClick={() => remove.mutate()}>
                Xóa
              </Button>
            </>
          ) : null}
          {exam.status !== "archived" ? (
            <Button variant="secondary" className="min-h-9" onClick={() => archive.mutate()}>
              Lưu trữ
            </Button>
          ) : null}
        </div>
      </div>
      <ErrorNote error={error} />
      {open && detail.data ? (
        <ol className="list-decimal pl-5 text-sm">
          {detail.data.items.map((item) => (
            <li key={item.id}>
              {item.level} · {itemTitle(item)}
            </li>
          ))}
        </ol>
      ) : null}
    </li>
  );
}

export default function Exams() {
  const exams = useQuery({ queryKey: qk.admin.exams, queryFn: adminApi.exams });
  const [created, setCreated] = useState<string | null>(null);
  return (
    <div className="grid max-w-4xl gap-6">
      <PageTitle>Đề kiểm tra</PageTitle>
      {created ? (
        <p role="status" className="rounded-xl bg-accent-soft p-3">
          Đã tạo đề nháp "{created}". Xuất bản ở danh sách bên dưới để người dùng làm được.
        </p>
      ) : null}
      <ExamBuilder onCreated={(exam) => setCreated(exam.title)} />
      <Card className="grid gap-3">
        <p className="font-semibold">Danh sách đề</p>
        {exams.isPending ? <Spinner /> : null}
        <ErrorNote error={exams.error} />
        <ul className="grid gap-3">
          {exams.data?.map((exam) => (
            <ExamRow key={exam.id} exam={exam} />
          ))}
        </ul>
      </Card>
    </div>
  );
}
```

- [ ] **Bước 3: Chạy typecheck, build và test**

```bash
cd web && npm run typecheck && npm run build && npx vitest run
```

Kỳ vọng: typecheck im lặng, build xanh, test xanh:

```
> tsc --noEmit && vite build && node scripts/check-pwa.mjs
✓ built in 455ms
check-pwa: ok (34 precached files, /api is NetworkOnly)
 Test Files  10 passed (10)
      Tests  43 passed (43)
```

- [ ] **Bước 4: Commit**

```bash
git add web/src/routes.tsx \
  web/src/components/ExamBuilder.tsx \
  web/src/pages/admin/Exams.tsx
git commit -m "feat(web): admin exam builder with live totals, shortages and per-question replacement"
```

---

### Task 12: Container `web`, nginx host, service trong compose, smoke bằng nginx thật

**Files:**
- Create: `web/Dockerfile`, `web/.dockerignore`, `web/nginx.conf`, `deploy/smoke/nginx.conf`, `deploy/smoke/edge.sh`, `deploy/smoke/run-e2e.sh`
- Modify: `deploy/docker-compose.yml`, `deploy/nginx/quizz-api.conf`, `docs/architecture/deploy.md`

**Interfaces:**
- Consumes: `web/dist`, `web/nginx.conf`, các script ở `web/scripts/`; file `deploy/nginx/quizz-api.conf` (plan 1, plan 3 không đổi); compose của plan 3 (`api` và `worker` cùng image `quizz-backend`, `FORWARDED_ALLOW_IPS` bắt buộc).
- Produces: image `web`; service `web` publish `127.0.0.1:8080`; location `/` cho SPA trong nginx host; `deploy/smoke/edge.sh` + `run-e2e.sh`; mục "Giao diện web" trong `docs/architecture/deploy.md`.

Service `web` là **peer thứ ba** trên mạng compose, nên `FORWARDED_ALLOW_IPS` từ plan 3 (đã là `${FORWARDED_ALLOW_IPS:?...}`, không còn `*`) không được nới lại. Bước 1 kiểm đúng điều đó trước khi thêm gì.

- [ ] **Bước 1: Kiểm `FORWARDED_ALLOW_IPS` vẫn bắt buộc**

```bash
cd deploy
grep -n 'FORWARDED_ALLOW_IPS' docker-compose.yml .env.example
```

Kỳ vọng: compose dùng `${FORWARDED_ALLOW_IPS:?...}` (không có `:-*`) và `.env.example` để trống kèm cách đọc gateway. Nếu thấy `:-*`, dừng lại và làm bước đó của plan 3 trước.

- [ ] **Bước 2: Viết Dockerfile, `nginx.conf`, `.dockerignore`**

Hai tầng. Tầng build cài đúng theo `package-lock.json` rồi chạy `vite build` và `check-pwa`; tầng chạy chỉ có nginx và file tĩnh, không có Node, không có `node_modules`:

```dockerfile
# syntax=docker/dockerfile:1
FROM node:24.22.2-alpine AS build
WORKDIR /app

# Dependencies first so source edits do not invalidate this layer.
COPY package.json package-lock.json ./
RUN npm ci

COPY index.html tsconfig.json vite.config.ts ./
COPY public ./public
COPY scripts ./scripts
COPY src ./src
# check-pwa fails the image build if /api ever ends up precached.
RUN npx vite build && node scripts/check-pwa.mjs

FROM nginx:1.29.8-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
```

Tạo `web/.dockerignore`:

```
node_modules
dist
e2e
test-results
playwright-report
*.log
```

Container này sở hữu `try_files` và toàn bộ `Cache-Control`. Khối `/api/` trả 502 JSON: nếu thiếu nó, fallback SPA sẽ trả `index.html` với status 200 cho một lời gọi API bị định tuyến nhầm, và lỗi trở nên khó hiểu:

```nginx
# Static SPA served inside the `web` container. The host nginx proxies `/` here
# and `/api/` to the `api` container. This file owns the cache policy of the
# container; the host config restates it for index.html, sw.js, the manifest and
# /assets/ and drops this header first (proxy_hide_header), so the browser
# always sees exactly one Cache-Control.
server {
    listen 80;
    server_name _;
    root /usr/share/nginx/html;
    index index.html;

    gzip on;
    gzip_min_length 1024;
    gzip_types text/css application/javascript application/json application/manifest+json image/svg+xml;

    # Hashed build output: the file name changes with the content.
    location /assets/ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        try_files $uri =404;
    }

    # Must always be revalidated or a stale shell/worker traps users on an old version.
    location = /index.html {
        add_header Cache-Control "no-cache" always;
    }
    location = /sw.js {
        add_header Cache-Control "no-cache" always;
    }
    location = /manifest.webmanifest {
        default_type application/manifest+json;
        add_header Cache-Control "no-cache" always;
    }

    location /icons/ {
        add_header Cache-Control "public, max-age=86400" always;
        try_files $uri =404;
    }

    # workbox runtime next to sw.js: the file name carries a content hash.
    location ~ ^/workbox-[0-9a-f]+\.js$ {
        add_header Cache-Control "public, max-age=31536000, immutable" always;
    }

    # /api is never served from here. Without this block the SPA fallback below
    # would answer a mis-routed API call with index.html and status 200.
    # The exact URI needs its own location: `location /api/` does not match it.
    location = /api {
        default_type application/json;
        add_header Cache-Control "no-store" always;
        return 502 '{"detail":"API is not routed to this server"}';
    }

    location /api/ {
        default_type application/json;
        add_header Cache-Control "no-store" always;
        return 502 '{"detail":"API is not routed to this server"}';
    }

    # Client-side routes fall back to the shell.
    location / {
        add_header Cache-Control "no-cache" always;
        try_files $uri /index.html;
    }
}
```

- [ ] **Bước 3: Thêm service `web` vào compose**

Thêm service `web` ngay trước khối `volumes:` (sau `api`; nếu plan 3 đã thêm `worker` thì đặt sau `worker`, thứ tự service không quan trọng):

```yaml
  web:
    build: ../web
    restart: unless-stopped
    healthcheck:
      test: ["CMD-SHELL", "wget -q -O /dev/null http://127.0.0.1/index.html"]
      interval: 10s
      timeout: 3s
      retries: 5
    ports:
      # Loopback only: the host nginx is the single public entry point.
      - "127.0.0.1:8080:80"
```

- [ ] **Bước 4: Cập nhật nginx host**

Sửa chú thích đầu file `deploy/nginx/quizz-api.conf` (nội dung location `/api/` giữ nguyên; `client_max_body_size 25m` và `proxy_read_timeout 120s` đã đủ cho upload):

Thay đoạn:

```nginx
# server{} context of the quizz.thangtm.io.vn server block (TLS is configured
# there, not here). The api container publishes 127.0.0.1:8000 only.
```

bằng:

```nginx
# server{} context of the quizz.thangtm.io.vn server block (TLS is configured
# there, not here). The api container publishes 127.0.0.1:8000 and the web
# container 127.0.0.1:8080, both loopback only.
```

Thêm vào **cuối** `deploy/nginx/quizz-api.conf` (server block đã có `proxy_set_header` chung ở trên, các location mới thừa hưởng):

```nginx
# The SPA is served by the `web` container (127.0.0.1:8080), which does the
# try_files fallback to index.html for client-side routes. The cache policy is
# stated here too: proxy_hide_header drops the container's own header so the
# browser gets exactly one Cache-Control.
location = /index.html {
    proxy_pass http://127.0.0.1:8080;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "no-cache" always;
}
location = /sw.js {
    proxy_pass http://127.0.0.1:8080;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "no-cache" always;
}
location = /manifest.webmanifest {
    proxy_pass http://127.0.0.1:8080;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "no-cache" always;
}
# Hashed build output: the file name changes whenever the content does.
location /assets/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_hide_header Cache-Control;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
}
location / {
    proxy_pass http://127.0.0.1:8080;
}
```

- [ ] **Bước 5: Script smoke dùng nginx thật**

File này dựng một nginx đứng thay nginx host với đúng `quizz-api.conf`, nên kiểm được cache và định tuyến bằng nginx 1.29 thật. Nó tự khai zone `quizz_login` tốc độ cao hơn production để một lượt test không bị 429:

```nginx
# Stand-in for the host nginx, used only by edge.sh. It serves the real
# deploy/nginx/quizz-api.conf on one origin, so the Origin check passes.
events {}
http {
    include /etc/nginx/mime.types;
    # Same zone name that quizz-api.conf refers to, but a rate a test run cannot
    # reach. The production limit (10r/m) lives in quizz-limit.conf.
    limit_req_zone $binary_remote_addr zone=quizz_login:10m rate=600r/m;
    server {
        listen 127.0.0.1:8088;
        include /etc/nginx/quizz-api.conf;
    }
}
```

Dựng/dọn container edge. Dùng `--network host` nên chỉ chạy trên Docker Engine của Linux:

```bash
#!/usr/bin/env bash
# Stand-in for the host nginx: serves deploy/nginx/quizz-api.conf on
# http://127.0.0.1:8088 (one origin for the SPA and /api, so the Origin check
# passes). Linux + Docker Engine only: it uses --network host.
#   deploy/smoke/edge.sh up | down
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
name=quizz-smoke-edge

case "${1:-}" in
  up)
    docker rm -f "$name" >/dev/null 2>&1 || true
    docker run -d --name "$name" --network host \
      -v "$here/nginx.conf:/etc/nginx/nginx.conf:ro" \
      -v "$here/../nginx/quizz-api.conf:/etc/nginx/quizz-api.conf:ro" \
      nginx:1.29.8-alpine >/dev/null
    docker exec "$name" nginx -t
    ;;
  down)
    docker rm -f "$name" >/dev/null 2>&1 || true
    ;;
  *)
    echo "usage: $0 up|down" >&2
    exit 2
    ;;
esac
```

Chạy toàn bộ smoke test trên stack. Script dựng edge, chạy Playwright với `E2E_BASE_URL` trỏ vào edge, rồi dọn edge kể cả khi test lỗi:

```bash
#!/usr/bin/env bash
# Playwright smoke run against the compose stack. Needs the stack up and migrated:
#   deploy/.env : QUIZZ_APP_ORIGIN=http://127.0.0.1:8088  QUIZZ_COOKIE_SECURE=false
#   environment : E2E_ADMIN_USER and E2E_ADMIN_PASSWORD (an existing admin account)
# Extra arguments go to `playwright test`, e.g.  deploy/smoke/run-e2e.sh e2e/study.spec.ts
set -euo pipefail
: "${E2E_ADMIN_USER:?set E2E_ADMIN_USER}"
: "${E2E_ADMIN_PASSWORD:?set E2E_ADMIN_PASSWORD}"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
trap '"$here/edge.sh" down' EXIT
"$here/edge.sh" up

cd "$here/../../web"
E2E_BASE_URL=http://127.0.0.1:8088 npx playwright test "$@"
```

- [ ] **Bước 6: Tài liệu**

Thêm vào cuối `docs/architecture/deploy.md`:

````markdown
## Giao diện web (container `web`)

`web` là image hai tầng: `node:24.22.2-alpine` cài phụ thuộc và chạy `vite build`, rồi `nginx:1.29.8-alpine` chỉ phục vụ file tĩnh. Cổng publish là `127.0.0.1:8080`; nginx trên host là cửa công khai duy nhất.

```bash
cd deploy
docker compose build web
docker compose up -d web
docker compose ps web          # healthy
curl -sI http://127.0.0.1:8080/ | grep -i cache-control   # no-cache
```

Chính sách cache nằm ở `web/nginx.conf` và được nhắc lại ở `deploy/nginx/quizz-api.conf` (kèm `proxy_hide_header` để mỗi response chỉ có một `Cache-Control`):

| Đường dẫn | `Cache-Control` |
|---|---|
| `/`, mọi route phía client, `/index.html` | `no-cache` |
| `/sw.js`, `/manifest.webmanifest` | `no-cache` |
| `/assets/*` (tên có băm) | `public, max-age=31536000, immutable` |
| `/icons/*` | `public, max-age=86400` |

`web` không giữ bí mật nào và không nhận biến môi trường, nên image build ra không phụ thuộc `deploy/.env`. Thêm container này nghĩa là mạng compose có thêm một peer: `FORWARDED_ALLOW_IPS` của `api` (do plan 3 đặt, bắt buộc và trỏ tới gateway của bridge) phải giữ nguyên, không được để `*`, vì container bất kỳ trên cùng mạng sẽ giả được IP client dùng cho khóa đăng nhập.

Cập nhật giao diện: `docker compose build web && docker compose up -d web`. Người dùng đang mở app sẽ thấy thông báo "Có bản mới của ứng dụng" và bấm Tải lại; không cần xóa cache thủ công.

Phần `/api/` trong `deploy/nginx/quizz-api.conf` đã có `client_max_body_size 25m` và `proxy_read_timeout 120s` từ plan 1, đủ cho PDF tối đa 20 MB và cả phần multipart; đã thử: gửi 30 MB bị `413`, gửi 5 MB đi qua nginx tới API.

### Smoke test bằng Playwright

Playwright chạy trên một origin duy nhất phục vụ cả SPA lẫn `/api` (vì API chặn request ghi có `Origin` khác `QUIZZ_APP_ORIGIN`). Trong compose không có nginx của host, nên `deploy/smoke/edge.sh` dựng một nginx đứng thay ở `127.0.0.1:8088`, dùng chính file cấu hình `deploy/nginx/quizz-api.conf`.

```bash
cd deploy
cp .env.example .env        # nếu chưa có; điền POSTGRES_PASSWORD và FORWARDED_ALLOW_IPS
# Đặt QUIZZ_APP_ORIGIN=http://127.0.0.1:8088 và QUIZZ_COOKIE_SECURE=false cho stack smoke.
docker compose build && docker compose up -d db
docker compose run --rm api alembic upgrade head
docker compose up -d api worker web
docker compose exec api python -m app.cli create-admin --username <tên>
cd ..
E2E_ADMIN_USER=<tên> E2E_ADMIN_PASSWORD=<mật khẩu> deploy/smoke/run-e2e.sh
```

`run-e2e.sh` dựng edge, chạy `npx playwright test`, rồi dọn edge. Edge dùng zone `quizz_login` tốc độ `600r/m` thay cho `10r/m` của production, vì một lượt test đăng nhập nhiều lần; giới hạn thật vẫn nằm ở `deploy/nginx/quizz-limit.conf`.

Lưu ý: mỗi lượt chạy tạo dữ liệu mới (`e2e-*`, chủ đề `E2E ...`, item, đề) trong database của stack. Chỉ chạy trên stack dựng riêng (`docker compose down -v` sau khi xong), đừng chạy trên dữ liệu thật. Bước sai mật khẩu trong `auth.spec.ts` tính là một lần đăng nhập sai cho IP `127.0.0.1`; chạy lại hơn 5 lượt trong 15 phút sẽ khóa đăng nhập, mở lại bằng lệnh ở mục "Mở khóa đăng nhập" phía trên.
````

- [ ] **Bước 7: Build image và kiểm bằng nginx thật**

Chuẩn bị file env tạm (không commit) để compose phân tích được:

```bash
cd deploy
printf 'POSTGRES_PASSWORD=smoke-only\nQUIZZ_APP_ORIGIN=http://127.0.0.1:8088\nQUIZZ_COOKIE_SECURE=false\nFORWARDED_ALLOW_IPS=127.0.0.1\nQUIZZ_LLM_BASE_URL=http://127.0.0.1:9/v1\nQUIZZ_LLM_API_KEY=smoke\nQUIZZ_LLM_MODEL=smoke\n' > .env.smoke
docker compose -p quizzsmoke --env-file .env.smoke config --quiet && echo config ok
```

Kỳ vọng: `config ok` (đã quan sát: `config ok`).

Build image:

```bash
cd deploy
docker compose -p quizzsmoke --env-file .env.smoke build web
```

Kỳ vọng: build xong có dòng `check-pwa: ok (...)` trong log của tầng build:

```
#15 [build 9/9] RUN npx vite build && node scripts/check-pwa.mjs
#23 writing image sha256:6160ff36b96eefc44b1b197a0f1edb98135f572bd600d0e973b53828f846dcf5 done
#23 naming to docker.io/library/quizzsmoke-web done
```

Chạy riêng container `web` rồi kiểm header trực tiếp (chưa cần `api`):

```bash
cd deploy
docker compose -p quizzsmoke --env-file .env.smoke up -d web
sleep 2
for u in / /study /exams/3 /index.html /sw.js /manifest.webmanifest /api/x; do
  printf '%-24s ' "$u"
  curl -s -D - -o /dev/null http://127.0.0.1:8080$u | tr -d '\r' | grep -iE '^(HTTP|cache-control|content-type)' | tr '\n' ' '; echo
done
```

Kỳ vọng (đã quan sát đúng như bảng này; mỗi dòng một `Cache-Control` duy nhất):

```
/                        HTTP/1.1 200 OK Content-Type: text/html Cache-Control: no-cache 
/study                   HTTP/1.1 200 OK Content-Type: text/html Cache-Control: no-cache 
/exams/3                 HTTP/1.1 200 OK Content-Type: text/html Cache-Control: no-cache 
/index.html              HTTP/1.1 200 OK Content-Type: text/html Cache-Control: no-cache 
/sw.js                   HTTP/1.1 200 OK Content-Type: application/javascript Cache-Control: no-cache 
/manifest.webmanifest    HTTP/1.1 200 OK Content-Type: application/manifest+json Cache-Control: no-cache 
/api/x                   HTTP/1.1 502 Bad Gateway Content-Type: application/json Cache-Control: no-store
```

Kiểm qua nginx host giả (`edge.sh`), gồm cả header đã bị `proxy_hide_header` + `add_header` thay thế:

```bash
cd deploy
smoke/edge.sh up
docker compose -p quizzsmoke --env-file .env.smoke up -d web
A=$(curl -s http://127.0.0.1:8088/ | grep -o '/assets/index-[^"]*\.js' | head -1)
for u in / /study /index.html /sw.js /manifest.webmanifest "$A"; do
  printf '%-32s ' "$u"
  curl -s -D - -o /dev/null http://127.0.0.1:8088$u | tr -d '\r' | grep -icE '^cache-control' | tr -d '\n'; echo " header(s) Cache-Control"
done
smoke/edge.sh down
```

Kỳ vọng: mọi dòng là `1`:

```
/                                1
/study                           1
/index.html                      1
/sw.js                           1
/manifest.webmanifest            1
/assets/index-KpUBEOMn.js        1
```

Dọn stack thử và file env tạm:

```bash
cd deploy
smoke/edge.sh down
docker compose -p quizzsmoke --env-file .env.smoke down -v --rmi local
rm -f .env.smoke
```

Đã thực hiện đúng chuỗi lệnh này khi viết plan; kết quả ở trên là output thật của lần chạy đó (image build tại chỗ, nginx 1.29.8, Docker 29.9.2).

- [ ] **Bước 8: Commit**

```bash
git add web/Dockerfile \
  web/.dockerignore \
  web/nginx.conf \
  deploy/docker-compose.yml \
  deploy/nginx/quizz-api.conf \
  deploy/smoke/nginx.conf \
  deploy/smoke/edge.sh \
  deploy/smoke/run-e2e.sh \
  docs/architecture/deploy.md
git commit -m "feat(deploy): web container, nginx cache policy and smoke harness"
```

---

### Task 13: Smoke Playwright trên viewport mobile

**Files:**
- Create: `web/playwright.config.ts`, `web/e2e/fixtures.ts`
- Test: `web/e2e/auth.spec.ts`, `web/e2e/admin-guard.spec.ts`, `web/e2e/study.spec.ts`, `web/e2e/exam.spec.ts`, `web/e2e/offline.spec.ts`, `web/e2e/admin-basic.spec.ts`, `web/e2e/admin-sources.spec.ts`, `web/e2e/admin-exam.spec.ts`

**Interfaces:**
- Consumes: toàn bộ route ở các Task 4-11; backend của plan 2 và 3 chạy trên một origin duy nhất cùng SPA.
- Produces: `playwright.config.ts` (Chromium mobile 390x844, `serviceWorkers: "block"` trừ spec offline), fixture `seed` (tạo user, chủ đề, item, đề qua API admin), `signIn`, `signInAsAdmin`, `gradeCurrentCard`, `samplePdf`.

Hai kịch bản spec yêu cầu ở mục 13 là `auth.spec.ts`/`study.spec.ts` (đăng nhập, ôn thẻ) và `exam.spec.ts` (mở đề, trả lời, nộp). Các spec còn lại phủ những chỗ dễ hỏng nhất đã nêu ở Review Focus. Không có spec nào mock API: chúng chạy trên stack thật.

- [ ] **Bước 1: Cài Chromium cho Playwright (một lần)**

```bash
cd web && npx playwright install chromium
```

Kỳ vọng: tải `chromium` và `chromium_headless_shell` vào `~/.cache/ms-playwright`. Trên Linux thiếu thư viện hệ thống thì thêm `--with-deps` (cần quyền root). Ở lần viết plan, Chromium đã có sẵn trong cache nên bước này không tải lại.

- [ ] **Bước 2: Viết cấu hình và fixture**

Tạo `web/playwright.config.ts`:

```ts
import { defineConfig, devices } from "@playwright/test";

// Needs a running API (see docs/plans/2026-11-03-spa-pwa-frontend.md, Task 13).
// E2E_BASE_URL is the single origin that serves both the SPA and /api. It must equal
// QUIZZ_APP_ORIGIN, because the API rejects writes whose Origin differs.
const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:8088";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    ...devices["Pixel 5"],
    viewport: { width: 390, height: 844 },
    baseURL,
    // The tests exercise the app; the service worker has its own checks in the plan.
    serviceWorkers: "block",
    trace: "retain-on-failure",
  },
  projects: [{ name: "mobile-chromium" }],
});
```

Fixture tạo dữ liệu riêng cho từng test (user, chủ đề, hai flashcard level `easy`, hai câu hỏi level `hard`, một đề từ hai câu `hard`). Flashcard và câu hỏi khác level để test chọn đúng loại thẻ bằng bộ lọc, không phụ thuộc thứ tự ngẫu nhiên của thẻ mới. `Origin` được đặt thủ công vì request từ `request` của Playwright không tự có:

```ts
import { expect, request, test as base, type APIRequestContext, type Page } from "@playwright/test";

/** One isolated user, topic, content and exam per test. */
export interface Seed {
  username: string;
  password: string;
  topicId: number;
  examTitle: string;
}

export const RIGHT = "Đáp án đúng";
export const WRONG = "Đáp án sai";

async function post(api: APIRequestContext, path: string, data?: unknown): Promise<any> {
  const response = await api.post(path, { data });
  if (!response.ok()) {
    throw new Error(`POST ${path} -> ${response.status()} ${await response.text()}`);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/**
 * Flashcards are level "easy" and questions are level "hard", so a test can
 * pick one kind with /study?topic_id=<id>&level=<level>, whatever else the
 * database already contains.
 */
async function seed(admin: APIRequestContext): Promise<Seed> {
  const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const username = `e2e-${suffix}`;
  const password = "e2e-pass-12345";
  await post(admin, "/api/admin/users", { username, password, role: "user" });

  const topic = await post(admin, "/api/admin/topics", { name: `E2E ${suffix}` });
  const items = [
    ...[1, 2].map((n) => ({
      level: "easy",
      kind: "flashcard",
      content: { front: `E2E thẻ ${n} ${suffix}`, back: `Mặt sau ${n}` },
    })),
    ...[1, 2].map((n) => ({
      level: "hard",
      kind: "question",
      content: {
        type: "mcq",
        prompt: `E2E câu ${n} ${suffix}`,
        options: [RIGHT, WRONG],
        answer: RIGHT,
        explanation: "Giải thích",
      },
    })),
  ];
  for (const item of items) {
    const created = await post(admin, "/api/admin/items", { topic_id: topic.id, ...item });
    await post(admin, `/api/admin/items/${created.id}/publish`);
  }

  const examTitle = `E2E đề ${suffix}`;
  const exam = await post(admin, "/api/admin/exams", {
    title: examTitle,
    build_config: [{ topic_id: topic.id, level: "hard", count: 2 }],
    prefer_weak: false,
  });
  await post(admin, `/api/admin/exams/${exam.id}/publish`);

  return { username, password, topicId: topic.id, examTitle };
}

export const test = base.extend<{ seed: Seed }, { admin: APIRequestContext }>({
  // Worker-scoped: one admin login for the whole run, because /api/auth/login
  // is rate limited at nginx (10 per minute, burst 5).
  admin: [
    async ({ playwright: _unused }, use, workerInfo) => {
      const baseURL = workerInfo.project.use.baseURL;
      const user = process.env.E2E_ADMIN_USER;
      const password = process.env.E2E_ADMIN_PASSWORD;
      if (!baseURL) throw new Error("baseURL is not set");
      if (!user || !password) {
        throw new Error("Set E2E_ADMIN_USER and E2E_ADMIN_PASSWORD (an existing admin account)");
      }
      const api = await request.newContext({
        baseURL,
        // The API only accepts writes whose Origin equals QUIZZ_APP_ORIGIN.
        extraHTTPHeaders: { Origin: new URL(baseURL).origin },
      });
      await post(api, "/api/auth/login", { username: user, password });
      await use(api);
      await api.dispose();
    },
    { scope: "worker" },
  ],
  seed: async ({ admin }, use) => {
    await use(await seed(admin));
  },
});

export { expect };

export async function signIn(page: Page, seed: Seed): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Tên đăng nhập").fill(seed.username);
  await page.getByLabel("Mật khẩu").fill(seed.password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("heading", { name: "Hôm nay" })).toBeVisible();
}

/** A one-page PDF with a real text layer, so the API's text extraction finds the sentence. */
export function samplePdf(text: string): Buffer {
  const stream = `BT /F1 14 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(out.length);
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export async function signInAsAdmin(page: Page): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("Tên đăng nhập").fill(process.env.E2E_ADMIN_USER ?? "");
  await page.getByLabel("Mật khẩu").fill(process.env.E2E_ADMIN_PASSWORD ?? "");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("heading", { name: "Hôm nay" })).toBeVisible();
}
```

- [ ] **Bước 3: Viết các spec**

Đăng nhập, chuyển hướng, đăng xuất phải kết thúc phiên ở server:

```ts
import { expect, signIn, test } from "./fixtures";

// The wrong-password step counts as one failed login for this IP. Five in 15
// minutes lock every login from it (see docs/architecture/deploy.md, "Mở khóa đăng nhập").

test("a signed-out visitor is sent to /login, then back to the page after signing in", async ({
  page,
  seed,
}) => {
  await page.goto("/study");
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel("Tên đăng nhập").fill(seed.username);
  await page.getByLabel("Mật khẩu").fill("sai-mat-khau-1");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("alert")).toHaveText("Sai tên đăng nhập hoặc mật khẩu.");

  await page.getByLabel("Mật khẩu").fill(seed.password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page).toHaveURL(/\/study$/);
});

test("logout ends the session on the server", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);

  expect((await page.request.get("/api/auth/me")).status()).toBe(401);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
```

Tạo `web/e2e/admin-guard.spec.ts`:

```ts
import { expect, signIn, test } from "./fixtures";

test("a normal user does not see admin UI, and the server refuses admin routes anyway", async ({
  page,
  seed,
}) => {
  await signIn(page, seed);
  await expect(page.getByRole("link", { name: "Quản trị" })).toHaveCount(0);

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Hôm nay" })).toBeVisible();

  // Hiding the UI is a convenience; the API is the authority.
  expect((await page.request.get("/api/admin/users")).status()).toBe(403);
});
```

Hai spec của màn học: thẻ lật chấm bằng chạm và bằng phím, câu hỏi chấm theo kết quả. Mỗi test có user mới nên `reviews_today` đếm được chính xác:

```ts
import { expect, RIGHT, signIn, test, WRONG } from "./fixtures";

test("login -> today -> grade flashcards by tap and by keyboard", async ({ page, seed }) => {
  await signIn(page, seed);

  await expect(page.getByTestId("due-today")).toBeVisible();
  await expect(page.getByTestId("streak")).toBeVisible();

  // New cards are drawn at random from every published item, so the seed topic is not
  // guaranteed a place on Today. The Study screen's own filters are deterministic.
  await page.getByRole("link", { name: /Bắt đầu ôn/ }).click();
  await page.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await page.getByLabel("Level").selectOption("easy");
  await expect(page.getByText("Thẻ 1/2")).toBeVisible();

  // Card 1: tap to reveal, tap a grade.
  await page.getByRole("button", { name: "Hiện đáp án" }).click();
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await page.getByRole("button", { name: /^Được/ }).click();

  // Card 2: keyboard only. The card button has focus on mount; Enter flips it, 3 = "good".
  await expect(page.getByText("Thẻ 2/2")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Mặt sau của thẻ" })).toBeVisible();
  await page.keyboard.press("3");

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});

test("question cards: choose, see the answer, grade by result", async ({ page, seed }) => {
  await signIn(page, seed);
  await page.goto(`/study?topic_id=${seed.topicId}&level=hard`);
  await expect(page.getByText("Thẻ 1/2")).toBeVisible();

  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("Thẻ 2/2")).toBeVisible();
  await page.getByRole("button", { name: WRONG, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Chưa đúng" })).toBeVisible();
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("Xong lượt ôn")).toBeVisible();
  const stats = await (await page.request.get("/api/stats")).json();
  expect(stats.reviews_today).toBe(2);
});
```

Làm đề: chọn đáp án, tải lại trang, làm tiếp đúng câu chưa trả lời, nộp, xem điểm:

```ts
import { expect, RIGHT, signIn, test } from "./fixtures";

test("login -> open exam -> answer -> resume -> submit", async ({ page, seed }) => {
  await signIn(page, seed);

  await page.getByRole("link", { name: "Đề", exact: true }).click();
  await page.getByRole("link", { name: new RegExp(seed.examTitle) }).click();
  await page.getByRole("button", { name: "Bắt đầu / làm tiếp" }).click();

  await expect(page.getByText(/Câu 1\/2/)).toBeVisible();
  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByText("Đã lưu")).toBeVisible();

  // Leave and come back: the saved answer survives and the runner resumes at question 2.
  await page.reload();
  await page.getByRole("button", { name: "Bắt đầu / làm tiếp" }).click();
  await expect(page.getByText(/Câu 2\/2/)).toBeVisible();
  await expect(page.getByText(/đã trả lời 1\/2/)).toBeVisible();

  await page.getByRole("button", { name: RIGHT, exact: true }).click();
  await expect(page.getByText("Đã lưu")).toBeVisible();
  await page.getByRole("button", { name: "Nộp bài" }).click();

  await expect(page.getByTestId("exam-result")).toHaveText("2/2 câu đúng · 100/100 điểm");
});
```

Spec duy nhất bật service worker. Nó kiểm ba điều: shell vẫn mở khi offline, `fetch('/api/stats')` lỗi mạng (không có dữ liệu cũ), và màn offline có nút Thử lại:

```ts
import { expect, signIn, test } from "./fixtures";

// The only spec that needs the service worker, so it opts back in.
test.use({ serviceWorkers: "allow" });

test("offline: shell still opens, offline screen shows, /api is never served from cache", async ({
  page,
  context,
  seed,
}) => {
  await signIn(page, seed);

  // Wait until the worker controls the page, i.e. the app shell is precached.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);

  const apiFromCache = await page.evaluate(async () => {
    try {
      const response = await fetch("/api/stats");
      return `served:${response.status}`;
    } catch {
      return "network-error";
    }
  });
  expect(apiFromCache).toBe("network-error");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Bạn đang offline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Thử lại" })).toBeVisible();

  await context.setOffline(false);
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByRole("heading", { name: "Hôm nay" })).toBeVisible();
});
```

Tạo tài khoản, thêm chủ đề, duyệt một nháp và thấy nó rời hàng đợi:

```ts
import { expect, signInAsAdmin, test } from "./fixtures";

test("admin creates a user", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Tài khoản" })).toBeVisible();

  const username = `ui-${Date.now().toString(36)}`;
  const form = page.getByRole("form", { name: "Tạo tài khoản" });
  await form.getByLabel("Tên đăng nhập").fill(username);
  await form.getByLabel("Mật khẩu").fill("ui-pass-12345");
  await form.getByRole("button", { name: "Tạo" }).click();

  await expect(page.getByRole("cell", { name: username, exact: true })).toBeVisible();
});

test("admin adds a topic", async ({ page }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/topics");

  const name = `Chủ đề ${Date.now().toString(36)}`;
  await page.getByLabel("Tên chủ đề mới").fill(name);
  await page.getByRole("button", { name: "Thêm" }).click();

  await expect(page.locator(`input[value="${name}"]`)).toBeVisible();
});

test("admin approves a draft: it leaves the queue and becomes published", async ({
  page,
  seed,
  admin,
}) => {
  const front = `Nháp ${seed.username}`;
  const response = await admin.post("/api/admin/items", {
    data: {
      topic_id: seed.topicId,
      level: "medium",
      kind: "flashcard",
      content: { front, back: "Mặt sau" },
    },
  });
  expect(response.status()).toBe(201);
  const draft = (await response.json()) as { id: number; status: string };
  expect(draft.status).toBe("draft");

  await signInAsAdmin(page);
  await page.goto("/admin/drafts");
  const card = page.getByRole("article").filter({ hasText: front });
  await expect(card).toBeVisible();

  await card.getByRole("button", { name: "Xuất bản" }).click();
  await expect(card).toHaveCount(0);

  const published = (await (
    await admin.get(`/api/admin/items?status=published&topic_id=${seed.topicId}&limit=200`)
  ).json()) as { id: number }[];
  expect(published.map((item) => item.id)).toContain(draft.id);
});
```

Nguồn văn bản + job (chỉ cần job được nhận và có trạng thái, không phụ thuộc LLM), và upload PDF: bản xem trước do server trích xuất nên chứng minh cả multipart đúng trường `file`:

```ts
import { expect, samplePdf, signInAsAdmin, test } from "./fixtures";

const SENTENCE = "Compound interest is interest on interest.";

test("admin creates a text source, starts a job and sees its status", async ({ page, seed }) => {
  await signInAsAdmin(page);
  await page.goto("/admin/sources");
  await expect(page.getByRole("heading", { name: "Nguồn và sinh nội dung" })).toBeVisible();

  await page.getByLabel("Văn bản nguồn").fill(`${SENTENCE} Lãi kép là lãi tính trên lãi.`);
  await page.getByRole("button", { name: "Tạo nguồn" }).click();
  await expect(page.getByText(/Sinh nội dung từ nguồn #\d+/)).toBeVisible();

  await page.getByLabel("Chủ đề").selectOption(String(seed.topicId));
  await page.getByRole("button", { name: "Tạo job" }).click();

  // Whether the job succeeds depends on the worker and the LLM gateway, which this smoke
  // test does not require. It only proves the job was accepted and its status is shown;
  // the 2 s polling rule is covered by the Vitest cases for jobs.ts.
  await expect(page.getByTestId("job-status")).toHaveText(/^(Đang chờ|Đang chạy|Xong|Lỗi)/, {
    timeout: 15_000,
  });
});

test("admin uploads a PDF as multipart field `file` and sees the extracted preview", async ({
  page,
}) => {
  await signInAsAdmin(page);
  await page.goto("/admin/sources");

  await page.getByRole("tab", { name: "Tải PDF" }).click();
  await page.getByLabel("Tệp PDF").setInputFiles({
    name: "bai-hoc.pdf",
    mimeType: "application/pdf",
    buffer: samplePdf(SENTENCE),
  });
  await page.getByRole("button", { name: "Tạo nguồn" }).click();

  // The preview comes from the server's text extraction, so it proves the upload worked
  // end to end (any field name other than `file` is a 422).
  await expect(page.getByText(/Sinh nội dung từ nguồn #\d+/)).toBeVisible();
  await expect(page.getByText(SENTENCE).first()).toBeVisible();
});
```

Builder: tổng trực tiếp, thiếu câu thì khóa nút tạo, đổi một câu, tạo nháp, xuất bản:

```ts
import { expect, signInAsAdmin, test } from "./fixtures";

test("admin builds an exam: live totals, shortage, replace one question, create, publish", async ({
  page,
  seed,
  admin,
}) => {
  await signInAsAdmin(page);
  await page.goto("/admin/exams");
  await expect(page.getByRole("heading", { name: "Đề kiểm tra" })).toBeVisible();

  // The seed topic holds exactly two published hard questions.
  await page.getByLabel("Chủ đề của dòng").selectOption(String(seed.topicId));
  await page.getByLabel("Level của dòng").selectOption("hard");
  await page.getByLabel("Số câu của dòng").fill("3");
  await expect(page.getByTestId("totals")).toContainText("Tổng: 3 câu");
  await expect(page.getByTestId("totals")).toContainText("hard 3");

  // Asking for 3 when only 2 exist: report the gap, never borrow from elsewhere.
  await page.getByRole("button", { name: "Xem trước" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "thiếu 1 câu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tạo đề nháp" })).toBeDisabled();

  await page.getByLabel("Số câu của dòng").fill("1");
  await expect(page.getByTestId("totals")).toContainText("Tổng: 1 câu");
  await page.getByRole("button", { name: "Xem trước" }).click();
  await expect(page.getByText("Bản xem trước: 1 câu")).toBeVisible();

  const picked = page.getByRole("listitem").filter({ hasText: "E2E câu" }).first();
  const before = await picked.innerText();
  await page.getByRole("button", { name: "Đổi câu" }).click();
  await expect(picked).not.toHaveText(before);

  const title = `${seed.examTitle} (builder)`;
  await page.getByLabel("Tiêu đề đề kiểm tra").fill(title);
  await page.getByRole("button", { name: "Tạo đề nháp" }).click();
  await expect(page.getByText(/Đã tạo đề nháp/)).toBeVisible();

  const row = page.getByRole("listitem").filter({ hasText: title });
  await expect(row).toContainText("draft");
  await row.getByRole("button", { name: /Xuất bản/ }).click();
  await expect(row).toContainText("published");

  const exams = (await (await admin.get("/api/admin/exams")).json()) as {
    title: string;
    status: string;
    item_count: number;
  }[];
  expect(exams.find((exam) => exam.title === title)).toMatchObject({
    status: "published",
    item_count: 1,
  });
});
```

- [ ] **Bước 4: Kiểm danh sách test và kiểu**

```bash
cd web && npx playwright test --list && npm run typecheck
```

Kỳ vọng:

```
  [mobile-chromium] › admin-basic.spec.ts:3:1 › admin creates a user
  [mobile-chromium] › admin-basic.spec.ts:17:1 › admin adds a topic
  [mobile-chromium] › admin-basic.spec.ts:28:1 › admin approves a draft: it leaves the queue and becomes published
  [mobile-chromium] › admin-exam.spec.ts:3:1 › admin builds an exam: live totals, shortage, replace one question, create, publish
  [mobile-chromium] › admin-guard.spec.ts:3:1 › a normal user does not see admin UI, and the server refuses admin routes anyway
  [mobile-chromium] › admin-sources.spec.ts:5:1 › admin creates a text source, starts a job and sees its status
  [mobile-chromium] › admin-sources.spec.ts:25:1 › admin uploads a PDF as multipart field `file` and sees the extracted preview
  [mobile-chromium] › auth.spec.ts:6:1 › a signed-out visitor is sent to /login, then back to the page after signing in
  [mobile-chromium] › auth.spec.ts:23:1 › logout ends the session on the server
  [mobile-chromium] › exam.spec.ts:3:1 › login -> open exam -> answer -> resume -> submit
  [mobile-chromium] › offline.spec.ts:6:1 › offline: shell still opens, offline screen shows, /api is never served from cache
  [mobile-chromium] › study.spec.ts:3:1 › login -> today -> grade flashcards by tap and by keyboard
  [mobile-chromium] › study.spec.ts:32:1 › question cards: choose, see the answer, grade by result
Total: 13 tests in 8 files
> quizz-web@0.1.0 typecheck
> tsc --noEmit
```

- [ ] **Bước 5: Chạy toàn bộ trên stack (cần plan 2 và 3)**

```bash
# deploy/.env: QUIZZ_APP_ORIGIN=http://127.0.0.1:8088, QUIZZ_COOKIE_SECURE=false
cd deploy
docker compose build && docker compose up -d db
docker compose run --rm api alembic upgrade head
docker compose up -d api worker web
docker compose exec api python -m app.cli create-admin --username e2e-root
cd ..
E2E_ADMIN_USER=e2e-root E2E_ADMIN_PASSWORD='<mật khẩu>' deploy/smoke/run-e2e.sh
```

Kỳ vọng: 13 dòng `✓` (đúng 13 test liệt kê ở bước 4) rồi một dòng tổng kết:

```
Running 13 tests using 1 worker
  ✓  1 [mobile-chromium] › e2e/admin-basic.spec.ts:3:1 › admin creates a user
  ... (đủ 13 dòng, có thể khác mili giây)
  13 passed (25.0s)
```

- [ ] **Bước 6: Kiểm nhanh bộ spec mà không cần backend thật**

Repo chưa có backend của plan 2, 3 nên bước 5 chưa chạy được khi viết plan. Để vẫn kiểm được selector và luồng UI, 13 spec được chạy trên bản build này với một server Node tạm mô phỏng hợp đồng API (không nằm trong repo). Cách làm lại: dựng server đó ở `127.0.0.1:18090` phục vụ `web/dist` và đúng các route ở bảng hợp đồng, rồi:

```bash
cd web
E2E_BASE_URL=http://127.0.0.1:18090 E2E_ADMIN_USER=root E2E_ADMIN_PASSWORD=rootpass1 npx playwright test
```

Kỳ vọng và đã quan sát:

```
Running 13 tests using 1 worker

  ✓   1 [mobile-chromium] › e2e/admin-basic.spec.ts:3:1 › admin creates a user (1.5s)
  ✓   2 [mobile-chromium] › e2e/admin-basic.spec.ts:17:1 › admin adds a topic (1.8s)
  ✓   3 [mobile-chromium] › e2e/admin-basic.spec.ts:28:1 › admin approves a draft: it leaves the queue and becomes published (1.8s)
  ✓   4 [mobile-chromium] › e2e/admin-exam.spec.ts:3:1 › admin builds an exam: live totals, shortage, replace one question, create, publish (2.3s)
  ✓   5 [mobile-chromium] › e2e/admin-guard.spec.ts:3:1 › a normal user does not see admin UI, and the server refuses admin routes anyway (1.8s)
  ✓   6 [mobile-chromium] › e2e/admin-sources.spec.ts:5:1 › admin creates a text source, starts a job and sees its status (1.9s)
  ✓   7 [mobile-chromium] › e2e/admin-sources.spec.ts:25:1 › admin uploads a PDF as multipart field `file` and sees the extracted preview (1.8s)
  ✓   8 [mobile-chromium] › e2e/auth.spec.ts:6:1 › a signed-out visitor is sent to /login, then back to the page after signing in (1.2s)
  ✓   9 [mobile-chromium] › e2e/auth.spec.ts:23:1 › logout ends the session on the server (1.5s)
  ✓  10 [mobile-chromium] › e2e/exam.spec.ts:3:1 › login -> open exam -> answer -> resume -> submit (2.2s)
  ✓  11 [mobile-chromium] › e2e/offline.spec.ts:6:1 › offline: shell still opens, offline screen shows, /api is never served from cache (2.4s)
  ✓  12 [mobile-chromium] › e2e/study.spec.ts:3:1 › login -> today -> grade flashcards by tap and by keyboard (1.7s)
  ✓  13 [mobile-chromium] › e2e/study.spec.ts:32:1 › question cards: choose, see the answer, grade by result (1.9s)
  13 passed (25.1s)
```

Đây không phải bằng chứng backend thật đúng; nó chỉ chứng minh SPA, selector và service worker hoạt động với đúng hình dạng dữ liệu đã mô tả.

**Giới hạn đã biết của lần kiểm này**

Khi viết plan, repo chỉ có backend của plan 1, nên **chưa chạy được chuỗi trên** với backend thật. Thay vào đó 13 spec đã được chạy trên đúng bản build này với một server Node tạm viết tay mô phỏng hợp đồng API của plan 2 và 3 (đúng route, đúng mã 201/204/409, đúng lỗi `{detail}`), và cả 13 đều xanh. Server tạm đó không nằm trong repo và không được dùng ở đâu khác. Ý nghĩa của lần chạy: các selector, luồng UI, service worker và phần lớn logic đã đúng; phần còn lại (hành vi thật của backend, dữ liệu thật) chỉ kiểm được khi plan 2 và plan 3 đã merge.

Bốn chỗ có thể lệch so với backend thật, cần xem ngay khi chạy lần đầu: giới hạn `daily_new_limit` (mặc định 10) có thể làm hàng đợi của user mới thiếu thẻ; `reviews_today` phải là 2 sau khi chấm hai thẻ; `GET /api/admin/exams` trả `ExamSummary` có `item_count`; và job của `admin-sources.spec.ts` phụ thuộc worker đang chạy nên trạng thái cuối có thể là `Lỗi` nếu gateway LLM chưa cấu hình, spec chấp nhận mọi trạng thái.

- [ ] **Bước 7: Commit**

```bash
git add web/playwright.config.ts \
  web/e2e/fixtures.ts \
  web/e2e/auth.spec.ts \
  web/e2e/admin-guard.spec.ts \
  web/e2e/study.spec.ts \
  web/e2e/exam.spec.ts \
  web/e2e/offline.spec.ts \
  web/e2e/admin-basic.spec.ts \
  web/e2e/admin-sources.spec.ts \
  web/e2e/admin-exam.spec.ts
git commit -m "test(web): Playwright smoke suite on a mobile viewport"
```

---

### Task 14: Tài liệu, hook OpenAPI và kiểm tra cuối

**Files:**
- Create: `docs/architecture/frontend.md`
- Modify: `docs/README.md`, `.pre-commit-config.yaml`

**Interfaces:**
- Consumes: mọi file của các task trước; hook `openapi-contract` của plan 1.
- Produces: `docs/architecture/frontend.md`; dòng trong mục lục `docs/README.md`; hook `web-contract` chặn commit khi kiểu sinh từ OpenAPI lệch.

- [ ] **Bước 1: Viết `docs/architecture/frontend.md`**

Tạo `docs/architecture/frontend.md` (bảng tương phản dưới đây sinh từ `index.css`, số là tỉ lệ tính bằng công thức WCAG 2.x):

````markdown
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
- Kiểu request/response sinh từ OpenAPI, nên đổi route hay trường ở backend làm `npm run typecheck` đỏ. Sửa ở SPA, không sửa `schema.d.ts` bằng tay.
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

- Service worker do `vite-plugin-pwa` sinh (`registerType: "prompt"`). Precache chỉ app shell: JS, CSS, HTML, icon, manifest. **Không có mục nào dưới `/api`** trong precache, và `/api/*` là route `NetworkOnly`. `npm run build` chạy `scripts/check-pwa.mjs` và thất bại nếu điều này sai.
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
npm install
npm run gen:api          # sinh src/api/schema.d.ts từ docs/architecture/openapi.json
npm run check:contract   # báo thiếu route nào của plan 2/3
npm run typecheck
npm test                 # Vitest cho src/lib và src/api
npm run build            # tsc + vite build + check-pwa
```

Dev: API chỉ nhận request ghi khi `Origin` khớp `QUIZZ_APP_ORIGIN`, và Vite giữ nguyên `Origin` khi proxy. Vì vậy chạy API với `QUIZZ_APP_ORIGIN=http://127.0.0.1:8088` và `QUIZZ_COOKIE_SECURE=false`, rồi:

```bash
npm run dev -- --host 127.0.0.1 --port 8088 --strictPort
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
````

- [ ] **Bước 2: Thêm link vào mục lục**

Sửa mục lục `docs/README.md` (plan 2 đã thêm các dòng cho spec và các plan):

Thay đoạn:

```markdown
- [Triển khai](architecture/deploy.md)
```

bằng:

```markdown
- [Triển khai](architecture/deploy.md)
- [Giao diện web](architecture/frontend.md)
```

- [ ] **Bước 3: Thêm hook kiểm tra kiểu sinh từ OpenAPI**

Thêm vào cuối danh sách `hooks` trong `.pre-commit-config.yaml` (cùng mức thụt lề với hook `openapi-contract`):

```yaml
      - id: web-contract
        name: web API types up to date
        entry: bash -c 'cd web && npm run --silent check:api'
        language: system
        pass_filenames: false
        files: ^(docs/architecture/openapi\.json|web/src/api/schema\.d\.ts|web/package(-lock)?\.json)$
```

Hook chạy `npm run check:api`: sinh lại `schema.d.ts` rồi `git diff --exit-code`, nên đổi `openapi.json` mà quên `npm run gen:api` thì commit bị chặn. Cần `web/node_modules` đã cài (`cd web && npm install`) vì hook dùng `language: system`.

Kiểm hook chạy đúng:

```bash
uv run --project backend pre-commit run web-contract --files docs/architecture/openapi.json web/src/api/schema.d.ts
```

Kỳ vọng: `Passed`. Đã thử cả ba chiều: khớp thì `Passed`; `schema.d.ts` chưa được git theo dõi thì `Failed`; sửa `openapi.json` mà không sinh lại cũng `Failed`.

Đã quan sát: web API types up to date.................................................Passed.

- [ ] **Bước 4: Chạy toàn bộ kiểm tra**

```bash
cd web && npm run check:contract && npm run check:api && npm run typecheck && npx vitest run && npm run build
cd ../backend && uv run pytest -q --no-header -p no:cacheprovider
cd .. && uv run --project backend pre-commit run --all-files
```

Kỳ vọng ở `web/` (đã quan sát đúng):

```
> node scripts/check-contract.mjs
check-contract: ok (40 operations present)
 Test Files  10 passed (10)
      Tests  43 passed (43)
> tsc --noEmit && vite build && node scripts/check-pwa.mjs
precache  34 entries (435.86 KiB)
check-pwa: ok (34 precached files, /api is NetworkOnly)
```

`backend` và `pre-commit --all-files`: sau khi plan 2 và 3 merge, toàn bộ test backend pass (36 của plan 1 cộng test của plan 2, 3) và năm hook đều `Passed`. Khi viết plan, backend của plan 2 và 3 chưa có trong repo nên bước này chưa chạy được; `npm run check:contract` ở trên cũng chỉ xanh với `openapi.json` dựng tay.

- [ ] **Bước 5: Commit**

```bash
git add docs/architecture/frontend.md \
  docs/README.md \
  .pre-commit-config.yaml
git commit -m "docs(web): frontend architecture, deploy notes and OpenAPI type hook"
```

---

## Kiểm tra cuối của plan

- `cd web && npm run check:contract` in `check-contract: ok (40 operations present)`; thiếu route của plan 2 hay 3 thì danh sách thiếu hiện ra rõ ràng.
- `npm run check:api` thoát 0: `schema.d.ts` đã commit khớp `docs/architecture/openapi.json`.
- `npm run typecheck` im lặng; `npx vitest run` xanh toàn bộ (43 test: 41 quan sát lúc viết plan + 2 test thêm khi review); `npm run build` xanh và in `check-pwa: ok`.
- Trong `dist/sw.js`: chỉ file build nằm trong precache, `/api` là `NetworkOnly`, có `denylist` cho `/api/`. Xóa `dist/` rồi build lại vẫn xanh.
- `docker compose build web` và `up -d web` cho container `healthy`; `curl` qua `127.0.0.1:8080` và qua nginx host giả cho mỗi response đúng **một** `Cache-Control`: `no-cache` cho `/`, `/study`, `/index.html`, `/sw.js`, `/manifest.webmanifest`; `immutable` cho `/assets/*`.
- `deploy/nginx/quizz-api.conf` có location `/` trỏ `web`, và `/api/` vẫn `client_max_body_size 25m` + `proxy_read_timeout 120s` (30 MB bị 413, 5 MB đi qua).
- `FORWARDED_ALLOW_IPS` của `api` vẫn là `${FORWARDED_ALLOW_IPS:?...}` trỏ gateway của bridge, không phải `*`.
- Playwright trên stack: 13 test xanh trên viewport 390x844, gồm hai kịch bản spec yêu cầu (đăng nhập rồi chấm một thẻ; mở đề, trả lời, nộp).
- Hook `web-contract` chặn commit khi `openapi.json` đổi mà `schema.d.ts` chưa sinh lại.
- Toàn bộ test backend (plan 1, 2, 3) pass và `pre-commit run --all-files` xanh.

Chưa được kiểm chứng, và không nằm trong plan:

- Chạy 13 spec trên backend thật của plan 2 và 3. Lúc viết plan, hai plan đó chưa merge; các spec đã chạy trên một server mô phỏng hợp đồng (Task 13, bước 6).
- Trình đọc màn hình thật, bàn phím trên iOS/Android thật, cài PWA lên màn hình chính và cơ chế thay service worker khi có bản mới. Phần `aria` và thứ tự focus đã làm theo thiết kế nhưng chưa thử tay.
- `speechSynthesis` trên thiết bị thật: máy không có giọng tiếng Anh thì nút Nghe phải biến mất; nhánh này chỉ kiểm bằng unit test của `pickEnglishVoice`.
- nginx thật trên VPS và giá trị `FORWARDED_ALLOW_IPS` thật; chỉ kiểm bằng nginx 1.29.8 trong container.
- `daily_new_limit`, `reviews_today` và dữ liệu thật của plan 2 ảnh hưởng tới các spec; xem "Giới hạn đã biết" ở Task 13.

Bàn giao: `docs/architecture/frontend.md` là chỗ ghi cấu trúc, token và hành vi offline; `docs/architecture/deploy.md` mục "Giao diện web" là chỗ ghi cách triển khai và smoke test. Đổi route hay trường nào ở backend thì chạy `cd web && npm run gen:api` và commit `schema.d.ts` cùng commit backend.
