# Triển khai

Ứng dụng chạy thành ba container của `deploy/docker-compose.yml`:

| Container | Image | Vai trò |
|---|---|---|
| `api` | `quizz-backend` | FastAPI qua uvicorn, publish `127.0.0.1:8000` |
| `web` | `quizz-web` | nginx phục vụ file tĩnh của SPA, publish `127.0.0.1:8080` |

PostgreSQL, Redis và Garage **không** nằm trong stack này. Chúng chạy trong stack dùng chung `../vps-script/infra` và được gọi bằng tên container qua external network `shared-net`:

| Dịch vụ | Từ container của app | Từ host |
|---|---|---|
| PostgreSQL | `shared-postgres:5432` | `127.0.0.1:5432` |
| Redis (code chưa dùng) | `shared-redis:6379` | `127.0.0.1:6379`, có mật khẩu |
| Garage S3 (code chưa dùng) | `shared-garage:3900` | `http://127.0.0.1:3900` |

Hệ quả: stack này không có volume dữ liệu, `docker compose down` không mất gì, và database phải được tạo/sao lưu qua `infra/`. Không dùng superuser `postgres` cho app: `make db-create` trong `infra/` tạo user riêng, database riêng và thu hồi `CONNECT` của các user khác.

Các thao tác từng bước trên VPS: [Hướng dẫn chạy trên server](../huong-dan-chay-server.md).

## Biến môi trường

Sao `deploy/.env.example` thành `deploy/.env` và điền. File này không được commit.

| Biến | Ý nghĩa |
|---|---|
| `SHARED_NETWORK` | Tên external network, phải trùng `SHARED_NETWORK` trong `infra/.env`. Mặc định `shared-net` |
| `DB_USER` | User sở hữu database của app, tạo bởi `make db-create NAME=quizz` |
| `DB_PASSWORD` | Mật khẩu user đó (hex, vì nó nằm trong connection URL) |
| `DB_NAME` | Database của app. Mặc định `quizz` |
| `BACKEND_IMAGE` | Image cho `api`. Mặc định `quizz-backend`; đặt tag khi chuyển image lên VPS |
| `WEB_IMAGE` | Image cho `web`. Mặc định `quizz-web` |
| `QUIZZ_APP_ORIGIN` | Origin công khai, ví dụ `https://quizz.thangtm.io.vn`. Request ghi có `Origin` khác sẽ bị 403 |
| `QUIZZ_ENVIRONMENT` | `prod` tắt docs và `/api/openapi.json` |
| `QUIZZ_COOKIE_SECURE` | `true` ở production. Chỉ đặt `false` khi thử qua HTTP thuần |
| `QUIZZ_APP_TIMEZONE` | Múi giờ tính ngày của hàng đợi và streak. Mặc định `Asia/Ho_Chi_Minh` |
| `FORWARDED_ALLOW_IPS` | Bắt buộc. Peer mà uvicorn tin `X-Forwarded-*`; phải là gateway của `shared-net`. Xem mục dưới |
| `QUIZZ_LLM_BASE_URL` | Base URL của gateway tương thích OpenAI, ví dụ `https://gateway.example/v1`. `api` nhận |
| `QUIZZ_LLM_API_KEY` | Key gateway. Không lưu DB, không ra frontend |
| `QUIZZ_LLM_MODEL` | Tên model mà gateway chấp nhận |
| `QUIZZ_EMBEDDING_MODEL` | Model embeddings; để trống thì chỉ so khớp trigram |

`QUIZZ_DATABASE_URL` không khai báo trong `.env`: compose tự dựng từ `DB_USER`/`DB_PASSWORD`/`DB_NAME` với host `shared-postgres:5432`, nên không thể lệch nhau giữa ba biến này.

Các biến tinh chỉnh (không cần khai báo, có mặc định): `QUIZZ_LLM_CHUNK_CHARS` (8000), `QUIZZ_LLM_TIMEOUT_SECONDS` (120), `QUIZZ_MAX_SOURCE_CHARS` (200000), `QUIZZ_MAX_PDF_BYTES` (20971520), `QUIZZ_MAX_URL_BYTES` (5242880), `QUIZZ_URL_TIMEOUT_SECONDS` (15), `QUIZZ_URL_MAX_REDIRECTS` (3), `QUIZZ_MAX_JOB_ITEMS` (50), `QUIZZ_WORKER_POLL_SECONDS` (2), `QUIZZ_WORKER_HEARTBEAT_SECONDS` (30), `QUIZZ_WORKER_STALE_SECONDS` (300), `QUIZZ_WORKER_MAX_ATTEMPTS` (3). Compose chỉ truyền các biến được liệt kê trong `environment:` của từng service; muốn đổi một biến tinh chỉnh, thêm nó vào `environment:` của `api` (đừng dựa vào `deploy/.env` một mình). `PDF_TIMEOUT_SECONDS` (60) là hằng trong `app/extract.py`, không đọc từ env.

## `FORWARDED_ALLOW_IPS`

Cổng của `api` chỉ publish ở `127.0.0.1`, nên kết nối từ nginx trên host đi vào container qua gateway của `shared-net` chứ không phải `127.0.0.1`. uvicorn chỉ đọc `X-Forwarded-For`/`X-Forwarded-Proto` từ peer nằm trong danh sách này. Để `*` sẽ cho phép container bất kỳ trên `shared-net` — gồm cả container của app khác — giả IP client, phá giới hạn đăng nhập theo IP. `docker-compose.yml` vì thế đặt `${FORWARDED_ALLOW_IPS:?...}`: không có giá trị thì Compose dừng, không lặng lẽ dùng `*`.

Lấy giá trị thật:

    docker network inspect shared-net --format '{{(index .IPAM.Config 0).Gateway}}'

Giá trị này thuộc network do `infra/` tạo và không bị xoá khi app `down`; chỉ đọc lại khi network được tạo lại (ví dụ đổi subnet của Docker) hoặc khi chuyển sang host khác.

Kiểm chứng sau khi dựng stack:

    # 1) Từ host: X-Forwarded-For phải được tin.
    curl -s -o /dev/null -X POST http://127.0.0.1:8000/api/auth/login \
      -H 'Origin: https://quizz.thangtm.io.vn' -H 'Content-Type: application/json' \
      -H 'X-Forwarded-For: 198.51.100.77' \
      --data '{"username":"nobody","password":"wrong-password"}'
    docker exec -i shared-postgres psql -U quizz -d quizz \
      -c "select ip from login_attempts order by id desc limit 1"
    # Kỳ vọng: 198.51.100.77

    # 2) Từ container khác cùng network: X-Forwarded-For phải bị bỏ qua.
    docker compose exec -T api python - <<'PY'
    import urllib.request
    req = urllib.request.Request(
        "http://api:8000/api/auth/login",
        data=b'{"username":"nobody","password":"wrong-password"}',
        headers={"Origin": "https://quizz.thangtm.io.vn",
                 "Content-Type": "application/json",
                 "X-Forwarded-For": "203.0.113.9"},
    )
    try:
        urllib.request.urlopen(req)
    except Exception as exc:
        print(exc.code)
    PY
    docker exec -i shared-postgres psql -U quizz -d quizz \
      -c "select ip from login_attempts order by id desc limit 1"
    # Kỳ vọng: IP của container api (172.x/192.168.x), KHÔNG phải 203.0.113.9

Lần kiểm chứng 1 ghi vào `login_attempts`; xoá sau khi thử: `delete from login_attempts where username = 'nobody'`.

## Chạy lần đầu

```bash
cd ../vps-script/infra         # nếu network/database chưa có
make network
make db-create NAME=quizz      # in mật khẩu một lần, chép vào deploy/.env

cd ../../quizzes-and-flashcards/deploy
docker compose config          # biến bắt buộc đã đủ
docker compose build
# Một lần cho database mới: pgvector + pg_trgm, chạy bằng superuser.
docker exec -i shared-postgres psql -U postgres -d quizz \
  -v app_user=quizz -v test_user=quizz_test -f - < deploy/extensions.sql
docker compose run --rm api alembic upgrade head
docker compose up -d
docker compose exec api python -m app.cli create-admin --username <tên>
```

Lệnh cuối hỏi mật khẩu bằng `getpass`, cần terminal tương tác. Đã kiểm chứng đường `QUIZZ_ADMIN_PASSWORD`; đường `getpass` chưa chạy thử.

Cập nhật phiên bản mới (build tại chỗ): `docker compose build`, `docker compose run --rm api alembic upgrade head`, rồi `docker compose up -d`. Khi chuyển image từ nơi khác: trỏ `BACKEND_IMAGE`/`WEB_IMAGE` tới tag mới và dùng `docker compose up -d --no-build`, xem [hướng dẫn server](../huong-dan-chay-server.md#5-deploy-image-lên-vps).

## Worker

Runner sinh nội dung chạy trong process `api`: giữ advisory lock để chỉ một instance xử lý, poll `generation_jobs` mỗi 2 giây, claim bằng `SELECT ... FOR UPDATE SKIP LOCKED`, gửi heartbeat mỗi 30 giây. Job `running` có heartbeat cũ hơn 5 phút bị đưa về `queued` với `attempts + 1`; đủ 3 lần thì `failed`.

```bash
docker compose logs -f api | grep -i generation
```

Xem nhanh hàng đợi:

```bash
docker exec -i shared-postgres psql -U quizz -d quizz -c \
  "select id, status, attempts, left(coalesce(error, ''), 80) as error from generation_jobs order by id desc limit 10"
```

Đưa một job `failed` về hàng đợi để chạy lại (kết quả trùng vẫn bị chặn theo `content_hash`, nên chạy lại không tạo bản sao):

```bash
docker exec -i shared-postgres psql -U quizz -d quizz -c \
  "update generation_jobs set status = 'queued', attempts = 0, error = null where id = <id>"
```

## nginx

Hai file mẫu nằm trong `deploy/nginx/`:

- `quizz-limit.conf` thuộc ngữ cảnh `http {}`. Đặt vào `/etc/nginx/conf.d/`. Nó khai báo vùng `limit_req` cho trang đăng nhập.
- `quizz-api.conf` thuộc ngữ cảnh `server {}` của `quizz.thangtm.io.vn`. Thêm `include` vào server block có TLS sẵn.

Location `/api/` có `client_max_body_size 25m` (đủ cho PDF 20 MB cộng overhead multipart) và `proxy_read_timeout 120s` (đủ cho việc tải URL và trích PDF trong một request). Job sinh nội dung chạy trong `api`, không đi qua nginx.

Điểm quan trọng: `X-Forwarded-For` được **ghi đè** bằng `$remote_addr`, không nối thêm. API lấy phần tử đầu làm IP client cho việc khóa đăng nhập, nên header do client gửi phải bị bỏ. Đã kiểm chứng với nginx 1.29 trong container: header giả `198.51.100.77, 203.0.113.10` không xuất hiện trong `login_attempts.ip`. Cấu hình trên nginx thật của VPS chưa được thử.

Sau khi sửa nginx: `nginx -t` rồi mới `nginx -s reload`.

## Mở khóa đăng nhập

Khóa thử sai tính theo cả username lẫn IP, nên người lạ đoán sai 5 lần với username của admin là khóa được admin 15 phút. Khóa tự mở sau 15 phút kể từ lần sai cuối. Muốn mở ngay:

```bash
docker exec -i shared-postgres psql -U quizz -d quizz \
  -c "delete from login_attempts where username = '<tên>'"
```

Bị khóa theo IP thì thay điều kiện bằng `ip = '<địa chỉ>'`.

## Sao lưu và khôi phục

`deploy/backup/backup.sh` đọc `deploy/.env`, dump database của app từ container `shared-postgres`, ghi `pg_dump` dạng custom vào `BACKUP_DIR` (mặc định `/var/backups/quizz`, nên đặt ngoài volume Docker, tốt nhất khác ổ đĩa) và giữ `KEEP` bản gần nhất (mặc định 14). Dump lỗi hoặc rỗng không để lại file hợp lệ. Script dùng `-h 127.0.0.1` để buộc đi qua TCP, nhờ vậy mật khẩu trong `.env` cũng được kiểm tra chứ không dựa vào `trust` của local socket.

```bash
BACKUP_DIR=/var/backups/quizz deploy/backup/backup.sh
```

Bảng `sources` chứa văn bản đã trích (tới 200.000 ký tự mỗi nguồn), nên dump sẽ lớn dần; script không cần đổi, chỉ cần để ý dung lượng đĩa. Runner không giữ trạng thái riêng: mọi thứ nằm trong DB, khôi phục xong là job `queued` tự chạy tiếp.

Ví dụ cron (chưa chạy thử), chạy bằng user có quyền dùng Docker:

```
0 3 * * * /đường/dẫn/repo/deploy/backup/backup.sh >> /var/log/quizz-backup.log 2>&1
```

Khôi phục vào một database mới (khôi phục đè lên database đang chạy **chưa** được kiểm chứng):

```bash
cd /đường/dẫn/repo/deploy
docker exec -i shared-postgres psql -U postgres -c "create database quizz_restore"
docker exec -i shared-postgres psql -U postgres -c "alter database quizz_restore owner to quizz"
docker exec -i shared-postgres pg_restore -U quizz -d quizz_restore --no-owner \
  < /var/backups/quizz/quizz-<thời điểm>.dump
docker exec -i shared-postgres psql -U quizz -d quizz_restore -c "select count(*) from users"
```

Lệnh `create database` cần quyền superuser, nên phải chạy bằng `-U postgres` (local socket của container là `trust`); phần `pg_restore` chạy bằng user của app. Khôi phục vào database mới, kiểm tra, rồi mới quyết định chuyển.

## Hợp đồng API

`docs/architecture/openapi.json` được sinh từ code, không viết tay:

```bash
cd backend && uv run python -m scripts.export_openapi
```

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

`web` không giữ bí mật nào và không nhận biến môi trường, nên image build ra không phụ thuộc `deploy/.env`.

Cập nhật giao diện: `docker compose build web && docker compose up -d web`. Người dùng đang mở app sẽ thấy thông báo "Có bản mới của ứng dụng" và bấm Tải lại; không cần xóa cache thủ công.

### Smoke test bằng Playwright

Playwright chạy trên một origin duy nhất phục vụ cả SPA lẫn `/api` (vì API chặn request ghi có `Origin` khác `QUIZZ_APP_ORIGIN`). Trong compose không có nginx của host, nên `deploy/smoke/edge.sh` dựng một nginx đứng thay ở `127.0.0.1:8088`, dùng chính file cấu hình `deploy/nginx/quizz-api.conf`.

Smoke test dùng database của stack đang chạy. Trên máy local nên trỏ vào database riêng (ví dụ tạo thêm `make db-create NAME=quizz_smoke` trong `infra/`) để không lẫn dữ liệu thật:

```bash
cd deploy
cp .env.example .env        # nếu chưa có; điền DB_* và FORWARDED_ALLOW_IPS
# Đặt QUIZZ_APP_ORIGIN=http://127.0.0.1:8088 và QUIZZ_COOKIE_SECURE=false cho stack smoke.
docker compose build
docker compose run --rm api alembic upgrade head
docker compose up -d api web
docker compose exec api python -m app.cli create-admin --username <tên>
cd ..
E2E_ADMIN_USER=<tên> E2E_ADMIN_PASSWORD=<mật khẩu> deploy/smoke/run-e2e.sh
```

`run-e2e.sh` dựng edge, chạy `pnpm exec playwright test`, rồi dọn edge. Edge dùng zone `quizz_login` tốc độ `600r/m` thay cho `10r/m` của production, vì một lượt test đăng nhập nhiều lần; giới hạn thật vẫn nằm ở `deploy/nginx/quizz-limit.conf`.

Lưu ý: mỗi lượt chạy tạo dữ liệu mới (`e2e-*`, chủ đề `E2E ...`, item, đề) trong database của stack. Chỉ chạy trên database dựng riêng, đừng chạy trên dữ liệu thật; muốn dọn thì drop schema hoặc tạo lại database trong `infra/`. Bước sai mật khẩu trong `auth.spec.ts` tính là một lần đăng nhập sai cho IP `127.0.0.1`; chạy lại hơn 5 lượt trong 15 phút sẽ khóa đăng nhập, mở lại bằng lệnh ở mục "Mở khóa đăng nhập" phía trên.
