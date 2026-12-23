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
