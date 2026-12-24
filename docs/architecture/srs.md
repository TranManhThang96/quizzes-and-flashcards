# SRS: cách tính lịch ôn

Hàm duy nhất quyết định lịch là `backend/app/srs.py:schedule(state, grade, now)`, bọc
thư viện [`fsrs`](https://github.com/open-spaced-repetition/py-fsrs) bản 6.3.4 (pin).
Đổi tham số ở đây, không rải logic sang router.

## Cấu hình

`Scheduler(learning_steps=(), relearning_steps=())`: `desired_retention = 0.9`, trọng số
mặc định của thư viện, fuzzing bật (chỉ áp cho khoảng ≥ 3 ngày). Không có learning step
nên mọi lượt chấm đều xếp lịch theo ngày: một câu gặp tối đa một lần mỗi ngày.

## Trạng thái

| Cột | Ý nghĩa |
|---|---|
| `state` | 1 Learning (chưa ôn lần nào), 2 Review, 3 Relearning (không dùng khi không có relearning step) |
| `step` | bước learning; `0` khi chưa ôn, `NULL` khi ở Review |
| `stability`, `difficulty` | tham số FSRS; `NULL` khi chưa ôn |
| `due_at`, `last_review` | lần đến hạn kế tiếp, lần ôn gần nhất |
| `reps` | số lượt ôn (mọi grade) |
| `lapses` | số lần chấm `again`; `> 0` thì câu vào **Câu sai** khi đến hạn |

Grade → rating: `again=1`, `hard=2`, `good=3`, `easy=4`. Câu quiz chỉ nhận `good` (đúng)
hoặc `again` (sai); `hard`/`easy` chỉ dành cho thẻ.

## Ví dụ (fuzzing tắt)

| Lượt | Lần gặp sau |
|---|---|
| Câu mới: `again` / `hard` / `good` / `easy` | 1 / 1 / 2 / 8 ngày |
| `good` rồi `good` đúng hạn | thêm 11 ngày |
| `good` rồi `again` đúng hạn | 1 ngày |

## Migration từ SM-2

Migration `0009` replay toàn bộ `review_logs` theo thời gian qua FSRS (fuzzing tắt) để
dựng lại `review_states`; dòng không có log giữ `due_at` và bắt đầu như câu mới ở lượt
ôn kế tiếp. Migration không import `app.*`. Backup trước khi upgrade: downgrade chỉ
khôi phục cột SM-2 với giá trị xấp xỉ (`ease = 2.5`).

## Lịch theo câu hỏi (bước 3)

Migration `0011` đổi `items` thành `questions`, `review_logs` thành `attempts` và
`review_states.item_id` thành `question_id`. Mọi câu hỏi thuộc một `concept_id`; lịch vẫn
tính riêng cho từng câu. Mỗi lượt làm ghi một `Attempt`:

- `flashcard`/`vocab`: người học chọn grade; attempt lưu grade và cập nhật FSRS ngay.
- `mcq`/`true_false`: server chấm theo `answer` (grade `good`/`again`) rồi cập nhật FSRS.
- `short_answer`/`scenario`: attempt lưu `answer = {"text": ...}` với `grade = NULL` và
  **chưa** có `review_states`/lịch. Khi người học xác nhận qua
  `POST /api/study/attempts/{attempt_id}/grade`, lịch được cập nhật đúng một lần; gọi lần
  hai trả 409. `correct` cũng NULL cho tới lúc đó.
- `exam`: nộp đề ghi một attempt cho mỗi câu (`confidence = NULL`, `exam_attempt_id`) và cập
  nhật `review_states` trong cùng transaction.

Attempt chưa chấm (`grade NULL`) không tính vào `reviews_today`, accuracy 7 ngày, chuỗi ngày
hay accuracy của chủ đề.

## Độ tự tin và điểm mù

Mỗi lượt ôn (`study`, `wrong_queue`) ghi `attempts.confidence`: 1 Không biết, 2 Đoán,
3 Khá chắc chắn, 4 Hoàn toàn chắc chắn. API từ chối (422) lượt ôn thiếu giá trị này. Đề kiểm
tra chưa hỏi độ tự tin nên attempt `exam` và dữ liệu cũ trước migration `0010` có
`confidence = NULL`. **Độ tự tin không ảnh hưởng lịch**: `schedule()` không nhận tham số này.

`backend/app/insights.py` tính từ `attempts` trong 30 ngày gần nhất
(`INSIGHTS_WINDOW_DAYS`), chỉ gồm attempt có cả `confidence` và `correct` khác NULL:

- **Chính xác** của chủ đề = tỷ lệ `correct = true` trong số attempt có `confidence` và kết quả.
- **Độ tự tin** = trung bình confidence quy đổi `1 → 0`, `2 → 35`, `3 → 70`, `4 → 95`.
- **Nhận định**: chính xác ≥ 75% và tự tin ≥ 70 → Tương đối vững; chính xác ≥ 75%, tự tin < 70
  → Thiếu tự tin; chính xác < 75%, tự tin ≥ 70 → Có dấu hiệu hiểu sai; còn lại Cần củng cố;
  chưa có lượt nào có độ tự tin → Đang học.
- **Điểm mù**: attempt có `confidence >= 3` và `correct = false`; nhóm theo khái niệm
  (`Question.concept_id`), trả `concept_id`, `concept_title`, số lần, lần gần nhất, confidence
  trung bình và danh sách `question_ids`; câu đã lưu trữ không hiện. Sắp theo số lần giảm dần
  rồi gần nhất.

Chủ đề xuất hiện khi có ít nhất một câu `published`. Cửa sổ tính từ `now - 30 ngày` (attempt
đúng 30 ngày + 1 phút trước bị loại). Endpoint: `GET /api/insights/knowledge`.

