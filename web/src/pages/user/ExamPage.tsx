import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { ApiError } from "../../api/errors";
import { ExamRunner } from "../../components/ExamRunner";
import { Button, Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";
import { Icon } from "../../components/ui/icon";

export default function ExamPage() {
  const examId = Number(useParams().id);
  const [params] = useSearchParams();
  const client = useQueryClient();
  const [historyId, setHistoryId] = useState<number | null>(() => {
    const value = Number(params.get("attempt"));
    return Number.isInteger(value) && value > 0 ? value : null;
  });

  const exam = useQuery({
    queryKey: qk.exam(examId),
    queryFn: () => userApi.exam(examId),
    enabled: Number.isInteger(examId),
  });
  const history = useQuery({
    queryKey: ["attempt", historyId],
    queryFn: () => userApi.attempt(historyId!),
    enabled: historyId !== null,
  });
  // POST /api/exams/{id}/attempts returns 201 for a new attempt and 200 when
  // an unfinished one exists, so "start" is also "resume". A submitted attempt
  // makes the server answer 409; then load the newest submitted one instead.
  const start = useMutation({
    mutationFn: () => userApi.startAttempt(examId),
    onError: async (error) => {
      if (
        error instanceof ApiError &&
        (error.kind === "conflict" || error.status === 409)
      ) {
        const list = await userApi.attempts({ limit: 50 });
        const last = list.find((entry) => entry.exam_id === examId && entry.submitted_at);
        if (last) setHistoryId(last.id);
      }
    },
  });

  if (!Number.isInteger(examId)) return <ErrorNote error={new Error("bad id")} />;
  const onLeave = () => {
    void client.invalidateQueries({ queryKey: qk.stats });
    void client.invalidateQueries({ queryKey: qk.wrong });
    void client.invalidateQueries({ queryKey: qk.attempts });
    void client.invalidateQueries({ queryKey: qk.exams });
  };

  if (history.data) {
    return (
      <ExamRunner
        key={`${history.data.id}:${history.data.submitted_at ?? "open"}`}
        title={exam.data?.title ?? "Đề kiểm tra"}
        initial={history.data}
        onLeave={onLeave}
      />
    );
  }

  if (exam.isPending || (historyId !== null && history.isPending)) {
    return <Spinner />;
  }
  if (exam.isError && !historyId) return <ErrorNote error={exam.error} />;
  if (history.isError) return <ErrorNote error={history.error} />;

  if (start.data) {
    return (
      <ExamRunner
        key={start.data.id}
        title={exam.data?.title ?? "Đề kiểm tra"}
        initial={start.data}
        onLeave={onLeave}
      />
    );
  }

  return (
    <div className="grid gap-3">
      <Link
        to="/exams"
        className="inline-flex min-h-11 w-fit items-center gap-1 text-sm text-muted"
      >
        <Icon name="arrowLeft" size={16} />
        Danh sách đề
      </Link>
      <PageTitle>{exam.data?.title}</PageTitle>
      <Card className="grid gap-3">
        <p>{exam.data?.items.length ?? 0} câu trắc nghiệm. Không giới hạn thời gian.</p>
        <p className="text-muted">
          Đáp án được lưu ngay khi bạn chọn. Nếu thoát giữa chừng, bấm lại để làm tiếp.
          Điểm và đáp án chỉ hiện sau khi nộp bài.
        </p>
        <Button disabled={start.isPending} onClick={() => start.mutate()}>
          {start.isPending ? "Đang mở…" : "Bắt đầu / làm tiếp"}
        </Button>
        <ErrorNote error={start.error} />
      </Card>
    </div>
  );
}
