import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminExamSummary } from "../../api/types";
import { ExamBuilder } from "../../components/ExamBuilder";
import { itemTitle } from "../../components/ItemViews";
import { Button, Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

function ExamRow({ exam }: { exam: AdminExamSummary }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const refresh = () => void client.invalidateQueries({ queryKey: qk.admin.exams });
  const detail = useQuery({
    queryKey: ["admin", "exam", exam.id],
    queryFn: () => adminApi.getExam(exam.id),
    enabled: open,
  });
  const publish = useMutation({ mutationFn: () => adminApi.publishExam(exam.id), onSuccess: refresh });
  const archive = useMutation({ mutationFn: () => adminApi.archiveExam(exam.id), onSuccess: refresh });
  const remove = useMutation({ mutationFn: () => adminApi.deleteExam(exam.id), onSuccess: refresh });
  const error = publish.error ?? archive.error ?? remove.error;
  return (
    <li className="grid gap-2 rounded-card border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="font-semibold">{exam.title}</span>
          <span className="ml-2 text-sm text-muted">
            {exam.status} · {exam.item_count} câu
          </span>
        </span>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" className="min-h-9" onClick={() => setOpen(!open)}>
            {open ? "Ẩn" : "Xem câu"}
          </Button>
          {exam.status === "draft" ? (
            <>
              <Button className="min-h-9" disabled={publish.isPending} onClick={() => publish.mutate()}>
                Xuất bản (khóa danh sách)
              </Button>
              <Button variant="danger" className="min-h-9" onClick={() => remove.mutate()}>
                Xóa
              </Button>
            </>
          ) : null}
          {exam.status !== "archived" ? (
            <Button variant="secondary" className="min-h-9" onClick={() => archive.mutate()}>
              Lưu trữ
            </Button>
          ) : null}
        </div>
      </div>
      <ErrorNote error={error} />
      {open && detail.data ? (
        <ol className="list-decimal pl-5 text-sm">
          {detail.data.items.map((item) => (
            <li key={item.id}>
              {item.level} · {itemTitle(item)}
            </li>
          ))}
        </ol>
      ) : null}
    </li>
  );
}

export default function Exams() {
  const exams = useQuery({ queryKey: qk.admin.exams, queryFn: adminApi.exams });
  const [created, setCreated] = useState<string | null>(null);
  return (
    <div className="grid max-w-4xl gap-6">
      <PageTitle>Đề kiểm tra</PageTitle>
      {created ? (
        <p role="status" className="rounded-xl bg-accent-soft p-3">
          Đã tạo đề nháp "{created}". Xuất bản ở danh sách bên dưới để người dùng làm được.
        </p>
      ) : null}
      <ExamBuilder onCreated={(exam) => setCreated(exam.title)} />
      <Card className="grid gap-3">
        <p className="font-semibold">Danh sách đề</p>
        {exams.isPending ? <Spinner /> : null}
        <ErrorNote error={exams.error} />
        <ul className="grid gap-3">
          {exams.data?.map((exam) => (
            <ExamRow key={exam.id} exam={exam} />
          ))}
        </ul>
      </Card>
    </div>
  );
}
