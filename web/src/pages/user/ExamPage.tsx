import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { ExamRunner } from "../../components/ExamRunner";
import { Button, Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

export default function ExamPage() {
  const examId = Number(useParams().id);
  const client = useQueryClient();
  const exam = useQuery({
    queryKey: qk.exam(examId),
    queryFn: () => userApi.exam(examId),
    enabled: Number.isInteger(examId),
  });
  // POST /api/exams/{id}/attempts returns 201 for a new attempt and 200 when
  // an unfinished one exists, so "start" is also "resume".
  const start = useMutation({ mutationFn: () => userApi.startAttempt(examId) });

  if (!Number.isInteger(examId)) return <ErrorNote error={new Error("bad id")} />;
  if (exam.isPending) return <Spinner />;
  if (exam.isError) return <ErrorNote error={exam.error} />;

  if (start.data) {
    return (
      <ExamRunner
        key={start.data.id}
        title={exam.data.title}
        initial={start.data}
        onLeave={() => {
          void client.invalidateQueries({ queryKey: qk.stats });
          void client.invalidateQueries({ queryKey: qk.wrong });
        }}
      />
    );
  }

  return (
    <div className="grid gap-4">
      <PageTitle>{exam.data.title}</PageTitle>
      <Card className="grid gap-3">
        <p>{exam.data.items.length} câu trắc nghiệm. Không giới hạn thời gian.</p>
        <p className="text-muted">
          Đáp án được lưu ngay khi bạn chọn. Nếu thoát giữa chừng, bấm lại để làm tiếp. Điểm và
          đáp án chỉ hiện sau khi nộp bài.
        </p>
        <Button disabled={start.isPending} onClick={() => start.mutate()}>
          {start.isPending ? "Đang mở…" : "Bắt đầu / làm tiếp"}
        </Button>
        <ErrorNote error={start.error} />
        <Link to="/exams" className="text-accent underline underline-offset-2">
          ← Danh sách đề
        </Link>
      </Card>
    </div>
  );
}
