# Hướng dẫn chạy dự án ở máy local

Máy local dùng một chế độ duy nhất: **hạ tầng chạy bằng Docker ở stack dùng chung, ứng dụng chạy trực tiếp trên máy** để có hot reload.

- PostgreSQL, Redis và Garage chạy trong stack dùng chung `../vps-script/infra` (cùng stack với VPS). Repo này không tạo container database riêng.
- Backend chạy bằng `uv` + uvicorn ở `127.0.0.1:8000`.
- Web chạy bằng Vite ở `http://127.0.0.1:8088`; Vite proxy `/api` sang backend.
- `deploy/docker-compose.yml` chỉ dùng trên VPS: xem [Hướng dẫn chạy trên server](huong-dan-chay-server.md).

Mọi thao tác thường ngày nằm trong `Makefile` ở gốc repo. Chạy `make` hoặc `make help` để xem danh sách.

## Yêu cầu

| Công cụ | Phiên bản | Kiểm tra |
|---|---|---|
| Docker Engine + Compose v2 | Docker 29+, Compose v2 | `docker compose version` |
| Quyền dùng Docker | user trong group `docker` | `docker ps` (không cần sudo) |
| Node.js | `^24.0.0` | `node --version` |
| pnpm | 10.x (pin trong `web/package.json`) | `pnpm --version` (bật bằng `corepack enable pnpm`) |
| `uv` | bản mới | `uv --version` (cài: `curl -LsSf https://astral.sh/uv/install.sh \| sh`) |
| GNU make | 4.x | `make --version` |
| `curl` | bất kỳ | `curl --version` (dùng cho health check và `make e2e`) |

Repo có ba thư mục: `backend/` (FastAPI, Alembic, runner sinh nội dung), `web/` (React + Vite + PWA), `deploy/` (compose, nginx, backup, smoke test production).

## Chạy nhanh

```bash
make install      # lần đầu: uv sync + pnpm install
make db-check     # kiểm tra Postgres dùng chung + database test
make migrate      # alembic upgrade head
make admin        # lần đầu: tạo tài khoản admin

make api          # terminal 1: FastAPI ở :8000
make web          # terminal 2: Vite ở http://127.0.0.1:8088
```

Mở `http://127.0.0.1:8088`, đăng nhập bằng tài khoản vừa tạo.

## 1. Cài dependency

```bash
make install
```

Lệnh này chạy `uv sync --project backend` và `pnpm --dir web install --frozen-lockfile`. Sau đó, nếu muốn:

```bash
make hooks        # cài pre-commit hook
make install-e2e  # tải Chromium cho Playwright
```

## 2. Hạ tầng dùng chung (một lần cho cả máy)

Postgres, Redis và Garage thuộc stack `../vps-script/infra`, không phải repo này. Nếu máy đã có stack đó chạy thì bỏ qua bước `up`:

```bash
cd ../vps-script/infra
make init         # tạo .env với mật khẩu ngẫu nhiên; không ghi đè nếu đã có
make network      # tạo external network shared-net
make up           # shared-postgres, shared-redis, shared-garage, shared-garage-webui
make ps
```

Mỗi ứng dụng dùng một database và một user riêng. Tạo hai database cho repo này (mỗi lệnh in mật khẩu **một lần**, hãy lưu ngay):

```bash
make db-create NAME=quizz        # database ứng dụng
make db-create NAME=quizz_test   # database test (tên phải kết thúc bằng _test)
```

Từ máy local, hai database nằm sau cổng loopback của stack:

| Dịch vụ | Từ máy local | Từ container trong `shared-net` |
|---|---|---|
| PostgreSQL | `127.0.0.1:5432` | `shared-postgres:5432` |
| Redis (chưa dùng trong code) | `127.0.0.1:6379`, có mật khẩu | `shared-redis:6379` |
| Garage S3 (chưa dùng trong code) | `http://127.0.0.1:3900`, region `garage`, path-style | `http://shared-garage:3900` |

Cổng publish lấy từ `POSTGRES_PORT`/`REDIS_PORT` trong `infra/.env`; mặc định là `5432`/`6379`. Nếu máy đổi cổng, sửa `DB_PORT` trong `.env` của repo này cho khớp.

Redis và Garage chỉ bind loopback và yêu cầu mật khẩu/bucket riêng. Code hiện chưa dùng tới; khi cần, dùng `make redis-cli` (trong `infra/`) hoặc `docker exec -it shared-redis redis-cli` (biến `REDISCLI_AUTH` đã có trong container).

## 3. Cấu hình local

```bash
cp .env.example .env    # .env đã nằm trong .gitignore
```

Điền hai mật khẩu vừa in ở bước 2:

```dotenv
DB_HOST=127.0.0.1
DB_PORT=5432
DB_USER=quizz
DB_PASSWORD=<mật khẩu của make db-create NAME=quizz>
DB_NAME=quizz

TEST_DB_USER=quizz_test
TEST_DB_PASSWORD=<mật khẩu của make db-create NAME=quizz_test>
TEST_DB_NAME=quizz_test
```

`Makefile` đọc `.env` rồi export `QUIZZ_DATABASE_URL` và `QUIZZ_TEST_DATABASE_URL`. App không đọc file `.env`; chỉ tiến trình do make khởi động nhận biến môi trường.

Kiểm tra:

```bash
make db-check
# database ứng dụng: quizz@127.0.0.1:5432/quizz OK
# database test: quizz_test@127.0.0.1:5432/quizz_test OK
```

Muốn đổi giá trị cho một lần chạy, truyền biến make; muốn đổi lâu dài, sửa `.env`:

```bash
make DB_PORT=5433 api
```

## 4. Migrate và tạo admin

```bash
make migrate
make admin
```

`make admin` chạy CLI trong `backend/`. Không truyền `ADMIN_PASSWORD` thì CLI hỏi mật khẩu qua `getpass` (cần terminal tương tác):

```bash
make admin ADMIN_USER=teacher ADMIN_PASSWORD='mat-khau-admin'
```

## 5. Backend

```bash
make api
```

Lệnh này export cấu hình local rồi chạy uvicorn với reload:

- `QUIZZ_DATABASE_URL` trỏ tới Postgres của stack dùng chung.
- `QUIZZ_APP_ORIGIN=http://127.0.0.1:8088`.
- `QUIZZ_COOKIE_SECURE=false` để trình duyệt lưu cookie khi chạy HTTP thuần.
- `QUIZZ_ENVIRONMENT=dev`, nên tài liệu API ở `http://127.0.0.1:8000/api/docs`.

Kiểm tra nhanh:

```bash
curl -s http://127.0.0.1:8000/api/health   # {"status":"ok"}
```

Mọi target cần database (`migrate`, `admin`, `api`, `test-backend`) chạy `make db-check` trước, nên lỗi kết nối hiện ra trước khi uvicorn khởi động.

## 6. Frontend

```bash
make web
```

Vite chạy ở đúng origin `http://127.0.0.1:8088` và proxy `/api` sang `127.0.0.1:8000`. Phải mở đúng host/cổng này: API từ chối request ghi có header `Origin` khác `QUIZZ_APP_ORIGIN`.

Các lệnh khác:

```bash
make build-web    # tsc + vite build + check-pwa
make preview      # build rồi vite preview ở :8088 (dừng make web trước)
```

`make preview` chạy bản build ở đúng origin `8088` để cookie và `Origin` vẫn hợp lệ; dùng khi cần thử PWA/offline. Đừng chạy đồng thời với `make web` vì cả hai dùng cổng này.

## 7. Gateway LLM (tuỳ chọn)

Runner sinh nội dung chạy trong `api`; không cần tiến trình thứ ba. Mặc định gateway trỏ vào
`http://127.0.0.1:9/v1` nên job sẽ lỗi cho tới khi truyền gateway thật:

```bash
make api \
  QUIZZ_LLM_BASE_URL='https://gateway.example/v1' \
  QUIZZ_LLM_API_KEY='...' \
  QUIZZ_LLM_MODEL='...' \
  QUIZZ_EMBEDDING_MODEL='...'   # tuỳ chọn, bật so khớp ngữ nghĩa
```

## 8. Các target trong Makefile

| Lệnh | Việc làm |
|---|---|
| `make` / `make help` | In danh sách target |
| `make install` | `uv sync` backend + `pnpm install` web |
| `make hooks` | Cài pre-commit hook |
| `make install-e2e` | Cài Chromium cho Playwright |
| `make db-check` | Kiểm tra kết nối database ứng dụng + database test |
| `make db-extensions` | Cài `pgvector` + `pg_trgm` (một lần, cần superuser) |
| `make db-shell` | `psql` vào database `quizz` (qua container `shared-postgres`) |
| `make reset-db` | Xoá schema database `quizz` rồi migrate lại |
| `make migrate` | `alembic upgrade head` |
| `make admin` | Tạo admin (`ADMIN_USER`, `ADMIN_PASSWORD`) |
| `make api` | uvicorn + reload ở `:8000` |
| `make web` | Vite ở `:8088` |
| `make build-web` | Build PWA |
| `make preview` | Build + preview PWA ở `8088` |
| `make test` | Test backend + web |
| `make test-backend` | Pytest (dùng database `quizz_test`) |
| `make test-web` | Vitest |
| `make check` | Ruff, mypy, typecheck, test, build, contract |
| `make check-backend` | Ruff + mypy |
| `make check-web` | Typecheck + test + build + contract |
| `make e2e` | Build + Vite preview 8088 rồi chạy Playwright |
| `make openapi` | Xuất `docs/architecture/openapi.json` |
| `make precommit` | Chạy toàn bộ pre-commit |

Không có target bật/tắt database: đó là việc của stack dùng chung (`make up` / `make down` trong `infra/`). `make down` ở đó cũng không xoá dữ liệu trong `infra/data`.

## Cổng dùng trong local

| Cổng | Dịch vụ | Ghi chú |
|---|---|---|
| `8088` | Vite dev | Origin của app; mở bằng cổng này |
| `8000` | FastAPI | API + `/api/docs` khi `QUIZZ_ENVIRONMENT=dev` |
| `5432` | Postgres dùng chung | Stack `infra`, chỉ loopback; `make db-check` dùng cổng này |
| `6379` | Redis dùng chung | Stack `infra`, chỉ loopback, có mật khẩu; code chưa dùng |

## Tài khoản và dữ liệu

- Admin tạo bằng `make admin`; tài khoản người dùng tạo tại `/admin/users`.
- Chủ đề, câu hỏi, khái niệm, đề tạo tại khu `/admin` (chủ đề → nguồn & sinh → duyệt nháp → câu hỏi/khái niệm → đề).
- Người dùng mới chỉ thấy thẻ trong hàng đợi hôm nay theo `daily_new_concepts` (mặc định 5); `daily_minutes` (mặc định 15) và `busy_minutes` (mặc định 5) do admin đặt ở `/admin/users` (hiện mới được lưu, chưa giới hạn hàng đợi).
- `make reset-db` xoá toàn bộ bảng trong database `quizz` (giữ user/database, giữ `quizz_test`); chỉ dùng khi muốn làm lại từ đầu.
- Dữ liệu nằm trong `infra/data/postgres`, dùng chung với các app khác. Sao lưu database của repo này bằng `deploy/backup/backup.sh` (xem `docs/architecture/deploy.md`), không copy thư mục khi Postgres đang chạy.

## Chạy kiểm tra

Backend:

```bash
make test-backend   # dùng database quizz_test từ .env
```

Test dùng `quizz_test`, không đụng database `quizz`. Fixture từ chối chạy nếu tên database không kết thúc bằng `_test`, và sẽ `drop schema public cascade` trên database đó.

Frontend:

```bash
make test-web
make check-web
```

Toàn bộ:

```bash
make test
make check
```

E2E Playwright chạy trên bản build (spec offline cần service worker), nên `make e2e` tự build rồi mở Vite preview ở cổng `8088`. Chỉ cần API đang chạy ở terminal khác; đừng chạy `make web` cùng lúc vì cổng phải trống:

```bash
# terminal 1
make api

# terminal 2
make install-e2e   # một lần

E2E_ADMIN_USER=admin E2E_ADMIN_PASSWORD='mat-khau-admin' make e2e
```

Script `scripts/e2e-local.sh` tự dừng preview sau khi chạy xong. Có thể truyền file spec qua `E2E_ARGS`, ví dụ `make e2e E2E_ARGS=e2e/study.spec.ts`. Mỗi lượt chạy tạo dữ liệu mới trong database local; dùng `make reset-db` nếu muốn dọn sạch.

Pre-commit:

```bash
make hooks         # một lần
make precommit     # cần web/node_modules đã cài
```

## Lỗi thường gặp

| Triệu chứng | Nguyên nhân và cách xử lý |
|---|---|
| `403` kèm thông báo Origin khi đăng nhập hoặc lưu | Mở app ở đúng `http://127.0.0.1:8088`, và `QUIZZ_APP_ORIGIN` phải trùng đúng origin đó (không có dấu `/` cuối) |
| Đăng nhập trả 200 nhưng `/api/auth/me` vẫn 401 | Thiếu `QUIZZ_COOKIE_SECURE=false` khi chạy HTTP. `make api` đặt sẵn; kiểm tra biến này không bị override thành `true` |
| `make db-check` báo `không kết nối được` | Stack dùng chung chưa chạy hoặc sai cổng: `cd ../vps-script/infra && make ps`, `docker ps`, rồi so `DB_PORT` trong `.env` với `POSTGRES_PORT` trong `infra/.env` |
| `password authentication failed for user "quizz"` | `DB_PASSWORD` trong `.env` không phải mật khẩu `make db-create` đã in. Đặt lại: trong `infra/` chạy `make psql`, rồi `ALTER USER quizz WITH PASSWORD '<mật khẩu mới>';` và cập nhật `.env` |
| `database "quizz" does not exist` | Chưa chạy `make db-create NAME=quizz` (và `NAME=quizz_test`) trong `infra/` |
| `Error response from daemon: container shared-postgres is not running` | Stack dùng chung đang tắt: `cd ../vps-script/infra && make up` |
| `permission denied while trying to connect to the Docker daemon socket` | User chưa thuộc group `docker`: `sudo usermod -aG docker $USER`, đăng xuất rồi đăng nhập lại |
| `429` khi đăng nhập | Khóa sau 5 lần sai trong 15 phút (theo cả username lẫn IP). Mở `make db-shell` rồi chạy `delete from login_attempts where username = 'admin';` |
| `make: command not found` | Chưa cài GNU make (`sudo apt install make`) |
| `make test-backend` báo database phải kết thúc bằng `_test` | `TEST_DB_NAME` trong `.env` sai; phải là `quizz_test` |
| `QUIZZ_TEST_DATABASE_URL chưa đặt` | Chạy pytest trực tiếp thay vì `make test-backend`; dùng make hoặc export biến đó |
| `Port 8088 is already in use` | Còn Vite hoặc nginx smoke cũ: dừng tiến trình, `docker rm -f quizz-smoke-edge`; hoặc đổi `WEB_PORT`/`APP_ORIGIN` đồng thời |
| Job sinh nội dung lỗi | `QUIZZ_LLM_*` vẫn là gateway giả hoặc không có gateway thật; xem lỗi trong job |

## Ghi chú về PWA

- Vite dev không đăng ký service worker; muốn thử PWA và màn offline thì `make preview` (build + preview) rồi mở cổng `8088` (dừng `make web` trước).
- Service worker chỉ precache app shell; `/api` luôn đi mạng. `pnpm run build` sẽ thất bại nếu điều này sai.
- Sau khi build lại, trình duyệt hiện "Có bản mới của ứng dụng"; bấm Tải lại để nhận bản mới.

## Liên quan

- Chạy trên VPS bằng image: [Hướng dẫn chạy trên server](huong-dan-chay-server.md).
- Chi tiết biến môi trường, nginx, backup, smoke test: [Kiến trúc triển khai](architecture/deploy.md).
