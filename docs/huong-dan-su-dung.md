# Hướng dẫn sử dụng ứng dụng

Tài liệu dành cho người dùng cuối và người quản trị. Cách cài đặt/hạ tầng nằm ở
[Chạy ở máy local](huong-dan-chay-local.md); tài liệu này chỉ nói **dùng cái gì, bấm vào đâu**.

## Ứng dụng làm gì

Một web app học tập (PWA cài được lên màn hình chính điện thoại) gồm hai khu vực:

| Khu | Địa chỉ | Dành cho | Việc chính |
|---|---|---|---|
| Học | `/` | người học | ôn thẻ theo lịch, làm đề, xem thống kê |
| Quản trị | `/admin` | admin | tạo nội dung, duyệt, dựng đề, tạo tài khoản |

Nội dung tổ chức theo **khái niệm** (`concept`): mỗi khái niệm gom nhiều câu hỏi ở các
**định dạng** và **mức làm chủ** khác nhau. Có 6 định dạng câu:

- `flashcard` — thẻ hai mặt, chấm 4 mức.
- `vocab` — từ tiếng Anh: nghĩa, từ loại, IPA, câu ví dụ, nút phát âm (Web Speech).
- `mcq` — trắc nghiệm nhiều lựa chọn (2–8 đáp án, không trùng).
- `true_false` — đúng/sai (đúng 2 lựa chọn).
- `short_answer` — tự luận ngắn: đáp án tham chiếu, ý chính (1–10), giải thích.
- `scenario` — tình huống: thêm `situation` và đánh đổi (0–10) ngoài các trường của tự luận.

Mỗi câu có `level` độ khó (`easy`, `medium`, `hard`, `expert`) và `mastery_level` mức làm chủ
1–4 (nhận biết, nhớ lại, hiểu bản chất, vận dụng). Trắc nghiệm và đúng/sai được server chấm;
tự luận và tình huống do người học tự chấm. Nội dung dùng chung cho mọi người; tiến độ ôn là
riêng từng tài khoản.

## Khởi động

Hai tiến trình, mỗi cái một terminal:

```bash
make api      # terminal 1 — API :8000, kèm runner sinh nội dung
make web      # terminal 2 — giao diện :8088
```

Mở **http://127.0.0.1:8088** — phải đúng cổng này. API từ chối request ghi có `Origin`
khác `QUIZZ_APP_ORIGIN`, nên mở qua `localhost:5173` hay IP LAN sẽ lỗi 403 khi đăng nhập.

`make api` tự kiểm tra kết nối Postgres trước khi chạy (`make db-check`), nên sai
cổng/mật khẩu database sẽ báo ngay. Nếu đã dựng database mới, chạy `make db-extensions` một
lần để cài `pgvector` và `pg_trgm`.

## Khu học

Đăng nhập bằng tài khoản admin cấp ở `/admin/users` (hoặc tài khoản tạo bằng `make admin`).

| Màn hình | Làm gì |
|---|---|
| **Hôm nay** (`/`) | vòng tiến độ `đã ôn/(đã ôn + đến hạn + mới)`, dải 7 ngày, 3 số (đến hạn, mới, chuỗi), tiến độ từng chủ đề, card câu sai và đề gần nhất. Nút làm mới ở góc phải |
| **Ôn** (`/study`) | phiên ôn. Chip chủ đề/level giữ bộ lọc trên URL (`/study?topic_id=1&level=easy`); segmented **Tất cả / Câu sai** |
| **Câu sai** (`/review-wrong`) | các câu từng trả lời sai và đã đến hạn (sai quay lại từ ngày hôm sau) |
| **Đề** (`/exams`) | hai tab **Có thể làm** (điểm cao nhất, số lần làm) và **Lịch sử** (mở lại bài đã nộp) |
| **Từ vựng** (`/vocab`) | tìm từ (debounce 300ms), lọc chủ đề/level, bấm một từ để mở chi tiết + phát âm. Tìm khớp nguyên văn trên headword và **phân biệt dấu**: gõ `kiên`, không phải `kien`; không tìm trong nghĩa |
| **Kiến thức** (`/insights`) | 30 ngày gần nhất: độ chính xác, độ tự tin và nhận định theo từng chủ đề; danh sách **Điểm mù** (khái niệm/câu bạn rất tự tin nhưng trả lời sai); bên dưới là biểu đồ lượt ôn, heatmap 12 tuần, tiến độ chủ đề (7/30 ngày) |

Thanh dưới có 5 tab: **Hôm nay, Ôn, Đề, Từ vựng, Kiến thức**. Tab Ôn hiện badge đỏ khi có câu sai đang chờ.

### Một lượt ôn

- **Độ tự tin (bắt buộc)**: với mọi thẻ, chọn trước khi xem đáp án hoặc chọn đáp án: **Không biết**
  (phím `A`), **Đoán** (`S`), **Khá chắc chắn** (`D`), **Hoàn toàn chắc chắn** (`F`). Chưa chọn thì
  thẻ không lật và các đáp án bị khoá. Độ tự tin không đổi lịch ôn; nó chỉ dùng để tìm **điểm mù**
  ở trang Kiến thức. Làm đề kiểm tra không hỏi độ tự tin.
- **Flashcard / từ vựng**: sau khi chọn độ tự tin, bấm **Hiện đáp án** (hoặc chạm thẻ) để gọi
  API reveal; mặt sau / nghĩa, IPA, câu ví dụ lấy từ server chứ không nằm sẵn trong hàng đợi.
  Thẻ lật ra rồi chọn một trong bốn mức — **Lại** (phím 1), **Khó** (2), **Được** (3), **Dễ**
  (4). Mức quyết định lần gặp sau theo FSRS: câu mới Lại/Khó → 1 ngày, Được → 2 ngày, Dễ →
  khoảng 8 ngày; nhớ tốt thì khoảng cách giãn dần (xem [SRS](architecture/srs.md)).
- **Trắc nghiệm / Đúng–Sai**: chọn một đáp án; server chấm ngay, trả đúng/sai và giải thích;
  bấm **Tiếp tục**. Đúng tính là "Được", sai tính là "Lại"; người học không tự chọn mức.
- **Tự luận / Tình huống**: nhập câu trả lời vào ô **Câu trả lời của bạn** rồi bấm **Gửi câu
  trả lời**. Xem **Đáp án tham chiếu**, **Ý chính** và (với tình huống) **Đánh đổi**, rồi tự
  chấm một trong bốn mức. Chưa chấm thì không thể **Bỏ qua**/**Kết thúc** và trình duyệt sẽ
  cảnh báo nếu rời trang. Câu tự luận chỉ có lịch FSRS sau khi bạn xác nhận mức; chưa xác nhận
  thì câu không vào lịch. (AI gợi ý mức sẽ có ở bước 5; hiện tại bạn tự chấm.)
- **Bỏ qua** (`→`) chuyển câu mà không chấm; **Kết thúc** dừng sớm. Cả hai đều dẫn tới tóm tắt
  phiên: độ chính xác, số câu theo từng mức, thời gian, số câu bỏ qua.
- Khái niệm mới mỗi ngày bị giới hạn bởi `daily_new_concepts` (mặc định 5). Tổng thời gian học
  mỗi ngày (`daily_minutes`, mặc định 15 phút) và ngày bận (`busy_minutes`, mặc định 5 phút) do
  admin đặt ở `/admin/users`. Hết hạn mức thì chỉ còn câu đã đến hạn.
- Lượt ôn lấy hàng đợi **một lần** khi mở trang; đang ôn mà đổi bộ lọc thì phiên bắt đầu lại.
- Học cần mạng. PWA chỉ cache giao diện, mất mạng thì hiện màn hình offline.

### Làm đề

`/exams` → chọn đề → **Bắt đầu / làm tiếp**. Đáp án lưu ngay khi chọn nên thoát giữa chừng
vẫn làm tiếp được. Nút **Danh sách câu** mở bảng số câu để nhảy nhanh. Bấm **Nộp bài**: nếu còn
câu trống, hộp xác nhận nêu đúng số câu bỏ trống (tính là sai). Kết quả có vòng điểm, chip
đúng/sai/bỏ trống, bộ lọc **Sai**, và từng câu mở ra để xem đáp án đúng + giải thích.
Câu sai tự vào **Câu sai** từ ngày hôm sau. Bài đã nộp mở lại từ tab **Lịch sử**; làm lại đề sẽ tạo
lượt mới. Không giới hạn thời gian, không giới hạn số lần làm.

### Giao diện, cài app, offline

- Nút mặt trời/mặt trăng ở header đổi sáng/tối; lựa chọn lưu trong trình duyệt, mặc định theo
  cài đặt hệ điều hành.
- Trên Chromium, app có thể gợi ý **Cài app để mở nhanh hơn** ở màn Hôm nay; bấm **Đóng** thì
  không hiện lại. Safari iOS không có gợi ý này (dùng Chia sẻ → Thêm vào màn hình chính).
- Mất mạng khi đang mở app: banner vàng cảnh báo; mở lại app lúc offline hiện màn "Bạn đang
  offline" với nút **Thử lại**. Không có dữ liệu học nào dùng được offline.

## Khu quản trị

Thứ tự thao tác đúng:

```
Chủ đề  →  Nguồn  →  Job sinh  →  Duyệt nháp  →  Câu hỏi / Khái niệm  →  Đề kiểm tra  →  Tài khoản
```

1. **Chủ đề** (`/admin/topics`) — tạo chủ đề phẳng một cấp (ví dụ "Tiếng Anh", "Đầu tư").
   Chỉ xoá được chủ đề không còn khái niệm nào (mỗi câu tạo khái niệm nên chủ đề có câu sẽ bị
   chặn với thông báo còn khái niệm).
2. **Nguồn & sinh** (`/admin/sources`) — dán văn bản, nhập URL hoặc tải PDF (tối đa 20 MB,
   cần text layer, không OCR). Tạo nguồn xong thì tạo **job**: chọn nguồn, chủ đề, loại nội
   dung, số câu theo từng level (tối đa 50 câu/job). Job chạy ngay trong `api`; giao diện
   poll trạng thái. Xong job thì modal duyệt tự mở, kèm cảnh báo câu trùng.
3. **Duyệt kết quả** — trong modal, sửa câu hỏi, lựa chọn, đáp án, giải thích; xoá câu không
   dùng; chọn những câu muốn giữ rồi **Lưu**. Kết quả mặc định là `draft`; tick "Xuất bản
   ngay" nếu chắc chắn. Ở bước 3, mỗi candidate được lưu thành một câu hỏi kèm một khái niệm
   riêng (tiêu đề lấy từ câu); sau đó gộp các khái niệm mảnh ở `/admin/concepts`. Các câu mới
   vẫn duyệt lại ở `/admin/drafts` nếu để `draft`.
4. **Câu hỏi** (`/admin/questions`) — tra câu theo trạng thái/chủ đề/khái niệm/định
   dạng/mức làm chủ/level; tạo và sửa tay cả 6 định dạng bằng form (hoặc tab JSON), chọn khái
   niệm có sẵn hay tạo mới (tên + tóm tắt), chọn `mastery_level` 1–4, kiểm trùng theo định
   dạng trước khi lưu; xuất bản/lưu trữ từng câu hoặc hàng loạt. Câu `archived` rời hàng đợi
   ôn nhưng vẫn giữ hash để không sinh lại.
5. **Khái niệm** (`/admin/concepts`) — tạo/sửa/xoá khái niệm, bảng hiện số câu; trùng tên chỉ
   cảnh báo, không chặn. Chọn nhiều khái niệm cùng chủ đề rồi **Gộp vào…** để chuyển toàn bộ
   câu sang một khái niệm đích (lịch sử làm bài giữ nguyên) và xoá các nguồn. Chỉ xoá được
   khái niệm không còn câu; chủ đề còn khái niệm thì không xoá được. Dữ liệu cũ thành mỗi câu
   một khái niệm mảnh — nên gộp trước khi dùng giới hạn concept mới/ngày và kiểm tra chéo.
6. **Đề kiểm tra** (`/admin/exams`) — đặt tiêu đề, thêm dòng `(chủ đề, level, số câu)`; chỉ
   chọn câu `mcq`/`true_false` đã xuất bản. **Xem trước** để đổi từng câu, **Tạo đề nháp**, rồi
   **Xuất bản** để khoá danh sách câu và cho người học thấy. Thiếu câu thì báo thiếu ở đúng
   dòng, không tự bù từ level hay chủ đề khác. Tuỳ chọn "ưu tiên câu hay sai" xếp câu có tỷ lệ
   sai cao lên trước (câu chưa ai làm xếp cuối).
7. **Tài khoản** (`/admin/users`) — tạo tài khoản (role `user`/`admin`, mật khẩu 8–128 ký tự),
   đổi mật khẩu, bật/tắt, đặt `daily_minutes` (1–240), `daily_new_concepts` (0–50),
   `busy_minutes` (1–60). Đổi mật khẩu hoặc vô hiệu hoá sẽ đăng xuất mọi phiên của tài khoản
   đó ngay.

Tổng quan (`/admin`) hiển thị thêm số câu và số khái niệm đã xuất bản. Ràng buộc cần biết:
đáp án đúng của một câu trắc nghiệm đã nằm trong đề **đã xuất bản** thì không sửa được (các
trường khác vẫn sửa được; câu tự luận/tình huống vẫn sửa được đáp án tham chiếu), và danh sách
câu của đề đã xuất bản là cố định. Muốn đổi đáp án thì lưu trữ đề hoặc câu cũ rồi tạo lại.

## Nạp nội dung thủ công và khi chưa có gateway LLM

Giao diện **Câu hỏi** có form tạo/sửa câu tay cho cả 6 định dạng (không phụ thuộc AI). Khi
muốn sinh hàng loạt bằng AI, dùng gateway:

### Có gateway tương thích OpenAI

```bash
make api \
  QUIZZ_LLM_BASE_URL='https://gateway.example/v1' \
  QUIZZ_LLM_API_KEY='...' \
  QUIZZ_LLM_MODEL='...' \
  QUIZZ_EMBEDDING_MODEL='...'   # tuỳ chọn, bật so khớp ngữ nghĩa
```

Rồi làm bước 2–3 ở trên. Mặc định gateway trỏ vào `http://127.0.0.1:9/v1` nên job sẽ lỗi
cho tới khi truyền gateway thật.

### Chưa có gateway: gọi API trực tiếp

Đăng nhập lấy cookie (header `Origin` là bắt buộc với mọi request ghi):

```bash
curl -c /tmp/cj.txt -H 'Origin: http://127.0.0.1:8088' \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"..."}' http://127.0.0.1:8000/api/auth/login
```

Tạo câu hỏi qua API (trả 409 nếu nội dung trùng trong cùng chủ đề; 422 nếu nội dung sai schema
hoặc concept/format không hợp lệ):

```bash
curl -b /tmp/cj.txt -H 'Origin: http://127.0.0.1:8088' \
  -H 'Content-Type: application/json' \
  -d '{"topic_id":1,"concept":{"title":"Lãi kép","summary":"Gốc + lãi"},
       "format":"flashcard","mastery_level":1,"level":"easy",
       "content":{"front":"lãi kép","back":"lãi cộng dồn"}}' \
  http://127.0.0.1:8000/api/admin/questions
```

Thay `concept` bằng `concept_id` để dùng khái niệm có sẵn. `content` theo từng `format`:
`flashcard` → `front`, `back`; `vocab` → `word`, `part_of_speech`, `meaning`, `ipa`,
`examples[]`; `mcq`/`true_false` → `prompt`, `options[]` (2–8 khác nhau; `true_false` đúng 2),
`answer` (phải là một phần tử của `options`), `explanation`; `short_answer` → `prompt`,
`reference_answer`, `key_points[]` (1–10), `explanation`; `scenario` → `situation`, `prompt`,
`reference_answer`, `key_points[]`, `tradeoffs[]` (0–10), `explanation`. Sau đó xuất bản:

```bash
curl -b /tmp/cj.txt -H 'Origin: http://127.0.0.1:8088' \
  -X POST http://127.0.0.1:8000/api/admin/questions/1/publish
```

(hoặc dùng tab JSON trong `/admin/questions`.)

Ở chế độ dev có tài liệu API đầy đủ ở http://127.0.0.1:8000/api/docs.

## Vận hành

| Việc | Lệnh |
|---|---|
| Chạy migration sau khi pull code | `make migrate` |
| Xem/sửa dữ liệu trực tiếp | `make db-shell` |
| Xoá sạch nội dung, làm lại từ đầu | `make reset-db` (xoá toàn bộ schema `quizz`) |
| Chạy test | `make test` |
| Kiểm tra lint/typecheck/build | `make check` |
| Build bản PWA để thử offline | `make preview` (dừng `make web` trước) |

Ports: `8088` giao diện, `8000` API, `5432` Postgres dùng chung. Lỗi thường gặp (403 Origin,
429 do sai mật khẩu 5 lần, database không kết nối được) liệt kê ở
[Chạy ở máy local](huong-dan-chay-local.md#lỗi-thường-gặp).
