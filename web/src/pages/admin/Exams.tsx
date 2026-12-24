import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminExamSummary } from "../../api/types";
import { questionTitle } from "../../lib/questionText";
import { statusBadge } from "../../lib/status";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Drawer } from "../../components/ui/Drawer";
import { useConfirm } from "../../components/ui/Confirm";
import { useToast } from "../../components/ui/Toast";
import { ErrorNote, Spinner } from "../../components/ui";
import { DataTable, type Column } from "../../components/admin/DataTable";
import { EmptyState } from "../../components/admin/EmptyState";
import { PageHeader } from "../../components/admin/PageHeader";
import { ExamBuilder } from "../../components/ExamBuilder";

function ExamDetailDrawer({ exam, onClose }: { exam: AdminExamSummary | null; onClose: () => void }) {
  const detail = useQuery({
    queryKey: ["admin", "exam", exam?.id],
    queryFn: () => adminApi.getExam(exam!.id),
    enabled: exam !== null,
  });
  return (
    <Drawer open={exam !== null} onClose={onClose} side="right" title={exam ? `Đề: ${exam.title}` : "Đề kiểm tra"}>
      {detail.isPending ? <Spinner /> : null}
      <ErrorNote error={detail.error} />
      {detail.data ? (
        <ol className="grid gap-2">
          {detail.data.items.map((item, index) => (
            <li key={item.id} className="rounded-md border border-line p-2 text-[13px]">
              <span className="flex items-center gap-1 text-[11px] text-muted">
                {index + 1}.
                <Badge tone="muted">{item.level}</Badge>
                <span className="font-mono">#{item.id}</span>
              </span>
              <p className="truncate" title={questionTitle(item)}>
                {questionTitle(item)}
              </p>
            </li>
          ))}
        </ol>
      ) : null}
    </Drawer>
  );
}

export default function Exams() {
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const exams = useQuery({ queryKey: qk.admin.exams, queryFn: adminApi.exams });
  const [detail, setDetail] = useState<AdminExamSummary | null>(null);

  const refresh = () => void client.invalidateQueries({ queryKey: qk.admin.exams });
  const action = useMutation({
    mutationFn: async (input: { id: number; kind: "publish" | "archive" | "delete" }) => {
      if (input.kind === "publish") return adminApi.publishExam(input.id);
      if (input.kind === "archive") return adminApi.archiveExam(input.id);
      return adminApi.deleteExam(input.id);
    },
    onSuccess: (_result, input) => {
      toast.show(
        input.kind === "publish" ? "Đã xuất bản đề" : input.kind === "archive" ? "Đã lưu trữ đề" : "Đã xoá đề",
        "ok",
      );
      refresh();
    },
    onError: (error) => toast.show(error instanceof Error ? error.message : "Thao tác thất bại", "danger"),
  });

  const run = async (exam: AdminExamSummary, kind: "publish" | "archive" | "delete") => {
    if (kind !== "publish") {
      const ok = await confirm({
        title: kind === "delete" ? `Xoá đề “${exam.title}”?` : `Lưu trữ đề “${exam.title}”?`,
        body: kind === "delete" ? "Đề sẽ bị xoá khỏi danh sách. Hành động không hoàn tác." : "Người học sẽ không thấy đề này nữa.",
        confirmLabel: kind === "delete" ? "Xoá đề" : "Lưu trữ",
        tone: "danger",
      });
      if (!ok) return;
    }
    action.mutate({ id: exam.id, kind });
  };

  const columns: Column<AdminExamSummary>[] = [
    {
      key: "id",
      header: "ID",
      width: "60px",
      sortValue: (exam) => exam.id,
      render: (exam) => <span className="font-mono text-[12px] text-muted">#{exam.id}</span>,
    },
    {
      key: "title",
      header: "Tiêu đề",
      sortValue: (exam) => exam.title,
      render: (exam) => <span className="font-medium">{exam.title}</span>,
    },
    {
      key: "status",
      header: "Trạng thái",
      width: "130px",
      render: (exam) => <Badge tone={statusBadge(exam.status).tone}>{statusBadge(exam.status).label}</Badge>,
    },
    {
      key: "items",
      header: "Số câu",
      width: "90px",
      align: "right",
      sortValue: (exam) => exam.item_count,
      render: (exam) => <span className="tabular-nums">{exam.item_count}</span>,
    },
    {
      key: "actions",
      header: "",
      width: "290px",
      render: (exam) => (
        <div className="flex flex-wrap justify-end gap-1" onClick={(event) => event.stopPropagation()}>
          <Button size="sm" variant="secondary" onClick={() => setDetail(exam)}>
            Xem câu
          </Button>
          {exam.status === "draft" ? (
            <Button size="sm" disabled={action.isPending} onClick={() => void run(exam, "publish")}>
              Xuất bản
            </Button>
          ) : null}
          {exam.status !== "archived" ? (
            <Button size="sm" variant="secondary" disabled={action.isPending} onClick={() => void run(exam, "archive")}>
              Lưu trữ
            </Button>
          ) : null}
          {exam.status === "draft" ? (
            <Button size="sm" variant="secondary" disabled={action.isPending} onClick={() => void run(exam, "delete")}>
              Xoá
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Đề kiểm tra"
        description="Cấu hình số câu theo chủ đề và level, xem trước rồi tạo đề nháp."
      />
      <ErrorNote error={action.error} />
      <ExamBuilder onCreated={() => refresh()} />
      <section className="grid gap-3">
        <h2 className="text-sm font-semibold">Danh sách đề</h2>
        <ErrorNote error={exams.error} />
        <DataTable
          rows={exams.data ?? []}
          columns={columns}
          loading={exams.isPending}
          onRowClick={setDetail}
          empty={<EmptyState title="Chưa có đề" body="Tạo đề đầu tiên bằng biểu mẫu phía trên." />}
        />
      </section>
      <ExamDetailDrawer exam={detail} onClose={() => setDetail(null)} />
    </div>
  );
}
