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

## Độ tự tin và điểm mù

Mỗi lượt ôn (`study`, `wrong_queue`) ghi thêm `review_logs.confidence`: 1 Không biết, 2 Đoán,
3 Khá chắc chắn, 4 Hoàn toàn chắc chắn. API từ chối (422) lượt ôn thiếu giá trị này. Đề kiểm
tra chưa hỏi độ tự tin nên log `exam` và log cũ trước migration `0010` có `confidence = NULL`.
**Độ tự tin không ảnh hưởng lịch**: `schedule()` không nhận tham số này.

`backend/app/insights.py` tính từ `review_logs` trong 30 ngày gần nhất
(`INSIGHTS_WINDOW_DAYS`):

- **Chính xác** của chủ đề = tỷ lệ `correct = true` trong số log có `confidence`.
- **Độ tự tin** = trung bình confidence quy đổi `1 → 0`, `2 → 35`, `3 → 70`, `4 → 95`.
- **Nhận định**: chính xác ≥ 75% và tự tin ≥ 70 → Tương đối vững; chính xác ≥ 75%, tự tin < 70
  → Thiếu tự tin; chính xác < 75%, tự tin ≥ 70 → Có dấu hiệu hiểu sai; còn lại Cần củng cố;
  chưa có lượt nào có độ tự tin → Đang học.
- **Điểm mù**: câu có log `confidence >= 3` và `correct = false`; nhóm theo câu hỏi (bước 3 sẽ
  nhóm theo concept), sắp theo số lần giảm dần rồi gần nhất; câu đã lưu trữ không hiện.

Cửa sổ tính từ `now - 30 ngày` (log đúng 30 ngày + 1 phút trước bị loại). Endpoint:
`GET /api/insights/knowledge`.

