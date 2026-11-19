# Admin console — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dựng lại toàn bộ khu `/admin` theo hướng console desktop-first: shell có sidebar/topbar, bảng dữ liệu dày, drawer sửa theo `kind`, bulk action, toast/confirm, command palette và modal duyệt candidate.

**Architecture:** Token Tailwind v4 hiện có được mở rộng; component primitive tự viết trong `web/src/components/ui/`; component admin trong `web/src/components/admin/`. Không thêm thư viện UI. Dữ liệu vẫn qua TanStack Query và type sinh từ OpenAPI.

**Tech Stack:** React 19, TypeScript, React Router 7, TanStack Query 5, Tailwind CSS 4, Vitest, Playwright.

**Spec:** `docs/specs/2026-11-16-platform-upgrade-design.md` (mục 8.1–8.5).

**Prerequisite:** plan `2026-11-16-generation-review-pipeline.md` **đã xong** (candidate/commit/check-duplicate + `GET /api/admin/overview`).

## Trạng thái thực thi (2026-11-16)

Nhánh `feat/platform-upgrade`. **Đã xong toàn bộ plan.**

| Task | Trạng thái |
|---|---|
| 1. API tổng quan | ✅ `76fd09d` |
| 2. Token + primitive | ✅ `5e3344b` |
| 3. DataTable | ✅ `5c60b1b` |
| 4. Modal/drawer/toast/palette | ✅ `781c332` |
| 5. Admin shell | ✅ `f08435f` |
| 6. Overview/topics/users | ✅ `bc22393` |
| 7. Items/drafts | ✅ `6ac355d` |
| 8. Sources + review modal | ✅ `9d46492` |
| 9. Exams | ✅ `5a507fb` |
| 10. E2E/docs | ✅ `c99d8b8` |

Chạy kiểm tra sau mỗi task:

```bash
pnpm --dir web run typecheck
pnpm --dir web test
pnpm --dir web run check:contract
```

## Global Constraints

- Admin không tối ưu cho mobile; dưới 1024px sidebar thành drawer, bảng cuộn ngang.
- Không dùng hex trong component; mọi màu qua token ở `index.css`.
- Mọi modal/drawer dùng `<dialog>` + `showModal()` để có focus trap sẵn.
- Mọi thao tác phá huỷ phải qua `Confirm`; mọi thao tác thành công phải có `Toast`.
- Bảng dùng `DataTable` chung, không viết `<table>` rời trong page.
- `pnpm run typecheck` và `pnpm run check:contract` phải xanh sau mỗi task.

## Review Focus

- Bảng 50 hàng: sticky header vẫn đúng khi cuộn; chọn hàng và sort không làm mất selection.
- Modal duyệt 50 candidate: chỉ editor của câu đang chọn render; đóng/mở lại không mất dữ liệu.
- Sửa câu hỏi: xoá lựa chọn đang là đáp án phải bị chặn hoặc tự đổi đáp án, không gửi payload sai.
- Xoá/khoá/lưu trữ: bấm nhầm không thực thi; confirm hiện đúng tên đối tượng.
- API lỗi giữa lúc lưu: toast lỗi, form giữ nguyên dữ liệu, không đóng drawer.
- Bàn phím: Tab đi qua dialog, Escape đóng, ⌘K mở palette, Enter chọn lệnh.

---

### Task 1: API tổng quan admin

> **ĐÃ XONG — commit `76fd09d`.** Không làm lại. Đọc `OverviewOut` trong
> `backend/app/admin/overview.py` để biết shape, rồi chuyển sang Task 2.

**Files:**
- Create: `backend/app/admin/overview.py`
- Modify: `backend/app/main.py`
- Test: `backend/tests/test_admin_overview.py`
- Modify: `web/scripts/check-contract.mjs`

**Interfaces:**
- Produces: `GET /api/admin/overview` → `{"drafts": int, "jobs_active": int, "published_items": int, "users_active": int, "reviews_7d": DayPoint[], "recent_jobs": JobOut[]}`.
- `DayPoint` = `{"date": "YYYY-MM-DD", "reviews": int, "correct": int}`.

- [ ] **Step 1: Viết test**

```python
async def test_overview_counts(admin_client, app, make_user):
    await make_user("bob")
    response = await admin_client.get("/api/admin/overview")
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "drafts", "jobs_active", "published_items", "users_active",
        "reviews_7d", "recent_jobs",
    }
    assert body["users_active"] == 2
    assert len(body["reviews_7d"]) == 7
```

- [ ] **Step 2: Viết router**

```python
router = APIRouter(
    prefix="/api/admin/overview", tags=["admin"], dependencies=[Depends(require_admin)]
)


@router.get("", response_model=OverviewOut)
async def overview(
    request: Request, db: AsyncSession = Depends(get_db)
) -> OverviewOut:
    settings: Settings = request.app.state.settings
    tz = ZoneInfo(settings.app_timezone)
    start = day_start(utcnow(), tz) - timedelta(days=6)
    drafts = await db.scalar(
        select(func.count()).select_from(Item).where(Item.status == "draft")
    )
    published = await db.scalar(
        select(func.count()).select_from(Item).where(Item.status == "published")
    )
    active_jobs = await db.scalar(
        select(func.count())
        .select_from(GenerationJob)
        .where(GenerationJob.status.in_(("queued", "running")))
    )
    active_users = await db.scalar(
        select(func.count()).select_from(User).where(User.is_active.is_(True))
    )
    rows = await db.execute(
        select(
            func.date_trunc("day", ReviewLog.at).label("day"),
            func.count().label("reviews"),
            func.count().filter(ReviewLog.correct.is_(True)).label("correct"),
        )
        .where(ReviewLog.at >= start)
        .group_by("day")
        .order_by("day")
    )
    by_day = {
        row.day.date().isoformat(): (row.reviews, row.correct) for row in rows
    }
    days = []
    for offset in range(7):
        day = (start + timedelta(days=offset)).date().isoformat()
        reviews, correct = by_day.get(day, (0, 0))
        days.append(DayPoint(date=day, reviews=reviews, correct=correct))
    jobs = list(
        (
            await db.execute(
                select(GenerationJob)
                .order_by(GenerationJob.id.desc())
                .limit(5)
            )
        ).scalars()
    )
    return OverviewOut(
        drafts=drafts or 0,
        jobs_active=active_jobs or 0,
        published_items=published or 0,
        users_active=active_users or 0,
        reviews_7d=days,
        recent_jobs=[JobOut.model_validate(job) for job in jobs],
    )
```

Dùng lại `day_start` ở `app/reviews.py`; `JobOut` chuyển sang `app/admin/schemas.py` để cả `jobs.py` và `overview.py` dùng chung (hoặc import trực tiếp, tránh vòng lặp bằng cách đặt schema trong file riêng).

- [ ] **Step 3: Đăng ký router, chạy test**

```bash
cd backend && uv run pytest -q tests/test_admin_overview.py -q
make openapi
```
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add backend/app/admin/overview.py backend/app/main.py backend/tests/test_admin_overview.py docs/architecture/openapi.json web/scripts/check-contract.mjs
git commit -m "feat(admin): overview endpoint for the console dashboard"
```

---

### Task 2: Token và primitive

**Files:**
- Modify: `web/src/index.css`
- Create: `web/src/components/ui/icon.tsx`
- Create: `web/src/components/ui/button.tsx`
- Create: `web/src/components/ui/badge.tsx`
- Create: `web/src/components/ui/field.tsx`
- Create: `web/src/components/ui/progress.tsx`
- Create: `web/src/components/ui/charts.tsx`
- Create: `web/src/lib/status.ts`
- Modify: `web/src/lib/contrast.test.ts`
- Test: `web/src/lib/status.test.ts`

**Interfaces:**
- Produces: `IconName` union + `<Icon name size className />`.
- Produces: `<Button variant size loading icon />`, `<Badge tone>`, `<Field>`, `<Input>`, `<Select>`, `<Textarea>`, `<Switch>`, `<ProgressBar value>`, `<ProgressRing value size>`.
- Produces: `BarChart` và `Sparkline` trong `components/ui/charts.tsx` (dùng token, SVG thuần).
- Produces: `statusBadge(status)`, `levelBadge(level)`, `kindLabel(kind)` trong `lib/status.ts`.

- [ ] **Step 1: Viết test logic badge**

```ts
import { describe, expect, it } from "vitest";
import { kindLabel, levelBadge, statusBadge } from "./status";

describe("statusBadge", () => {
  it("maps item statuses to tones", () => {
    expect(statusBadge("draft").tone).toBe("warn");
    expect(statusBadge("published").tone).toBe("ok");
    expect(statusBadge("archived").tone).toBe("muted");
  });
  it("maps levels", () => {
    expect(levelBadge("expert").label).toBe("expert");
  });
  it("maps kinds", () => {
    expect(kindLabel("question")).toBe("Trắc nghiệm");
  });
});
```

- [ ] **Step 2: Thêm token**

Trong `index.css`, thêm vào `:root` và dark:

```css
:root {
  --surface-2: #f1ede4;
  --line-strong: #b9b09a;
  --ok-soft: #e2f0e7;
  --warn-soft: #f6ead2;
  --danger-soft: #f8e3e0;
}
@media (prefers-color-scheme: dark) {
  :root {
    --surface-2: #26241e;
    --line-strong: #4a463a;
    --ok-soft: #1c3327;
    --warn-soft: #3a2d18;
    --danger-soft: #3d1d1a;
  }
}
.admin {
  --bg: #f7f7f8;
  --surface: #ffffff;
  --surface-2: #f1f2f4;
  --line: #e4e4e7;
  --line-strong: #c9cad0;
  --fg: #18181b;
  --muted: #5f6068;
}
.dark .admin {
  --bg: #0f0f11;
  --surface: #17171a;
  --surface-2: #1f1f24;
  --line: #2b2b31;
  --line-strong: #3f3f47;
  --fg: #f4f4f5;
  --muted: #a1a1aa;
}
@theme inline {
  --color-surface-2: var(--surface-2);
  --color-line-strong: var(--line-strong);
  --color-ok-soft: var(--ok-soft);
  --color-warn-soft: var(--warn-soft);
  --color-danger-soft: var(--danger-soft);
}
```

- [ ] **Step 3: Viết `Icon`**

```tsx
const PATHS = {
  home: "M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5",
  layers: "M12 3 3 8l9 5 9-5-9-5ZM3 13l9 5 9-5",
  file: "M6 2h8l4 4v16H6V2Zm8 0v4h4",
  check: "m4 12 5 5L20 6",
  users: "M16 21v-2a4 4 0 0 0-8 0v2M12 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  book: "M4 5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 1-2-2V5Z",
  chart: "M4 20V10m6 10V4m6 16v-7m6 7V8",
  search: "m21 21-4.3-4.3M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6 6 18",
  trash: "M4 7h16M9 7V4h6v3m-8 0 1 14h8l1-14",
  edit: "m4 20 4-1 11-11-3-3L5 16l-1 4Z",
  play: "m8 5 11 7-11 7V5Z",
  flame: "M12 22c4 0 7-3 7-7 0-5-4-7-4-11-3 2-4 5-4 7-1-1-2-2-2-4-2 3-4 5-4 8 0 4 3 7 7 7Z",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-3a8 8 0 0 1-.1 1.2l2 1.5-2 3.5-2.4-1a8 8 0 0 1-2 1.2L15 21h-6l-.5-2.6a8 8 0 0 1-2-1.2l-2.4 1-2-3.5 2-1.5A8 8 0 0 1 4 12c0-.4 0-.8.1-1.2l-2-1.5 2-3.5 2.4 1a8 8 0 0 1 2-1.2L9 3h6l.5 2.6a8 8 0 0 1 2 1.2l2.4-1 2 3.5-2 1.5c.1.4.1.8.1 1.2Z",
  sun: "M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m11.4 0 1.4 1.4M4.9 4.9l1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z",
  chevron: "m9 6 6 6-6 6",
} as const;
export type IconName = keyof typeof PATHS;
```

`<Icon>` render `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden>`.

- [ ] **Step 4: Viết Button/Badge/Field/Progress**

`Button` giữ variant cũ, thêm `size: "sm" | "md" | "lg"`, `loading` hiện spinner SVG và `disabled`. `Badge` tone `ok|warn|danger|muted|accent`. `Field` nhận `label, hint, error, id`; input/select/textarea nhận `invalid` và `aria-describedby`.

`charts.tsx` tối thiểu:

```tsx
export function BarChart({ data, height = 140 }: { data: { date: string; reviews: number }[]; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.reviews));
  return (
    <svg viewBox={`0 0 ${Math.max(320, data.length * 24)} ${height}`} role="img" className="w-full">
      {data.map((d, i) => {
        const h = (d.reviews / max) * (height - 24);
        return <rect key={d.date} x={i * 24 + 4} y={height - 20 - h} width={16} height={h} rx={3} className="fill-accent" />;
      })}
    </svg>
  );
}

export function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const points = values.map((v, i) => `${i * 10},${20 - (v / max) * 18}`).join(" ");
  return <svg viewBox="0 0 100 22" className="h-6 w-24" aria-hidden><polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" /></svg>;
}
```

- [ ] **Step 5: Cập nhật contrast test**

Thêm các cặp: `["fg","surface-2"]`, `["muted","surface-2"]`, `["fg","ok-soft"]`, `["fg","warn-soft"]`, `["fg","danger-soft"]`. Với admin token, test đọc `.admin` block và lặp lại các cặp chính. Nếu cặp nào dưới 4.5, chỉnh màu token cho đạt.

- [ ] **Step 6: Chạy test**

```bash
pnpm --dir web test -- src/lib/status.test.ts src/lib/contrast.test.ts
pnpm --dir web run typecheck
```
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add web/src/index.css web/src/components/ui web/src/lib/status.ts web/src/lib/status.test.ts web/src/lib/contrast.test.ts
git commit -m "feat(admin): tokens, icons and primitive components"
```

---

### Task 3: DataTable và logic bảng

**Files:**
- Create: `web/src/lib/table.ts`
- Test: `web/src/lib/table.test.ts`
- Create: `web/src/components/admin/DataTable.tsx`
- Create: `web/src/components/admin/Pagination.tsx`
- Create: `web/src/components/admin/Toolbar.tsx`
- Create: `web/src/components/admin/EmptyState.tsx`
- Create: `web/src/components/admin/Skeleton.tsx`

**Interfaces:**
- `Column<T>` = `{key: string, header: string, width?: string, align?: "left"|"right", sortValue?: (row: T) => string|number, render: (row: T) => ReactNode}`.
- `<DataTable rows rowKey columns selectable selected onSelectedChange onRowClick loading empty sort onSort />`.
- `sortRows(rows, getter, direction)`; `toggleSelected(selected, id, checked)`; `selectAllVisible(rows, selected, checked)`; `pageSlice(rows, page, size)`.

- [ ] **Step 1: Viết test**

```ts
import { describe, expect, it } from "vitest";
import { pageSlice, selectAllVisible, sortRows, toggleSelected } from "./table";

const rows = [{ id: 1, n: 3 }, { id: 2, n: 1 }, { id: 3, n: 2 }];

describe("table helpers", () => {
  it("sorts without mutating", () => {
    const sorted = sortRows(rows, (r) => r.n, "asc");
    expect(sorted.map((r) => r.n)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.n)).toEqual([3, 1, 2]);
  });
  it("toggles one id", () => {
    const next = toggleSelected(new Set([1]), 2, true);
    expect([...next]).toEqual([1, 2]);
    expect([...toggleSelected(next, 1, false)]).toEqual([2]);
  });
  it("selects every visible row", () => {
    expect([...selectAllVisible(rows, new Set([9]), true)]).toEqual([9, 1, 2, 3]);
    expect([...selectAllVisible(rows, new Set([9, 1]), false)]).toEqual([9, 2, 3]);
  });
  it("slices pages and clamps the last page", () => {
    expect(pageSlice(rows, 1, 2).map((r) => r.id)).toEqual([3]);
    expect(pageSlice(rows, 9, 2).map((r) => r.id)).toEqual([]);
  });
});
```

- [ ] **Step 2: Viết helper + component**

`DataTable` dùng `<table className="w-full text-[13px]">`, `thead` sticky `top-0 z-10 bg-surface-2`, hàng `h-10 border-b border-line hover:bg-surface-2`, checkbox cột đầu khi `selectable`, header sortable là `<button>` với `aria-sort`. `loading` render 5 hàng `<Skeleton>`; `rows.length === 0` render `EmptyState`.

- [ ] **Step 3: Chạy test**

```bash
pnpm --dir web test -- src/lib/table.test.ts
pnpm --dir web run typecheck
```
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add web/src/lib/table.ts web/src/lib/table.test.ts web/src/components/admin
git commit -m "feat(admin): shared data table, toolbar and pagination"
```

---

### Task 4: Dialog, drawer, confirm, toast, command palette

**Files:**
- Create: `web/src/components/ui/Modal.tsx`
- Create: `web/src/components/ui/Drawer.tsx`
- Create: `web/src/components/ui/Confirm.tsx`
- Create: `web/src/components/ui/Toast.tsx`
- Create: `web/src/lib/command.ts`
- Test: `web/src/lib/command.test.ts`
- Create: `web/src/components/admin/CommandPalette.tsx`
- Create: `web/src/hooks/useTheme.ts`
- Create: `web/src/components/ui/ThemeToggle.tsx`
- Modify: `web/src/main.tsx`

**Interfaces:**
- `useConfirm(): (opts: {title, body?, confirmLabel?, tone?}) => Promise<boolean>`.
- `useToast(): {show(message, tone?)}`.
- `Command` = `{id, label, hint?, group, icon?, run: () => void}`; `filterCommands(commands, query): Command[]`.
- `useTheme(): {theme: "light"|"dark"|"system", resolved: "light"|"dark", setTheme}`.
- `<ThemeToggle />` dùng `useTheme`; Plan C tái sử dụng, không tạo lại.

- [ ] **Step 1: Viết test lọc lệnh**

```ts
import { describe, expect, it } from "vitest";
import { filterCommands } from "./command";

const commands = [
  { id: "a", label: "Tạo nguồn mới", group: "Hành động", run: () => {} },
  { id: "b", label: "Mở duyệt nháp", group: "Điều hướng", run: () => {} },
  { id: "c", label: "Quản lý tài khoản", group: "Điều hướng", run: () => {} },
];

describe("filterCommands", () => {
  it("returns everything for an empty query", () => {
    expect(filterCommands(commands, "  ")).toHaveLength(3);
  });
  it("matches case-insensitively and ignores accents", () => {
    expect(filterCommands(commands, "duyet").map((c) => c.id)).toEqual(["b"]);
    expect(filterCommands(commands, "TAI KHOAN").map((c) => c.id)).toEqual(["c"]);
  });
  it("ranks prefix matches first", () => {
    expect(filterCommands(commands, "o").map((c) => c.id)[0]).toBe("b");
  });
});
```

- [ ] **Step 2: Viết `filterCommands`**

Chuẩn hoá bằng `normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()`; tính `score = label.startsWith(q) ? 2 : label.includes(q) ? 1 : 0`; lọc score > 0; sort score desc rồi label.

- [ ] **Step 3: Viết Modal/Drawer**

```tsx
export function Modal({ open, onClose, title, children, footer, size = "md" }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} onCancel={onClose} onClose={onClose}
      className={`m-auto w-[min(100vw-2rem,var(--modal-w))] rounded-lg border border-line bg-surface p-0 text-fg backdrop:bg-black/40`}
      style={{ "--modal-w": size === "lg" ? "1120px" : "560px" } as CSSProperties}>
      <header className="flex h-12 items-center justify-between border-b border-line px-4">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label="Đóng"><Icon name="close" /></Button>
      </header>
      <div className="max-h-[75vh] overflow-auto p-4">{children}</div>
      {footer ? <footer className="flex justify-end gap-2 border-t border-line p-3">{footer}</footer> : null}
    </dialog>
  );
}
```

`Drawer` cùng cơ chế, `dialog` neo phải bằng `ml-auto h-dvh w-[480px] max-w-[92vw]`, header/footer cố định, body cuộn.

- [ ] **Step 4: Viết Toast/Confirm + provider**

`ToastProvider` giữ mảng `{id, message, tone}` trong state, render `fixed bottom-4 right-4 z-50` với `role="status"`; tự xoá sau 4s. `ConfirmProvider` giữ một promise resolver, render `Modal` với hai nút.

Bọc trong `main.tsx`:

```tsx
<ToastProvider>
  <ConfirmProvider>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </ConfirmProvider>
</ToastProvider>
```

- [ ] **Step 5: Command palette + theme**

`CommandPalette` đăng ký `keydown` toàn cục `(e.metaKey || e.ctrlKey) && e.key === "k"`, mở `Modal`, input tự focus, `aria-activedescendant`, mũi tên đổi index, Enter chạy. Danh sách lệnh lấy từ `useNavigate()` (7 route admin + khu học) và callback mở drawer tạo nguồn (truyền qua context hoặc custom event `admin:new-source`).

`useTheme` đọc `localStorage["theme"] ?? "system"`, trả thêm `resolved`, áp `document.documentElement.classList.toggle("dark", resolved)`, lắng nghe `matchMedia("(prefers-color-scheme: dark)")` khi `system`. `ThemeToggle` là nút icon `sun`/`moon` với `aria-label` rõ.

- [ ] **Step 6: Chạy test + typecheck**

```bash
pnpm --dir web test -- src/lib/command.test.ts
pnpm --dir web run typecheck
```

- [ ] **Step 7: Commit**

```bash
git add web/src/components/ui web/src/components/admin/CommandPalette.tsx web/src/lib/command.ts web/src/lib/command.test.ts web/src/hooks/useTheme.ts web/src/main.tsx
git commit -m "feat(admin): dialogs, drawer, toasts, confirm and command palette"
```

---

### Task 5: Admin shell

**Files:**
- Create: `web/src/components/admin/nav.ts`
- Create: `web/src/components/admin/Topbar.tsx`
- Rewrite: `web/src/components/AdminLayout.tsx`
- Modify: `web/src/routes.tsx` (nếu cần thêm route)
- Modify: `web/src/api/endpoints.ts`, `web/src/api/types.ts`

**Interfaces:**
- `NAV_GROUPS: {label: string, items: {to, label, icon: IconName, end?: boolean}[]}[]`.
- `AdminLayout` render `.admin` scope, sidebar 240px, topbar 56px, `<Outlet />` trong `<main className="mx-auto w-full max-w-[1600px] px-6 py-6">`.

- [ ] **Step 0: Thêm client tổng quan**

```ts
// endpoints.ts
overview: () => api.get<AdminOverview>("/api/admin/overview"),

// types.ts
export type AdminOverview = Res<"/api/admin/overview", "get">;
```

Task 6 dùng lại method này; đừng thêm lần hai.

- [ ] **Step 1: Khai báo nav**

```ts
export const NAV_GROUPS = [
  { label: "Nội dung", items: [
    { to: "/admin", label: "Tổng quan", icon: "home", end: true },
    { to: "/admin/sources", label: "Nguồn & sinh", icon: "layers" },
    { to: "/admin/drafts", label: "Duyệt nháp", icon: "check" },
    { to: "/admin/items", label: "Items", icon: "file" },
    { to: "/admin/topics", label: "Chủ đề", icon: "book" },
  ]},
  { label: "Đề", items: [
    { to: "/admin/exams", label: "Đề kiểm tra", icon: "target" },
  ]},
  { label: "Hệ thống", items: [
    { to: "/admin/users", label: "Tài khoản", icon: "users" },
  ]},
] as const;
```

- [ ] **Step 2: Viết layout**

- Sidebar: `hidden lg:flex lg:flex-col`, logo "Quizz" + "Console", nav nhóm, item `h-9 rounded-md px-2 text-[13px]` với `Icon` 16; active `bg-accent-soft text-fg` + `before` vạch 2px.
- Footer sidebar: username, `ThemeToggle`, đăng xuất.
- Topbar: breadcrumb từ `useLocation()` (map segment → label), ô search `⌘K`, badge số nháp (query `admin.items({status:"draft", limit:1})` không cho tổng; dùng `admin.overview`), avatar.
- `<1024px`: nút menu mở `Drawer` chứa nav.
- Bọc `<div className="admin min-h-dvh bg-bg text-fg">`.

- [ ] **Step 3: Chạy app, kiểm bằng mắt**

```bash
make web
```
Mở `/admin`, xác nhận sidebar/topbar, nav active, theme toggle.

- [ ] **Step 4: Commit**

```bash
git add web/src/components/AdminLayout.tsx web/src/components/admin/nav.ts web/src/components/admin/Topbar.tsx
git commit -m "feat(admin): console shell with grouped navigation and topbar"
```

---

### Task 6: Tổng quan, chủ đề, tài khoản

**Files:**
- Rewrite: `web/src/pages/admin/Overview.tsx`
- Rewrite: `web/src/pages/admin/Topics.tsx`
- Rewrite: `web/src/pages/admin/Users.tsx`
- Modify: `web/src/api/endpoints.ts`, `web/src/api/types.ts`
- Test: `web/src/lib/status.test.ts` (đã có)

**Interfaces:**
- `adminApi.overview()` → type `AdminOverview` từ OpenAPI.
- `adminApi.items` giữ nguyên.

- [ ] **Step 1: Xác nhận endpoint client**

`adminApi.overview()` và type `AdminOverview` đã được thêm ở Task 5 Step 0. Nếu Task 5 chưa làm, thêm đúng hai dòng đó trước khi dựng Overview.

- [ ] **Step 2: Overview**

Bố cục:

```tsx
<div className="grid gap-6">
  <PageHeader title="Tổng quan" description="Trạng thái nội dung và hoạt động 7 ngày" />
  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
    <StatCard label="Nháp chờ duyệt" value={data.drafts} icon="check" href="/admin/drafts" />
    <StatCard label="Job đang chạy" value={data.jobs_active} icon="layers" href="/admin/sources" />
    <StatCard label="Item đã xuất bản" value={data.published_items} icon="file" href="/admin/items?status=published" />
    <StatCard label="Tài khoản hoạt động" value={data.users_active} icon="users" href="/admin/users" />
  </div>
  <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
    <Card><h2>Hoạt động ôn tập</h2><BarChart data={data.reviews_7d} /></Card>
    <Card><h2>Job gần đây</h2>{data.recent_jobs.map(JobRow)}</Card>
  </div>
</div>
```

`StatCard` là component nhỏ trong file (icon, số 32px, label 12px, link "Mở").

- [ ] **Step 3: Topics**

`DataTable` cột: Tên (input inline), Slug (mono), Items (badge draft/published/archived), Hành động (Đổi tên, Xoá). Tạo mới bằng toolbar "Thêm chủ đề" mở `Modal`. Xoá qua `useConfirm`.

- [ ] **Step 4: Users**

`DataTable` cột: Tên, Vai trò (Badge), Trạng thái, Thẻ mới/ngày, Lần đăng nhập? (không có dữ liệu → bỏ), Hành động. Tạo user trong `Drawer` (username, password, role). Hàng mở `Drawer` sửa: role, `daily_new_limit`, đổi mật khẩu, khoá/mở khoá có confirm.

- [ ] **Step 5: Kiểm bằng mắt + typecheck**

```bash
pnpm --dir web run typecheck
```
Mở `/admin`, `/admin/topics`, `/admin/users`; thử tạo/sửa/xoá có confirm.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/admin/Overview.tsx web/src/pages/admin/Topics.tsx web/src/pages/admin/Users.tsx web/src/api/endpoints.ts web/src/api/types.ts
git commit -m "feat(admin): overview, topics and users screens"
```

---

### Task 7: Items và Drafts

**Files:**
- Rewrite: `web/src/pages/admin/Items.tsx`
- Rewrite: `web/src/pages/admin/Drafts.tsx`
- Create: `web/src/components/admin/ItemEditor.tsx`
- Create: `web/src/components/admin/DuplicatePanel.tsx`
- Create: `web/src/components/admin/ItemDrawer.tsx`
- Create: `web/src/lib/itemText.ts`
- Modify: `web/src/lib/status.ts`
- Modify: `web/src/components/ExamBuilder.tsx`, `web/src/pages/admin/Exams.tsx`
- Delete: `web/src/components/ItemViews.tsx`
- Test: `web/src/lib/itemText.test.ts`

**Interfaces:**
- `ItemEditor` props `{item: AdminItem, onSaved: (item: AdminItem) => void}`; render form theo `item.kind`; nút Lưu gọi `adminApi.patchItem` với `force` khi admin xác nhận cảnh báo.
- `DuplicatePanel` props `{matches: Match[], blocking: boolean, onOpen: (itemId: number) => void}`.
- `ItemDrawer` props `{itemId: number | null, onClose: () => void}`; tự query `adminApi.item(id)` (thêm endpoint `GET /api/admin/items/{id}` đã có).

- [ ] **Step 1: Tách `itemTitle`**

Tạo `web/src/lib/itemText.ts` với `itemTitle(item)` (question → prompt, vocab → `word (pos)`, flashcard → front) và `itemSummary(item)`; test bằng dữ liệu 3 kind. Đổi import ở `ExamBuilder.tsx` và `pages/admin/Exams.tsx` sang `lib/itemText`, rồi xoá `components/ItemViews.tsx`. `ItemEditor`, `ItemDrawer`, `DuplicatePanel` dùng form mới, không import file cũ.

- [ ] **Step 2: Form theo kind**

- `flashcard`: `front` (input), `back` (textarea).
- `vocab`: `word`, `part_of_speech`, `meaning`, `ipa`, `examples` (mảng input + nút thêm/xoá).
- `question`: `type` (select mcq/true_false), `prompt` (textarea), `options` (mảng input + nút thêm/xoá/↑↓), mỗi option có radio chọn `answer`; `explanation` (textarea).
- Validate client: prompt/front/word không rỗng; ≥2 options; answer thuộc options; options không trùng. Hiện lỗi dưới field và chặn Lưu.
- Tab "JSON nâng cao" hiển thị `textarea` với `JSON.parse`; chuyển tab giữ state.
- Trước khi lưu, gọi `adminApi.checkDuplicate({...content, exclude_item_id: item.id})`; nếu `blocking` → chặn; nếu có match cảnh báo → `useConfirm` "Vẫn lưu?"; gửi `force: true` nếu đồng ý.

- [ ] **Step 3: Items page**

`DataTable` cột: checkbox, ID (mono), Tiêu đề (1 dòng truncate), Kind (Badge), Level, Chủ đề, Trạng thái, Ngày. Toolbar: search (client-side trên trang hiện tại), 4 select filter, bulk "Xuất bản"/"Lưu trữ" (gọi tuần tự, toast tổng kết). Phân trang server bằng `offset`; hiển thị "1–25 / tổng?" — API chưa trả tổng, dùng nút Trang trước/sau như hiện tại, ghi rõ trong docs (không bịa tổng).

- [ ] **Step 4: Drafts page**

Cùng DataTable nhưng cố định `status=draft`, thêm cột "Nguồn" (`source_id`), bulk publish, và nút "Bỏ tất cả" (confirm). Item row click mở `ItemDrawer`. Sau publish/archive: invalidate `qk.admin.itemsAll` + toast.

- [ ] **Step 5: Kiểm bằng mắt**

Mở `/admin/items`, sửa một câu hỏi: đổi đáp án, xoá option, thêm option, lưu; thử tạo trùng để thấy cảnh báo. Mở `/admin/drafts`, publish 2 item, archive 1.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/admin/Items.tsx web/src/pages/admin/Drafts.tsx web/src/components/admin web/src/lib/itemText.ts web/src/lib/itemText.test.ts web/src/components/ExamBuilder.tsx web/src/pages/admin/Exams.tsx
git rm web/src/components/ItemViews.tsx
git commit -m "feat(admin): item tables and kind-specific editors with duplicate checks"
```

---

### Task 8: Nguồn, job và modal duyệt

**Files:**
- Rewrite: `web/src/pages/admin/Sources.tsx`
- Create: `web/src/components/admin/SourceDrawer.tsx`
- Create: `web/src/components/admin/JobForm.tsx`
- Create: `web/src/components/admin/ReviewModal.tsx`
- Create: `web/src/components/admin/CandidateEditor.tsx`
- Create: `web/src/lib/jobs.ts` (mở rộng)
- Test: `web/src/lib/jobs.test.ts`

**Interfaces:**
- `adminApi.candidates(jobId)`, `adminApi.patchCandidate(jobId, cid, body)`, `adminApi.discardCandidate(jobId, cid)`, `adminApi.commitJob(jobId, body)`.
- `ReviewModal` props `{jobId: number, open: boolean, onClose: () => void}`.

- [ ] **Step 1: Mở rộng client API**

```ts
candidates: (jobId: number) =>
  api.get<Candidate[]>(`/api/admin/jobs/${jobId}/candidates`),
patchCandidate: (jobId: number, cid: number, body: CandidatePatch) =>
  api.patch<Candidate>(`/api/admin/jobs/${jobId}/candidates/${cid}`, body),
discardCandidate: (jobId: number, cid: number) =>
  api.delete(`/api/admin/jobs/${jobId}/candidates/${cid}`),
commitJob: (jobId: number, body: CommitBody) =>
  api.post<CommitResult>(`/api/admin/jobs/${jobId}/commit`, body),
```

- [ ] **Step 2: Trang Sources**

Hai cột `xl:grid-cols-[1.1fr_1fr]`:

- Trái: toolbar "Tạo nguồn" mở `SourceDrawer` (tabs text/url/pdf như hiện tại, nhưng trong drawer), danh sách nguồn dạng bảng nhỏ (ID, kind, chars, ngày, nút "Sinh từ nguồn này"), search client-side.
- Phải: `JobForm` khi đã chọn nguồn (chủ đề, kind, counts theo level, preview 500 ký tự), nút "Tạo job".
- Dưới: bảng job (`DataTable`): ID, nguồn, chủ đề, trạng thái, tiến độ (`generated/total`), thời gian, hành động "Duyệt N câu" khi `succeeded`. Poll 2s khi có job active.

- [ ] **Step 3: Modal duyệt**

```tsx
export function ReviewModal({ jobId, open, onClose }: Props) {
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({
    queryKey: ["admin", "candidates", jobId],
    queryFn: () => adminApi.candidates(jobId),
    enabled: open,
  });
  const [publish, setPublish] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [forced, setForced] = useState<Set<number>>(new Set());
  const [activeId, setActiveId] = useState<number | null>(null);
  const candidates = query.data ?? [];
  const active = candidates.find((c) => c.id === activeId) ?? candidates[0];

  useEffect(() => {
    if (!query.data) return;
    setSelected(new Set(query.data.filter((c) => !c.blocking).map((c) => c.id)));
    setActiveId(query.data[0]?.id ?? null);
  }, [query.data]);

  const commit = useMutation({
    mutationFn: (forcedIds: Set<number>) =>
      adminApi.commitJob(jobId, {
        publish,
        items: candidates.map((c) => ({
          candidate_id: c.id,
          include: selected.has(c.id),
          force: forcedIds.has(c.id),
        })),
      }),
    onSuccess: (result) => {
      toast.show(`Đã lưu ${result.saved} câu, bỏ ${result.skipped.length} câu trùng`);
      void client.invalidateQueries({ queryKey: qk.admin.itemsAll });
      void client.invalidateQueries({ queryKey: qk.admin.jobs });
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 422) {
        setForced(new Set(selected));
        toast.show("Có câu tương tự câu đã có. Bấm Lưu lần nữa để giữ.", "warn");
        return;
      }
      toast.show(messageFor(error), "danger");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Duyệt job #${jobId}`}
      footer={
        <>
          <label className="mr-auto flex items-center gap-2 text-[13px]">
            <input
              type="checkbox"
              checked={publish}
              onChange={(event) => setPublish(event.target.checked)}
            />
            Xuất bản ngay
          </label>
          <Button variant="secondary" onClick={onClose}>Đóng</Button>
          <Button
            disabled={selected.size === 0 || commit.isPending}
            onClick={() => commit.mutate(forced)}
          >
            Lưu {selected.size} câu
          </Button>
        </>
      }
    >
      <div className="grid h-[70vh] grid-cols-[380px_1fr] gap-4">
        <ol className="overflow-auto border-r border-line pr-2">
          {candidates.map((candidate) => (
            <li key={candidate.id} className="flex items-start gap-2 border-b border-line p-2">
              <input
                type="checkbox"
                aria-label={`Chọn câu ${candidate.id}`}
                checked={selected.has(candidate.id)}
                onChange={(event) => {
                  const next = new Set(selected);
                  if (event.target.checked) next.add(candidate.id);
                  else next.delete(candidate.id);
                  setSelected(next);
                }}
              />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setActiveId(candidate.id)}>
                <span className="flex items-center gap-2 text-[12px] text-muted">
                  #{candidate.id}
                  <Badge tone="muted">{candidate.level}</Badge>
                  {candidate.blocking ? (
                    <Badge tone="danger">Trùng câu đã có</Badge>
                  ) : candidate.similar.length > 0 ? (
                    <Badge tone="warn">Giống {Math.round(candidate.similar[0].similarity * 100)}%</Badge>
                  ) : null}
                </span>
                <span className="block truncate">{itemTitle(candidate)}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="overflow-auto">
          {active ? (
            <CandidateEditor
              key={active.id}
              jobId={jobId}
              candidate={active}
              onSaved={(next) =>
                client.setQueryData(["admin", "candidates", jobId], (old: Candidate[] | undefined) =>
                  old?.map((c) => (c.id === next.id ? next : c)) ?? old,
                )
              }
              onDiscard={() => {
                void adminApi.discardCandidate(jobId, active.id).then(() => {
                  setSelected((current) => {
                    const next = new Set(current);
                    next.delete(active.id);
                    return next;
                  });
                  void client.invalidateQueries({ queryKey: ["admin", "candidates", jobId] });
                });
              }}
            />
          ) : (
            <EmptyState title="Không còn câu nào" body="Tất cả candidate đã được xử lý." />
          )}
        </div>
      </div>
    </Modal>
  );
}
```

- Danh sách: mỗi dòng checkbox, `#id`, badge level, 1 dòng title, badge trùng (đỏ "Trùng #12", vàng "Giống 94% #34"), trạng thái.
- Chọn item → `CandidateEditor` (dùng lại logic form của `ItemEditor` nhưng props candidate + PATCH debounce 400ms; hiện "Đang lưu…/Đã lưu").
- Bỏ câu: `discardCandidate`, xoá khỏi list.
- Duplicate panel: match list, nút "Xem câu gốc" mở `ItemDrawer`.
- Commit: gửi mảng `{candidate_id, include: selected.has(id), force: forced.has(id)}`. Nếu 422 với matches → mở `Confirm` "Vẫn lưu câu tương tự?"; đồng ý thì thêm id vào `forced` và gửi lại. Thành công: toast `Đã lưu N câu, bỏ M câu trùng`, invalidate drafts/items/jobs, đóng modal.

- [ ] **Step 4: Tự mở modal**

`JobWatcher` hiện tại thay bằng query job; khi `status` chuyển sang `succeeded` và `reviewed_at == null`, `useEffect` gọi `setReviewJob(id)` một lần (dùng ref để không mở lại sau khi đóng).

- [ ] **Step 5: Test jobs lib**

Cập nhật `web/src/lib/jobs.test.ts`: thêm `progressOf(job)` trả `{done, total, percent}` từ `result.generated` và `params.levels`; test 0/50/100%.

- [ ] **Step 6: Kiểm bằng mắt**

Với seed data: tạo nguồn → tạo job (cần gateway thật; nếu không có, xác nhận job `failed` hiện lỗi rõ). Với job `succeeded` có sẵn trong DB, mở modal, sửa đáp án, bỏ 1 câu, lưu draft.

- [ ] **Step 7: Commit**

```bash
git add web/src/pages/admin/Sources.tsx web/src/components/admin web/src/lib/jobs.ts web/src/lib/jobs.test.ts web/src/api/endpoints.ts
git commit -m "feat(admin): source/job workspace and candidate review modal"
```

---

### Task 9: Đề kiểm tra

**Files:**
- Rewrite: `web/src/pages/admin/Exams.tsx`
- Rewrite: `web/src/components/ExamBuilder.tsx`
- Create: `web/src/components/admin/ExamPreview.tsx`
- Test: `web/src/lib/examBuilder.test.ts` (giữ + bổ sung)

**Interfaces:**
- `ExamBuilder` giữ hành vi hiện tại (preview, replace, shortages) nhưng bố cục hai cột và dùng primitive mới.

- [ ] **Step 1: Bố cục**

`grid xl:grid-cols-[1fr_1.2fr]`: trái là form cấu hình (title, rows dạng bảng nhỏ, prefer weak, totals, nút Xem trước/Tạo); phải là preview danh sách câu với nút "Đổi câu" từng dòng. Shortages hiển thị ngay dưới dòng tương ứng bằng `text-danger` + `Badge tone="danger"`.

- [ ] **Step 2: Danh sách đề**

`DataTable`: Tiêu đề, Trạng thái (Badge), Số câu, Ngày tạo, Hành động (Xem câu → Drawer, Publish/Archive/Delete có confirm). `Xem câu` render `<ol>` với level + title, nút đổi câu nếu đề draft.

- [ ] **Step 3: Kiểm bằng mắt**

Tạo đề từ 3 dòng, xem preview, đổi 1 câu, tạo nháp, publish, archive. Thử thiếu câu để thấy lỗi đúng dòng.

- [ ] **Step 4: Commit**

```bash
git add web/src/pages/admin/Exams.tsx web/src/components/ExamBuilder.tsx web/src/components/admin/ExamPreview.tsx web/src/lib/examBuilder.test.ts
git commit -m "feat(admin): two-column exam builder and exam table"
```

---

### Task 10: E2E, tài liệu, dọn dẹp

**Files:**
- Modify: `web/e2e/admin-basic.spec.ts`, `admin-exam.spec.ts`, `admin-sources.spec.ts`
- Modify: `docs/architecture/frontend.md`, `docs/huong-dan-su-dung.md`
- Modify: `web/scripts/check-contract.mjs` (nếu còn thiếu operation)

- [ ] **Step 1: Cập nhật selector**

Các test hiện tại dùng text/role; đổi theo cấu trúc mới: `getByRole("navigation", {name: "Điều hướng quản trị"})`, `getByRole("table")`, `getByRole("dialog")`. Thêm test:

```ts
test("admin edits a question answer through the form", async ({ page }) => {
  await page.goto("/admin/items?kind=question");
  await page.getByRole("row").nth(1).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Đáp án" }).nth(1).check();
  await dialog.getByRole("button", { name: "Lưu" }).click();
  await expect(page.getByRole("status")).toContainText("Đã lưu");
});
```

- [ ] **Step 2: Chạy e2e**

```bash
make e2e
```
Expected: PASS (stack có API + web).

- [ ] **Step 3: Cập nhật docs**

`docs/architecture/frontend.md`: thêm mục component admin, bảng/route, token mới, `<dialog>` baseline.
`docs/huong-dan-su-dung.md`: mô tả màn hình mới, bulk action, modal duyệt, check trùng.

- [ ] **Step 4: Chạy check toàn bộ**

```bash
pnpm --dir web run typecheck
pnpm --dir web test
pnpm --dir web run build
pnpm --dir web run check:contract
```
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add web docs
git commit -m "test(admin): update e2e coverage and document the console"
```

---

## Self-review notes

- Spec §8.1 token → Task 2.
- Spec §8.2 component → Task 2–4.
- Spec §8.3 shell → Task 5.
- Spec §8.4 từng màn → Task 6–9.
- Spec §8.5 review modal → Task 8.
- Spec §9 frontend tests → Task 3, 4, 8, 10.
- Spec §10 docs → Task 10.
