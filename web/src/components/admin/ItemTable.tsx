import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminItem } from "../../api/types";
import { kindLabel, levelBadge, statusBadge } from "../../lib/status";
import { itemSummary, itemTitle } from "../../lib/itemText";
import { LEVELS } from "../../lib/levels";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Select } from "../ui/field";
import { useConfirm } from "../ui/Confirm";
import { useToast } from "../ui/Toast";
import { ErrorNote } from "../ui";
import { DataTable, type Column } from "./DataTable";
import { EmptyState } from "./EmptyState";
import { ItemDrawer } from "./ItemDrawer";
import { Pagination } from "./Pagination";
import { Toolbar } from "./Toolbar";

type ItemStatus = "draft" | "published" | "archived";

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("vi-VN");
}

export function ItemTable({
  statusLocked = false,
  showSource = false,
  allowArchiveAll = false,
}: {
  statusLocked?: boolean;
  showSource?: boolean;
  allowArchiveAll?: boolean;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [params] = useSearchParams();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(() => {
    if (statusLocked) return "";
    const fromUrl = params.get("status");
    return fromUrl === "draft" || fromUrl === "published" || fromUrl === "archived" ? fromUrl : "";
  });
  const [topicId, setTopicId] = useState("");
  const [kind, setKind] = useState("");
  const [level, setLevel] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [drawerId, setDrawerId] = useState<number | null>(null);

  useEffect(() => {
    setSelected(new Set());
  }, [status, topicId, kind, level, page, pageSize]);

  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const query = {
    status: (statusLocked ? "draft" : status || undefined) as ItemStatus | undefined,
    topic_id: topicId ? Number(topicId) : undefined,
    kind: (kind || undefined) as "flashcard" | "vocab" | "question" | undefined,
    level: (level || undefined) as "easy" | "medium" | "hard" | "expert" | undefined,
    limit: pageSize,
    offset: page * pageSize,
  };
  const items = useQuery({
    queryKey: qk.admin.items(query),
    queryFn: () => adminApi.items(query),
  });

  const reset = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(0);
  };

  const names = new Map(topics.data?.map((topic) => [topic.id, topic.name]));
  const needle = search.trim().toLowerCase();
  const rows = (items.data ?? []).filter((item) => {
    if (!needle) return true;
    return `${item.id} ${itemTitle(item)} ${itemSummary(item)}`.toLowerCase().includes(needle);
  });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: qk.admin.itemsAll });
    void client.invalidateQueries({ queryKey: ["admin", "overview"] });
  };

  const bulk = useMutation({
    mutationFn: async (action: "publish" | "archive") => {
      const ids = [...selected];
      let done = 0;
      let failed = 0;
      for (const id of ids) {
        try {
          if (action === "publish") await adminApi.publishItem(id);
          else await adminApi.archiveItem(id);
          done += 1;
        } catch {
          failed += 1;
        }
      }
      return { done, failed };
    },
    onSuccess: ({ done, failed }, action) => {
      toast.show(
        `${action === "publish" ? "Đã xuất bản" : "Đã lưu trữ"} ${done} item${failed ? `, ${failed} lỗi` : ""}`,
        failed ? "warn" : "ok",
      );
      setSelected(new Set());
      refresh();
    },
  });

  const archiveAll = useMutation({
    mutationFn: async () => {
      let done = 0;
      let failed = 0;
      for (const row of rows) {
        try {
          await adminApi.archiveItem(row.id);
          done += 1;
        } catch {
          failed += 1;
        }
      }
      return { done, failed };
    },
    onSuccess: ({ done, failed }) => {
      toast.show(`Đã bỏ ${done} nháp${failed ? `, ${failed} lỗi` : ""}`, failed ? "warn" : "ok");
      setSelected(new Set());
      refresh();
    },
  });

  const runArchiveAll = async () => {
    if (rows.length === 0) return;
    const ok = await confirm({
      title: `Bỏ tất cả ${rows.length} nháp đang hiển thị?`,
      body: "Các câu này chuyển sang trạng thái lưu trữ và không còn trong hàng đợi duyệt.",
      confirmLabel: "Bỏ tất cả",
      tone: "danger",
    });
    if (ok) archiveAll.mutate();
  };

  const runBulk = async (action: "publish" | "archive") => {
    if (selected.size === 0) return;
    if (action === "archive") {
      const ok = await confirm({
        title: `Lưu trữ ${selected.size} item?`,
        body: "Item đã lưu trữ sẽ rời khỏi kho published và hàng đợi duyệt.",
        confirmLabel: "Lưu trữ",
        tone: "danger",
      });
      if (!ok) return;
    }
    bulk.mutate(action);
  };

  const columns: Column<AdminItem>[] = [
    {
      key: "id",
      header: "ID",
      width: "70px",
      sortValue: (item) => item.id,
      render: (item) => <span className="font-mono text-[12px] text-muted">{item.id}</span>,
    },
    {
      key: "title",
      header: "Tiêu đề",
      sortValue: (item) => itemTitle(item),
      render: (item) => (
        <div className="max-w-[28rem]">
          <p className="truncate" title={itemTitle(item)}>
            {itemTitle(item)}
          </p>
          <p className="truncate text-[11px] text-muted">{itemSummary(item)}</p>
        </div>
      ),
    },
    {
      key: "kind",
      header: "Loại",
      width: "110px",
      render: (item) => <Badge tone="muted">{kindLabel(item.kind)}</Badge>,
    },
    {
      key: "level",
      header: "Level",
      width: "90px",
      sortValue: (item) => item.level,
      render: (item) => <Badge tone={levelBadge(item.level).tone}>{item.level}</Badge>,
    },
    {
      key: "topic",
      header: "Chủ đề",
      width: "150px",
      render: (item) => (
        <span className="truncate text-[12px]">{names.get(item.topic_id) ?? `#${item.topic_id}`}</span>
      ),
    },
    {
      key: "status",
      header: "Trạng thái",
      width: "120px",
      render: (item) => <Badge tone={statusBadge(item.status).tone}>{statusBadge(item.status).label}</Badge>,
    },
    ...(showSource
      ? [
          {
            key: "source",
            header: "Nguồn",
            width: "80px",
            render: (item: AdminItem) => (
              <span className="font-mono text-[12px] text-muted">
                {item.source_id ? `#${item.source_id}` : "—"}
              </span>
            ),
          },
        ]
      : []),
    {
      key: "created",
      header: "Ngày",
      width: "100px",
      sortValue: (item) => item.created_at,
      render: (item) => <span className="text-[12px] text-muted">{formatDate(item.created_at)}</span>,
    },
  ];

  return (
    <div className="grid gap-3">
      <Toolbar search={search} onSearch={setSearch} placeholder="Tìm trong trang này…">
        {statusLocked ? null : (
          <Select aria-label="Trạng thái" className="h-8 min-h-8 w-36! text-[12px]" value={status} onChange={(event) => reset(setStatus)(event.target.value)}>
            <option value="">Mọi trạng thái</option>
            <option value="draft">Nháp</option>
            <option value="published">Đã xuất bản</option>
            <option value="archived">Lưu trữ</option>
          </Select>
        )}
        <Select aria-label="Chủ đề" className="h-8 min-h-8 w-40! text-[12px]" value={topicId} onChange={(event) => reset(setTopicId)(event.target.value)}>
          <option value="">Mọi chủ đề</option>
          {topics.data?.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Loại" className="h-8 min-h-8 w-32! text-[12px]" value={kind} onChange={(event) => reset(setKind)(event.target.value)}>
          <option value="">Mọi loại</option>
          <option value="question">Trắc nghiệm</option>
          <option value="flashcard">Flashcard</option>
          <option value="vocab">Từ vựng</option>
        </Select>
        <Select aria-label="Level" className="h-8 min-h-8 w-28! text-[12px]" value={level} onChange={(event) => reset(setLevel)(event.target.value)}>
          <option value="">Mọi level</option>
          {LEVELS.map((entry) => (
            <option key={entry}>{entry}</option>
          ))}
        </Select>
        <div className="ml-auto flex gap-1">
          <Button size="sm" variant="secondary" disabled={selected.size === 0 || bulk.isPending} onClick={() => void runBulk("publish")}>
            Xuất bản {selected.size || ""}
          </Button>
          <Button size="sm" variant="secondary" disabled={selected.size === 0 || bulk.isPending} onClick={() => void runBulk("archive")}>
            Lưu trữ {selected.size || ""}
          </Button>
          {allowArchiveAll ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={rows.length === 0 || archiveAll.isPending}
              onClick={() => void runArchiveAll()}
            >
              Bỏ tất cả
            </Button>
          ) : null}
        </div>
      </Toolbar>
      <ErrorNote error={items.error} />
      <ErrorNote error={bulk.error ?? archiveAll.error} />
      <DataTable
        rows={rows}
        columns={columns}
        loading={items.isPending}
        selectable
        selected={selected}
        onSelectedChange={setSelected}
        onRowClick={(item) => setDrawerId(item.id)}
        empty={
          <EmptyState
            title="Không có item nào"
            body="Thử bỏ bớt bộ lọc, hoặc sinh nội dung từ màn Nguồn & sinh."
          />
        }
      />
      <Pagination
        page={page}
        pageSize={pageSize}
        onPage={setPage}
        onPageSize={(size) => {
          setPageSize(size);
          setPage(0);
        }}
        hasNext={(items.data?.length ?? 0) === pageSize}
        count={items.data?.length}
      />
      <ItemDrawer itemId={drawerId} onClose={() => setDrawerId(null)} onOpenItem={setDrawerId} />
    </div>
  );
}
