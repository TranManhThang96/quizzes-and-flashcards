import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";
import { Icon } from "../../components/ui/icon";

export default function Exams() {
  const [tab, setTab] = useState<"todo" | "history">("todo");
  const exams = useQuery({ queryKey: qk.exams, queryFn: userApi.exams });
  const attempts = useQuery({
    queryKey: qk.attempts,
    queryFn: () => userApi.attempts({ limit: 50 }),
  });

  if (exams.isPending) return <Spinner />;
  if (exams.isError) return <ErrorNote error={exams.error} />;

  const history = attempts.data ?? [];

  return (
    <div className="grid gap-3">
      <PageTitle>Đề kiểm tra</PageTitle>
      <div className="inline-flex w-fit rounded-full border border-line bg-surface p-0.5 text-sm">
        <button
          type="button"
          onClick={() => setTab("todo")}
          aria-pressed={tab === "todo"}
          className={`min-h-9 rounded-full px-3 ${
            tab === "todo" ? "bg-accent-soft font-semibold text-accent" : "text-muted"
          }`}
        >
          Có thể làm
        </button>
        <button
          type="button"
          onClick={() => setTab("history")}
          aria-pressed={tab === "history"}
          className={`min-h-9 rounded-full px-3 ${
            tab === "history" ? "bg-accent-soft font-semibold text-accent" : "text-muted"
          }`}
        >
          Lịch sử {history.length > 0 ? history.length : ""}
        </button>
      </div>

      {tab === "todo" ? (
        <ul className="grid gap-3">
          {exams.data.length === 0 ? (
            <li>
              <Card>Chưa có đề nào được xuất bản.</Card>
            </li>
          ) : null}
          {exams.data.map((exam) => (
            <li key={exam.id}>
              <Link
                to={`/exams/${exam.id}`}
                className="flex min-h-14 items-center justify-between gap-3 rounded-card border border-line bg-surface p-4"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{exam.title}</span>
                  <span className="text-sm text-muted">
                    {exam.item_count} câu
                    {exam.attempt_count > 0 ? ` · ${exam.attempt_count} lần làm` : ""}
                  </span>
                </span>
                {exam.best_score !== null ? (
                  <span className="shrink-0 rounded-full bg-accent-soft px-3 py-1 text-sm font-semibold text-accent">
                    {exam.best_score}/100
                  </span>
                ) : (
                  <Icon name="chevron" size={18} className="text-muted" />
                )}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid gap-2">
          {history.length === 0 ? (
            <li>
              <Card>Bạn chưa nộp bài nào.</Card>
            </li>
          ) : null}
          {history.map((attempt) => (
            <li key={attempt.id}>
              <Link
                to={`/exams/${attempt.exam_id}?attempt=${attempt.id}`}
                className="flex min-h-14 items-center justify-between gap-3 rounded-card border border-line bg-surface p-4"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {attempt.exam_title}
                  </span>
                  <span className="text-xs text-muted">
                    {attempt.correct}/{attempt.total} đúng ·{" "}
                    {attempt.submitted_at
                      ? new Date(attempt.submitted_at).toLocaleDateString("vi-VN")
                      : "chưa nộp"}
                  </span>
                </span>
                <span className="shrink-0 font-display text-xl font-semibold">
                  {attempt.score ?? "—"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <ErrorNote error={attempts.error} />
    </div>
  );
}
