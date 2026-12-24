import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminTopic } from "../../api/types";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/field";
import { Modal } from "../../components/ui/Modal";
import { useConfirm } from "../../components/ui/Confirm";
import { useToast } from "../../components/ui/Toast";
import { ErrorNote } from "../../components/ui";
import { DataTable, type Column } from "../../components/admin/DataTable";
import { EmptyState } from "../../components/admin/EmptyState";
import { PageHeader } from "../../components/admin/PageHeader";
import { Toolbar } from "../../components/admin/Toolbar";

function TopicName({ topic }: { topic: AdminTopic }) {
  const client = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(topic.name);
  const rename = useMutation({
    mutationFn: () => adminApi.renameTopic(topic.id, name.trim()),
    onSuccess: () => {
      toast.show("Đã đổi tên chủ đề");
      void client.invalidateQueries({ queryKey: qk.admin.topics });
    },
  });
  return (
    <div className="flex items-center gap-1">
      <Input
        aria-label={`Tên chủ đề ${topic.slug}`}
        className="h-8 min-h-8 w-48! text-[13px]"
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && name.trim() && name !== topic.name) rename.mutate();
        }}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={!name.trim() || name === topic.name}
        loading={rename.isPending}
        onClick={() => rename.mutate()}
      >
        Lưu
      </Button>
      <ErrorNote error={rename.error} />
    </div>
  );
}

function Actions({ topic }: { topic: AdminTopic }) {
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const remove = useMutation({
    mutationFn: () => adminApi.deleteTopic(topic.id),
    onSuccess: () => {
      toast.show(`Đã xoá chủ đề ${topic.name}`);
      void client.invalidateQueries({ queryKey: qk.admin.topics });
    },
  });
  const onDelete = async () => {
    const ok = await confirm({
      title: `Xoá chủ đề “${topic.name}”?`,
      body: "Chỉ xoá được chủ đề không còn khái niệm. Thao tác này không hoàn tác.",
      confirmLabel: "Xoá chủ đề",
      tone: "danger",
    });
    if (ok) remove.mutate();
  };
  return (
    <div className="flex items-center gap-1">
      <Button size="sm" variant="secondary" onClick={onDelete} loading={remove.isPending}>
        Xoá
      </Button>
      <ErrorNote error={remove.error} />
    </div>
  );
}

export default function Topics() {
  const client = useQueryClient();
  const toast = useToast();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => adminApi.createTopic(name.trim()),
    onSuccess: (topic) => {
      toast.show(`Đã tạo chủ đề ${topic.name}`);
      setName("");
      setCreating(false);
      void client.invalidateQueries({ queryKey: qk.admin.topics });
    },
  });

  const needle = search.trim().toLowerCase();
  const rows = (topics.data ?? []).filter(
    (topic) =>
      !needle ||
      topic.name.toLowerCase().includes(needle) ||
      topic.slug.toLowerCase().includes(needle),
  );

  const columns: Column<AdminTopic>[] = [
    { key: "name", header: "Tên", sortValue: (topic) => topic.name, render: (topic) => <TopicName topic={topic} /> },
    {
      key: "slug",
      header: "Slug",
      width: "180px",
      sortValue: (topic) => topic.slug,
      render: (topic) => <span className="font-mono text-[12px] text-muted">{topic.slug}</span>,
    },
    {
      key: "counts",
      header: "Câu hỏi",
      width: "220px",
      render: (topic) => (
        <span className="flex flex-wrap gap-1">
          <Badge tone="warn">{topic.counts?.draft ?? 0} nháp</Badge>
          <Badge tone="ok">{topic.counts?.published ?? 0} xb</Badge>
          <Badge tone="muted">{topic.counts?.archived ?? 0} lưu</Badge>
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      width: "100px",
      render: (topic) => (
        <div onClick={(event) => event.stopPropagation()}>
          <Actions topic={topic} />
        </div>
      ),
    },
  ];

  return (
    <div className="grid gap-5">
      <PageHeader
        title="Chủ đề"
        description="Mỗi câu hỏi thuộc đúng một chủ đề; slug ổn định sau khi tạo."
        action={<Button size="sm" icon={<span aria-hidden>+</span>} onClick={() => setCreating(true)}>Thêm chủ đề</Button>}
      />
      <Toolbar search={search} onSearch={setSearch} placeholder="Tìm chủ đề…" />
      <ErrorNote error={topics.error} />
      <DataTable
        rows={rows}
        columns={columns}
        loading={topics.isPending}
        empty={<EmptyState title="Chưa có chủ đề" body="Tạo chủ đề trước khi thêm câu hỏi." />}
      />
      <Modal
        open={creating}
        onClose={() => setCreating(false)}
        title="Thêm chủ đề"
        footer={
          <>
            <Button size="sm" variant="secondary" onClick={() => setCreating(false)}>
              Huỷ
            </Button>
            <Button
              size="sm"
              disabled={!name.trim()}
              loading={create.isPending}
              onClick={() => create.mutate()}
            >
              Tạo
            </Button>
          </>
        }
      >
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Tên chủ đề</span>
          <Input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && name.trim()) create.mutate();
            }}
            placeholder="Ví dụ: Tiếng Anh"
          />
        </label>
        <ErrorNote error={create.error} />
      </Modal>
    </div>
  );
}
