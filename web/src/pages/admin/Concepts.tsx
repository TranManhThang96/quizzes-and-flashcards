import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { adminApi, qk } from "../../api/endpoints";
import { messageFor } from "../../api/errors";
import type { AdminConcept } from "../../api/types";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Input, Select, Textarea } from "../../components/ui/field";
import { Modal } from "../../components/ui/Modal";
import { useConfirm } from "../../components/ui/Confirm";
import { useToast } from "../../components/ui/Toast";
import { ErrorNote } from "../../components/ui";
import { DataTable, type Column } from "../../components/admin/DataTable";
import { EmptyState } from "../../components/admin/EmptyState";
import { PageHeader } from "../../components/admin/PageHeader";
import { Toolbar } from "../../components/admin/Toolbar";

function normalize(title: string): string {
  return title.trim().replace(/\s+/g, " ").toLowerCase();
}

export default function Concepts() {
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [params] = useSearchParams();
  const [topicId, setTopicId] = useState(params.get("topic_id") ?? "");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<AdminConcept | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [mergeOpen, setMergeOpen] = useState(false);
  const [targetId, setTargetId] = useState("");

  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const query = { topic_id: topicId ? Number(topicId) : undefined, q: search.trim() || undefined, limit: 200 };
  const concepts = useQuery({ queryKey: qk.admin.concepts(query), queryFn: () => adminApi.concepts(query) });
  const warningTopicId = editing ? editing.topic_id : topicId ? Number(topicId) : null;
  const allInTopic = useQuery({
    queryKey: qk.admin.concepts({ topic_id: warningTopicId ?? undefined, limit: 200 }),
    queryFn: () => adminApi.concepts({ topic_id: warningTopicId ?? undefined, limit: 200 }),
    enabled: warningTopicId !== null,
  });
  const rows = concepts.data ?? [];
  const sameTopicRows = warningTopicId === null ? [] : (allInTopic.data ?? []);
  const selectedRows = rows.filter((row) => selected.has(row.id));
  const selectedTopics = new Set(selectedRows.map((row) => row.topic_id));
  const canMerge = selectedRows.length >= 2 && selectedTopics.size === 1;

  const refresh = () => {
    void client.invalidateQueries({ queryKey: qk.admin.conceptsAll });
    void client.invalidateQueries({ queryKey: ["admin", "overview"] });
  };

  const save = useMutation({
    mutationFn: () =>
      editing
        ? adminApi.patchConcept(editing.id, { title: title.trim(), summary: summary.trim() })
        : adminApi.createConcept({ topic_id: Number(topicId), title: title.trim(), summary: summary.trim() }),
    onSuccess: () => {
      toast.show(editing ? "Đã lưu khái niệm" : "Đã tạo khái niệm");
      setEditing(null);
      setCreating(false);
      refresh();
    },
  });

  const remove = useMutation({
    mutationFn: (id: number) => adminApi.deleteConcept(id),
    onSuccess: () => { toast.show("Đã xoá khái niệm"); refresh(); },
    onError: (error) => toast.show(messageFor(error), "danger"),
  });

  const merge = useMutation({
    mutationFn: () =>
      adminApi.mergeConcepts({
        target_id: Number(targetId),
        source_ids: selectedRows.map((row) => row.id).filter((id) => id !== Number(targetId)),
      }),
    onSuccess: (result) => {
      toast.show(`Đã gộp ${result.moved} câu vào khái niệm đích`);
      setMergeOpen(false);
      setSelected(new Set());
      refresh();
    },
    onError: (error) => toast.show(messageFor(error), "danger"),
  });

  const openCreate = () => { setEditing(null); setTitle(""); setSummary(""); setCreating(true); };
  const openEdit = (concept: AdminConcept) => { setEditing(concept); setTitle(concept.title); setSummary(concept.summary); setCreating(true); };
  const duplicate = (candidate: AdminConcept | null) =>
    title.trim() !== "" &&
    sameTopicRows.some((row) => row.id !== candidate?.id && normalize(row.title) === normalize(title));

  const columns: Column<AdminConcept>[] = [
    { key: "id", header: "ID", width: "70px", render: (concept) => <span className="font-mono text-[12px] text-muted">{concept.id}</span> },
    { key: "title", header: "Tiêu đề", render: (concept) => <div><p className="truncate font-medium">{concept.title}</p><p className="truncate text-[11px] text-muted">{concept.summary}</p></div> },
    { key: "topic", header: "Chủ đề", width: "150px", render: (concept) => <span className="text-[12px]">{concept.topic_name}</span> },
    { key: "questions", header: "Số câu", width: "90px", align: "right", render: (concept) => <span className="tabular-nums">{concept.question_count}</span> },
    { key: "actions", header: "", width: "150px", render: (concept) => (
      <div className="flex gap-1" onClick={(event) => event.stopPropagation()}>
        <Button size="sm" variant="secondary" onClick={() => openEdit(concept)}>Sửa</Button>
        <Button size="sm" variant="danger" onClick={async () => {
          const ok = await confirm({ title: `Xoá khái niệm “${concept.title}”?`, body: "Chỉ xoá được khi không còn câu hỏi nào.", confirmLabel: "Xoá", tone: "danger" });
          if (ok) remove.mutate(concept.id);
        }}>Xoá</Button>
      </div>
    )},
  ];

  return (
    <div className="grid gap-4">
      <PageHeader
        title="Khái niệm"
        description="Gom câu hỏi cũ thành khái niệm: gộp các khái niệm cùng chủ đề để cross-check và giới hạn concept mới/ngày có tác dụng."
        action={
          <Button size="sm" onClick={openCreate} disabled={!topicId}>Thêm khái niệm</Button>
        }
      />
      <Toolbar search={search} onSearch={setSearch} placeholder="Tìm theo tiêu đề…">
        <Select aria-label="Chủ đề" className="h-8 min-h-8 w-40! text-[12px]" value={topicId} onChange={(event) => { setTopicId(event.target.value); setSelected(new Set()); }}>
          <option value="">Mọi chủ đề</option>
          {topics.data?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
        </Select>
        <Button
          size="sm"
          variant="secondary"
          disabled={!canMerge}
          onClick={() => { setTargetId(String(selectedRows[0]?.id ?? "")); setMergeOpen(true); }}
        >
          Gộp vào…
        </Button>
      </Toolbar>
      {selectedRows.length > 1 && selectedTopics.size > 1 ? (
        <p role="status" className="text-[12px] text-warn">Chọn các khái niệm cùng một chủ đề để gộp.</p>
      ) : null}
      <ErrorNote error={concepts.error ?? save.error ?? merge.error} />
      <DataTable
        rows={rows}
        columns={columns}
        loading={concepts.isPending}
        selectable
        selected={selected}
        onSelectedChange={setSelected}
        empty={<EmptyState title="Chưa có khái niệm" body="Tạo câu hỏi mới hoặc chọn chủ đề rồi thêm khái niệm." />}
      />
      <Modal open={creating} onClose={() => setCreating(false)} title={editing ? "Sửa khái niệm" : "Thêm khái niệm"}>
        <div className="grid gap-3">
          {!editing ? (
            <label className="grid gap-1 text-[13px]">
              <span className="font-medium">Chủ đề</span>
              <Select value={topicId} onChange={(event) => setTopicId(event.target.value)}>
                <option value="">Chọn chủ đề…</option>
                {topics.data?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
              </Select>
            </label>
          ) : null}
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Tên khái niệm</span>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} />
          </label>
          {duplicate(editing) ? (
            <p role="status" className="text-[12px] text-warn">Đã có khái niệm trùng tên trong chủ đề. Vẫn có thể lưu, nhưng nên gộp.</p>
          ) : null}
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Tóm tắt</span>
            <Textarea value={summary} onChange={(event) => setSummary(event.target.value)} />
          </label>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setCreating(false)}>Huỷ</Button>
            <Button size="sm" loading={save.isPending} disabled={!title.trim() || (!editing && !topicId)} onClick={() => save.mutate()}>Lưu</Button>
          </div>
        </div>
      </Modal>
      <Modal open={mergeOpen} onClose={() => setMergeOpen(false)} title="Gộp khái niệm">
        <div className="grid gap-3">
          <p className="text-[13px] text-muted">
            Chuyển toàn bộ {selectedRows.reduce((sum, row) => sum + row.question_count, 0)} câu của {selectedRows.length} khái niệm vào khái niệm đích rồi xoá các khái niệm còn lại. Lịch sử làm bài giữ nguyên.
          </p>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Khái niệm đích</span>
            <Select value={targetId} onChange={(event) => setTargetId(event.target.value)}>
              {selectedRows.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
            </Select>
          </label>
          <div className="flex flex-wrap gap-1">
            {selectedRows.map((row) => <Badge key={row.id} tone={String(row.id) === targetId ? "accent" : "muted"}>{row.title}</Badge>)}
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setMergeOpen(false)}>Huỷ</Button>
            <Button size="sm" loading={merge.isPending} disabled={!targetId} onClick={() => merge.mutate()}>Gộp</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
