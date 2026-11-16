# Hướng dẫn chạy trên server (VPS)

Tài liệu này mô tả cách chạy repo này trên VPS: ứng dụng đóng gói thành image, còn PostgreSQL/Redis dùng chung với các app khác trong stack `../vps-script/infra`.

Đây là bản tóm tắt thao tác. Chi tiết biến môi trường, nginx, backup và kiểm chứng nằm ở [Kiến trúc triển khai](architecture/deploy.md).

## Kiến trúc

```mermaid
graph LR
  U[Trình duyệt] --> N[nginx trên host :443]
  N -->|/api/| A[api container<br/>127.0.0.1:8000]
  N -->|/| W[web container<br/>127.0.0.1:8080]
  A -->|shared-net| P[(shared-postgres)]
  A -->|HTTPS| G[gateway LLM]
```

- `deploy/docker-compose.yml` chỉ có `api`, `web`. Không có container database và không có volume dữ liệu.
- Cả hai container tham gia external network `shared-net` (tạo bởi stack dùng chung), nên gọi database bằng tên `shared-postgres:5432`.
- `api` và `web` publish ra loopback (`127.0.0.1:8000`, `127.0.0.1:8080`). nginx trên host là cửa công khai duy nhất.
- Runner sinh nội dung chạy trong `api`, không có container riêng.

## 1. Hạ tầng dùng chung (một lần cho cả VPS)

Nếu VPS đã chạy stack này thì bỏ qua, chỉ cần chắc chắn database cho app đã tồn tại.

```bash
cd ~/workspaces/mysource/vps-script/infra
make init          # tạo .env với mật khẩu ngẫu nhiên; không ghi đè nếu đã có
make network       # external network shared-net
make up            # shared-postgres, shared-redis, shared-garage, shared-garage-webui
make ps
```

Tạo database và user riêng cho app. Mỗi lệnh **in mật khẩu một lần duy nhất**; lưu ngay vào `deploy/.env`:

```bash
make db-create NAME=quizz
```

Lệnh này tạo user `quizz` (không phải superuser), database `quizz` do `quizz` sở hữu, và thu hồi quyền `CONNECT` của mọi user khác trên database đó.

Mật khẩu phải là hex (như `make db-create` sinh ra) vì nó nằm trong connection URL. Không dùng superuser `postgres` cho app.

## 2. Cấu hình `deploy/.env`

```bash
cd ~/workspaces/mysource/quizzes-and-flashcards/deploy
cp .env.example .env
chmod 600 .env
```

Điền:

| Biến | Giá trị |
|---|---|
| `SHARED_NETWORK` | `shared-net` (phải trùng `SHARED_NETWORK` trong `infra/.env`) |
| `DB_USER` | `quizz` |
| `DB_PASSWORD` | mật khẩu `make db-create NAME=quizz` đã in |
| `DB_NAME` | `quizz` |
| `QUIZZ_APP_ORIGIN` | origin công khai, ví dụ `https://quizz.thangtm.io.vn` (không có `/` cuối) |
| `QUIZZ_LLM_BASE_URL`, `QUIZZ_LLM_API_KEY`, `QUIZZ_LLM_MODEL` | gateway tương thích OpenAI; `api` nhận |
| `QUIZZ_EMBEDDING_MODEL` | tuỳ chọn: model embeddings; trống = chỉ dùng trigram |
| `FORWARDED_ALLOW_IPS` | gateway của `shared-net`, xem lệnh dưới |

`api`/`web` đều nằm trên `shared-net`, nên kết nối từ nginx trên host đi vào container qua gateway của bridge đó chứ không phải `127.0.0.1`. uvicorn chỉ tin `X-Forwarded-For`/`X-Forwarded-Proto` từ peer này; để `*` thì container bất kỳ trên `shared-net` giả được IP client dùng cho khóa đăng nhập:

```bash
docker network inspect shared-net --format '{{(index .IPAM.Config 0).Gateway}}'
# ví dụ: 192.168.16.1
```

`deploy/.env.example` để các biến bắt buộc là `${...:?}`, nên `docker compose` dừng ngay nếu thiếu, không lặng lẽ dùng giá trị mặc định.

## 3. Chạy lần đầu

```bash
cd ~/workspaces/mysource/quizzes-and-flashcards/deploy

docker compose config          # kiểm tra biến đã đủ, không in secret ra ngoài
docker compose build
# Một lần cho database mới: cài pgvector + pg_trgm bằng superuser.
docker exec -i shared-postgres psql -U postgres -d quizz \
  -v app_user=quizz -v test_user=quizz_test -f - < extensions.sql
docker compose run --rm api alembic upgrade head
docker compose up -d
docker compose ps
```

Migration phải chạy **trước** khi `api` phục vụ request. `docker compose run --rm api ...` dùng đúng image và biến môi trường của stack.

Tạo tài khoản admin (lệnh hỏi mật khẩu qua `getpass`, cần terminal tương tác):

```bash
docker compose exec api python -m app.cli create-admin --username admin
```

Kiểm tra:

```bash
curl -s http://127.0.0.1:8000/api/health     # {"status":"ok"}
curl -sI http://127.0.0.1:8080/ | head -3    # web container trả 200
docker compose logs -f --tail=50 api
```

Ở `QUIZZ_ENVIRONMENT=prod`, `/api/docs` và `/api/openapi.json` bị tắt. Hợp đồng API nằm trong `docs/architecture/openapi.json`, sinh bằng `make openapi`.

## 4. nginx trên host

Cài hai file mẫu trong `deploy/nginx/`:

- `quizz-limit.conf` vào `http {}` (ví dụ `/etc/nginx/conf.d/quizz-limit.conf`): khai báo zone `limit_req` cho đăng nhập.
- `quizz-api.conf` vào `server {}` của domain có TLS: proxy `/api/` tới `127.0.0.1:8000` và phần còn lại tới `127.0.0.1:8080`.

```bash
sudo cp deploy/nginx/quizz-limit.conf /etc/nginx/conf.d/
# thêm: include /etc/nginx/quizz-api.conf;  vào server block của domain
sudo nginx -t && sudo systemctl reload nginx
```

Cấu hình ghi đè `X-Forwarded-For` bằng `$remote_addr` (không nối thêm), đúng với cách API lấy IP client. Sau khi sửa nginx phải `nginx -t` trước khi reload.

## 5. Deploy image lên VPS

Có hai cách. Cả hai đều **giữ nguyên** các container dùng chung: image chỉ thay `api`/`web`.

### Cách A: build trên VPS từ source

```bash
cd ~/workspaces/mysource/quizzes-and-flashcards
git pull --ff-only
cd deploy
docker compose build
docker compose run --rm api alembic upgrade head
docker compose up -d
```

### Cách B: build ở máy khác rồi chuyển image

Trên máy build (cùng kiến trúc CPU với VPS, thường `linux/amd64`), gắn tag theo ngày:

```bash
cd ~/workspaces/mysource/quizzes-and-flashcards
docker build -t quizz-backend:2026-11-12 backend
docker build -t quizz-web:2026-11-12 web
docker save quizz-backend:2026-11-12 quizz-web:2026-11-12 | gzip \
  | ssh vps 'gunzip | docker load'
```

Trên VPS, trỏ `deploy/.env` vào tag vừa load rồi chạy migration và bật lại:

```bash
cd ~/workspaces/mysource/quizzes-and-flashcards/deploy
sed -i 's|^BACKEND_IMAGE=.*|BACKEND_IMAGE=quizz-backend:2026-11-12|' .env
sed -i 's|^WEB_IMAGE=.*|WEB_IMAGE=quizz-web:2026-11-12|' .env
docker compose run --rm api alembic upgrade head
docker compose up -d --no-build
```

`--no-build` là bắt buộc: thiếu nó Compose sẽ build từ source trên VPS nếu image chưa có, và như vậy thì cách B vô nghĩa. `image:` trong `deploy/docker-compose.yml` đọc `${BACKEND_IMAGE}` / `${WEB_IMAGE}`, nên tag nằm trong `deploy/.env` và không phải sửa file compose mỗi lần deploy.

Rollback: trước khi deploy, giữ tag cũ (`docker tag quizz-backend:2026-11-01 quizz-backend:previous`), rồi trỏ biến về tag đó và `docker compose up -d --no-build`. Migration không tự lùi; muốn lùi schema thì `alembic downgrade <revision>` hoặc khôi phục bản dump.

## 6. Vận hành

| Việc | Lệnh |
|---|---|
| Log | `docker compose logs -f --tail=100 api` |
| Trạng thái | `docker compose ps` |
| Hàng đợi sinh nội dung | `docker exec -i shared-postgres psql -U quizz -d quizz -c "select id, status, attempts from generation_jobs order by id desc limit 10"` |
| psql vào database | `docker exec -it shared-postgres psql -U quizz -d quizz` |
| Redis | `cd ../../vps-script/infra && make redis-cli` |
| Sao lưu | `deploy/backup/backup.sh` (cron, xem mục 7) |
| Khôi phục | xem [Kiến trúc triển khai](architecture/deploy.md#sao-lưu-và-khôi-phục) |

Xem nhanh hàng đợi và mở khóa đăng nhập:

```bash
docker exec -i shared-postgres psql -U quizz -d quizz -c \
  "select id, status, attempts, left(coalesce(error, ''), 80) as error from generation_jobs order by id desc limit 10"

docker exec -i shared-postgres psql -U quizz -d quizz -c \
  "delete from login_attempts where username = 'admin'"
```

Khóa đăng nhập tính theo cả username lẫn IP, tự mở sau 15 phút kể từ lần sai cuối. Bị khóa theo IP thì đổi điều kiện thành `ip = '<địa chỉ>'`.

## 7. Sao lưu

`deploy/backup/backup.sh` đọc `deploy/.env`, chạy `pg_dump` qua `docker exec shared-postgres` với đúng user/database của app, giữ `KEEP` bản gần nhất (mặc định 14) trong `BACKUP_DIR` (mặc định `/var/backups/quizz`, nên đặt ngoài volume Docker, tốt nhất khác ổ đĩa).

```bash
BACKUP_DIR=/var/backups/quizz deploy/backup/backup.sh
# backup written: /var/backups/quizz/quizz-<thời điểm>.dump
```

Cron (chạy bằng user có quyền dùng Docker):

```
0 3 * * * /home/<user>/workspaces/mysource/quizzes-and-flashcards/deploy/backup/backup.sh >> /var/log/quizz-backup.log 2>&1
```

Script không thể dump sai database: `DB_USER`/`DB_NAME` lấy từ `deploy/.env`, `-h 127.0.0.1` buộc đi qua TCP nên mật khẩu cũng được kiểm tra, và một dump rỗng/lỗi không để lại file hợp lệ.

## 8. Lỗi thường gặp

| Triệu chứng | Nguyên nhân và cách xử lý |
|---|---|
| `network shared-net declared as external, but could not be found` | Chưa `make network` trong `infra/`, hoặc `SHARED_NETWORK` khác tên thật: `docker network ls` |
| `could not translate host name "shared-postgres"` / connection refused | Stack dùng chung đang tắt: `cd ../../vps-script/infra && make up`; kiểm tra `docker ps` có `shared-postgres` |
| `password authentication failed for user "quizz"` | `DB_PASSWORD` trong `deploy/.env` sai. Đặt lại trong `infra/`: `make psql`, rồi `ALTER USER quizz WITH PASSWORD '<mới>';` và cập nhật `.env` |
| `FATAL: database "quizz" does not exist` | Chưa `make db-create NAME=quizz` trong `infra/` |
| `docker compose` dừng với `required variable ... is missing a value` | Thiếu biến trong `deploy/.env`; lỗi nêu đúng tên biến |
| Đăng nhập sai 5 lần là khóa cả IP của mọi người | `FORWARDED_ALLOW_IPS` không phải gateway của `shared-net`, nên API thấy IP gateway thay vì IP client. Đọc lại gateway và cập nhật `deploy/.env`, rồi `docker compose up -d api` |
| `Bind for 127.0.0.1:8000 failed: port is already allocated` | Có app khác đã dùng 8000/8080: `docker ps`, hoặc đổi cổng publish và `proxy_pass` trong nginx cùng lúc |
| nginx trả `502` | `api`/`web` chưa chạy hoặc chưa healthy: `docker compose ps`, `docker compose logs api` |
| Web hiện bản cũ sau khi deploy | Service worker chờ người dùng bấm "Tải lại"; kiểm tra `Cache-Control` của `/index.html` là `no-cache` |
| Job sinh nội dung lỗi | Kiểm tra gateway trong `docker compose logs api`, hoặc `QUIZZ_GENERATION_ENABLED` |
| Ổ đĩa đầy | Dump trong `/var/backups/quizz`, log container (xoay 10 MB × 3), và `infra/data` — kiểm tra cả ba |

## 9. Lưu ý

- `docker compose down` chỉ dừng ba container của app; database vẫn chạy. Đừng chạy `down -v` với hy vọng xoá dữ liệu app — stack này không có volume, dữ liệu nằm ở `infra/data/postgres`.
- Dữ liệu database dùng chung ổ với các app khác: theo dõi dung lượng, và dùng `pg_dump` chứ không copy file khi Postgres đang chạy.
- Redis chưa được code dùng; khi cần, thêm biến cấu hình và trỏ tới `redis://:<mật khẩu>@shared-redis:6379/0`. Garage (S3) cũng chưa dùng.
- Đổi `POSTGRES_VERSION` trong `infra/.env` cần dump/restore; không tự nâng major version.
- Kiểm thử end-to-end trên VPS dựng stack riêng (`deploy/smoke/run-e2e.sh`) sẽ ghi dữ liệu vào chính database đang chạy — đừng chạy trên dữ liệu thật.
