# Thứ tự thực thi còn lại

Nhánh: `feat/platform-upgrade`. Plan A đã xong và đã commit; Plan B mới xong Task 1;
Plan C chưa bắt đầu.

| Thứ tự | Plan | File | Trạng thái |
|---|---|---|---|
| 1 | Admin console | [`2026-11-16-admin-console.md`](2026-11-16-admin-console.md) | Task 1 xong (`76fd09d`); làm Task 2 → 10 |
| 2 | Study app | [`2026-11-16-study-app.md`](2026-11-16-study-app.md) | Chưa bắt đầu; chạy sau Plan B |

## Trước khi bắt đầu

```bash
cd /home/thangtm/workspaces/mysource/quizzes-and-flashcards
git switch feat/platform-upgrade
make db-extensions      # đã chạy trên máy này; bỏ qua nếu extension đã có
make migrate
cd web && pnpm install
```

Trạng thái hiện tại: 214 backend test pass; `make check-backend`, web `typecheck` và `build`
xanh; `check:contract` 46 operation.

## Quy ước khi thực thi

- Mỗi task tự chạy test của nó; không gộp nhiều task vào một commit.
- `pnpm --dir web run typecheck` và `pnpm --dir web test` sau mỗi task UI.
- `make check-backend` sau mỗi task backend.
- Task nào sửa API thì chạy `make openapi` + `pnpm --dir web run gen:api`, rồi cập nhật
  `web/scripts/check-contract.mjs`.
- Không commit `docs/huong-dan-su-dung.md` nếu chủ dự án chưa xem; file đó đang untracked.
