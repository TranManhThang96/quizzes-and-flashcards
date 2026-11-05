# Hướng dẫn chạy dự án ở máy local

Tài liệu này mô tả hai cách chạy: **toàn bộ bằng Docker** (giống production, có container `web` và nginx) và **chế độ dev có hot reload** (uvicorn + Vite). Cả hai đều dùng chung cổng vào `http://127.0.0.1:8088`, vì API chỉ chấp nhận request ghi khi header `Origin` khớp `QUIZZ_APP_ORIGIN`.

## Yêu cầu

| Công cụ | Phiên bản | Kiểm tra |
|---|---|---|
| Docker Engine + Compose v2 | Docker 29+, Compose v2 | `docker compose version` |
| Node.js | `^24.0.0` | `node --version` |
| `uv` | bản mới | `uv --version` (cài: `curl -LsSf https://astral.sh/uv/install.sh \| sh`) |

Repo có ba thư mục: `backend/` (FastAPI, Alembic, worker), `web/` (React + Vite + PWA), `deploy/` (compose, nginx, smoke test).

## Cách 1 — Toàn bộ bằng Docker

Dựng `db`, `api`, `worker`, `web` bằng compose rồi thêm một nginx đứng thay nginx host để SPA và `/api` cùng một origin. Đây là cách sát production nhất.

### 1. Tạo `deploy/.env`

```bash
cd deploy
cp .env.example .env
```

Điền tối thiểu các biến sau (các biến khác giữ mặc định):

```dotenv
POSTGRES_PASSWORD=mat-khau-db-tu-dat
QUIZZ_APP_ORIGIN=http://127.0.0.1:8088
QUIZZ_ENVIRONMENT=dev
QUIZZ_COOKIE_SECURE=false
FORWARDED_ALLOW_IPS=<gateway cua bridge, xem buoc 2>
QUIZZ_LLM_BASE_URL=http://127.0.0.1:9/v1
QUIZZ_LLM_API_KEY=local
QUIZZ_LLM_MODEL=local
```

- `QUIZZ_COOKIE_SECURE=false` bắt buộc khi chạy qua HTTP thuần, nếu không trình duyệt không lưu cookie phiên.
- Ba biến `QUIZZ_LLM_*` chỉ cần giá trị bất kỳ để compose phân tích được; job sinh nội dung sẽ lỗi nếu không có gateway thật, phần còn lại của app không bị ảnh hưởng.

### 2. Lấy `FORWARDED_ALLOW_IPS`

```bash
cd deploy
docker compose up -d db
docker network inspect quizz_default \
  --format '{{(index .IPAM.Config 0).Gateway}}'
```

Dán kết quả (thường là `172.x.x.1`) vào `FORWARDED_ALLOW_IPS`. Không dùng `*`: từ khi có container `worker` và `web`, `*` cho phép container bất kỳ giả IP client dùng cho khóa đăng nhập.

### 3. Build, migrate, chạy

```bash
cd deploy
docker compose build
docker compose up -d db
docker compose run --rm api alembic upgrade head
docker compose up -d api worker web
```

Kiểm tra nhanh:

```bash
curl -s http://127.0.0.1:8000/api/health     # {"status":"ok"}
docker compose ps                            # api, db, web, worker deu Up (web healthy)
```

### 4. Tạo tài khoản admin

```bash
cd deploy
docker compose exec -e QUIZZ_ADMIN_PASSWORD='mat-khau-admin' \
  api python -m app.cli create-admin --username admin
```

Không truyền `QUIZZ_ADMIN_PASSWORD` thì CLI hỏi mật khẩu qua `getpass` (cần terminal tương tác).

### 5. Mở app ở một origin duy nhất

Container `web` publish `127.0.0.1:8080` nhưng chỉ phục vụ file tĩnh và trả `502` cho `/api` — đúng thiết kế. Cần một nginx đứng trước, và repo có sẵn nginx giả lập dùng chính cấu hình `deploy/nginx/quizz-api.conf`:

```bash
cd deploy
smoke/edge.sh up        # nginx 1.29.8 o http://127.0.0.1:8088
```

Mở `http://127.0.0.1:8088`, đăng nhập bằng tài khoản vừa tạo.

> `smoke/edge.sh` dùng `--network host` nên chỉ chạy trên Linux + Docker Engine; trên Docker Desktop cần cấu hình nginx host thủ công.

### 6. Dừng và dọn

```bash
cd deploy
smoke/edge.sh down
docker compose down          # giữ dữ liệu trong volume pgdata
docker compose down -v       # xóa luôn dữ liệu, dùng khi muốn làm lại từ đầu
```

Xem log: `docker compose logs -f api`, `docker compose logs -f worker`.

## Cách 2 — Dev có hot reload

Hai tiến trình: API chạy bằng `uv` trên cổng 8000, SPA chạy Vite trên cổng 8088 và proxy `/api` sang 8000.

### 1. Postgres cho dev

```bash
docker run -d --name quizz-devdb \
  -e POSTGRES_USER=quizz -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=quizz \
  -p 127.0.0.1:55432:5432 postgres:17.11-alpine

# Database riêng cho test backend (tên phải kết thúc bằng _test)
docker exec quizz-devdb createdb -U quizz quizz_test
```

Thêm `-v quizz-devdb:/var/lib/postgresql/data` nếu muốn dữ liệu tồn tại sau khi xóa container. Cổng `55432` chỉ mở trên loopback.

### 2. Backend

App đọc cấu hình từ biến môi trường (không đọc file `.env`), nên export trong shell đang chạy:

```bash
export QUIZZ_DATABASE_URL='postgresql+psycopg://quizz:dev@127.0.0.1:55432/quizz'
export QUIZZ_APP_ORIGIN='http://127.0.0.1:8088'
export QUIZZ_COOKIE_SECURE=false
export QUIZZ_ENVIRONMENT=dev

cd backend
uv sync
uv run alembic upgrade head

# Tao admin (bo qua neu da co)
QUIZZ_ADMIN_PASSWORD='mat-khau-admin' uv run python -m app.cli create-admin --username admin

uv run uvicorn app.main:create_app --factory --reload --host 127.0.0.1 --port 8000
```

Với `QUIZZ_ENVIRONMENT=dev`, tài liệu API ở `http://127.0.0.1:8000/api/docs`.

### 3. Frontend

Terminal khác:

```bash
cd web
npm ci
npm run dev -- --host 127.0.0.1 --port 8088 --strictPort
```

Mở `http://127.0.0.1:8088`. Phải đúng host và cổng này: Vite giữ nguyên header `Origin` khi proxy, và API từ chối request ghi có `Origin` khác `QUIZZ_APP_ORIGIN`.

### 4. Worker (tuỳ chọn)

Chỉ cần khi thử pipeline sinh nội dung. Không chạy worker thì job do admin tạo sẽ nằm ở trạng thái "Đang chờ".

```bash
cd backend
export QUIZZ_LLM_BASE_URL='http://127.0.0.1:9/v1'
export QUIZZ_LLM_API_KEY='local'
export QUIZZ_LLM_MODEL='local'
uv run python -m app.worker
```

## Cổng dùng trong local

| Cổng | Dịch vụ | Ghi chú |
|---|---|---|
| `8088` | Vite dev hoặc nginx giả lập (`edge.sh`) | Origin của app; mở bằng cổng này |
| `8000` | FastAPI | API + `/api/docs` khi `QUIZZ_ENVIRONMENT=dev` |
| `8080` | Container `web` | Chỉ file tĩnh; `/api` trả 502 |
| `55432` | Postgres dev/test | Chỉ loopback |
| `5432` | Postgres của compose | Không publish ra host |

## Tài khoản và dữ liệu

- Admin tạo bằng CLI ở trên; tài khoản người dùng tạo tại `/admin/users`.
- Chủ đề, item, đề tạo tại khu `/admin` (chủ đề → item → duyệt/xuất bản → đề).
- Người dùng mới chỉ thấy thẻ trong hàng đợi hôm nay theo `daily_new_limit` (mặc định 10).

## Chạy kiểm tra

Backend (cần Postgres test ở `127.0.0.1:55432`, database `quizz_test`):

```bash
docker run -d --name quizz-testdb --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_USER=quizz -e POSTGRES_PASSWORD=test -e POSTGRES_DB=quizz_test \
  -p 127.0.0.1:55432:5432 postgres:17.11-alpine

cd backend && uv run pytest -q --no-header -p no:cacheprovider
```

Kết quả tham chiếu: `186 passed`.

Nếu dùng container `quizz-devdb` ở Cách 2 thì đã có sẵn database `quizz_test`, không cần tạo container thứ hai (nhưng không chạy đồng thời hai container cùng bind cổng 55432). Đổi cổng thì đặt `QUIZZ_TEST_DATABASE_URL` cho khớp; fixture từ chối database không kết thúc bằng `_test`.

Frontend:

```bash
cd web
npm test              # Vitest cho src/lib và src/api: 48 test
npm run typecheck
npm run build         # tsc + vite build + check-pwa (cấm /api vào cache)
npm run check:contract
npm run check:api
```

E2E Playwright (cần stack Cách 1 đang chạy và một tài khoản admin):

```bash
cd web && npx playwright install chromium   # một lần

cd ..
E2E_ADMIN_USER=admin E2E_ADMIN_PASSWORD='mat-khau-admin' deploy/smoke/run-e2e.sh
```

Mỗi lượt chạy tạo dữ liệu mới trong database của stack; chỉ chạy trên stack dựng riêng.

Pre-commit:

```bash
uv run --project backend pre-commit install          # một lần
uv run --project backend pre-commit run --all-files  # cần web/node_modules đã cài
```

## Lỗi thường gặp

| Triệu chứng | Nguyên nhân và cách xử lý |
|---|---|
| `403` kèm thông báo Origin khi đăng nhập hoặc lưu | Mở app ở đúng `http://127.0.0.1:8088`, và `QUIZZ_APP_ORIGIN` phải trùng đúng origin đó (không có dấu `/` cuối) |
| Đăng nhập trả 200 nhưng `/api/auth/me` vẫn 401 | Thiếu `QUIZZ_COOKIE_SECURE=false` khi chạy HTTP, nên trình duyệt bỏ cookie |
| `429` khi đăng nhập | Khóa sau 5 lần sai trong 15 phút (theo cả username lẫn IP). Mở ngay: `docker compose exec -T db psql -U quizz -d quizz -c "delete from login_attempts where username = 'admin'"` |
| `error while interpolating ... required variable ... is missing` | Chưa có `deploy/.env`, hoặc thiếu `POSTGRES_PASSWORD`/`QUIZZ_APP_ORIGIN`/`FORWARDED_ALLOW_IPS`/`QUIZZ_LLM_*` |
| Mở `http://127.0.0.1:8080` thì SPA hiện nhưng `/api` trả 502 | Đúng thiết kế; dùng `smoke/edge.sh up` rồi mở cổng `8088` |
| `Bind for 127.0.0.1:55432 failed: port is already allocated` | Đã có `quizz-testdb`/`quizz-devdb` chạy: `docker ps` rồi dùng lại hoặc `docker rm -f` container cũ |
| `Port 8088 is already in use` | Tắt tiến trình cũ (`docker rm -f quizz-smoke-edge`, dừng `npm run dev`) hoặc đổi cổng và đổi `QUIZZ_APP_ORIGIN` tương ứng |
| Job sinh nội dung không chạy | Chưa bật `worker`, hoặc `QUIZZ_LLM_*` sai/không có gateway |

## Ghi chú về PWA

- Vite dev không đăng ký service worker; muốn thử PWA và màn offline thì chạy `npm run build && npm run preview` hoặc dùng Cách 1 (container `web`).
- Service worker chỉ precache app shell; `/api` luôn đi mạng. `npm run build` sẽ thất bại nếu điều này sai.
- Sau khi build lại, trình duyệt hiện "Có bản mới của ứng dụng"; bấm Tải lại để nhận bản mới.
