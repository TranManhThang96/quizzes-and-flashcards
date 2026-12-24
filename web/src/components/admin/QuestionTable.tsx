import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminQuestion } from "../../api/types";
import { MASTERY_LEVELS, masteryLabel } from "../../lib/mastery";
import { FORMATS, type Format } from "../../lib/questionForm";
import { questionSummary, questionTitle } from "../../lib/questionText";
import { formatLabel, levelBadge, statusBadge } from "../../lib/status";
import { LEVELS, type Level } from "../../lib/levels";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Select } from "../ui/field";
import { useConfirm } from "../ui/Confirm";
import { useToast } from "../ui/Toast";
import { ErrorNote } from "../ui";
import { DataTable, type Column } from "./DataTable";
import { EmptyState } from "./EmptyState";
import { QuestionDrawer } from "./QuestionDrawer";
import { Pagination } from "./Pagination";
import { Toolbar } from "./Toolbar";

type QuestionStatus = "draft" | "published" | "archived";

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString("vi-VN");
}

export function QuestionTable({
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
  const [conceptId, setConceptId] = useState("");
  const [format, setFormat] = useState("");
  const [mastery, setMastery] = useState("");
  const [level, setLevel] = useState("");
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [drawerId, setDrawerId] = useState<number | null>(null);

  useEffect(() => {
    setSelected(new Set());
  }, [status, topicId, conceptId, format, mastery, level, page, pageSize]);

  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const conceptQuery = { topic_id: topicId ? Number(topicId) : undefined, limit: 200 };
  const concepts = useQuery({
    queryKey: qk.admin.concepts(conceptQuery),
    queryFn: () => adminApi.concepts(conceptQuery),
  });
  const query = {
    status: (statusLocked ? "draft" : status || undefined) as QuestionStatus | undefined,
    topic_id: topicId ? Number(topicId) : undefined,
    concept_id: conceptId ? Number(conceptId) : undefined,
    format: (format || undefined) as Format | undefined,
    mastery_level: mastery ? Number(mastery) : undefined,
    level: (level || undefined) as Level | undefined,
    limit: pageSize,
    offset: page * pageSize,
  };
  const questions = useQuery({
    queryKey: qk.admin.questions(query),
    queryFn: () => adminApi.questions(query),
  });

  const reset = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(0);
  };
  const onTopicChange = (value: string) => {
    setTopicId(value);
    setConceptId("");
    setPage(0);
  };

  const names = new Map(topics.data?.map((topic) => [topic.id, topic.name]));
  const needle = search.trim().toLowerCase();
  const rows = (questions.data ?? []).filter((question) => {
    if (!needle) return true;
    return `${question.id} ${questionTitle(question)} ${questionSummary(question)} ${question.concept_title}`
      .toLowerCase()
      .includes(needle);
  });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: qk.admin.questionsAll });
    void client.invalidateQueries({ queryKey: ["admin", "overview"] });
  };

  const bulk = useMutation({
    mutationFn: async (action: "publish" | "archive") => {
      const ids = [...selected];
      let done = 0;
      let failed = 0;
      for (const id of ids) {
        try {
          if (action === "publish") await adminApi.publishQuestion(id);
          else await adminApi.archiveQuestion(id);
          done += 1;
        } catch {
          failed += 1;
        }
      }
      return { done, failed };
    },
    onSuccess: ({ done, failed }, action) => {
      toast.show(
        `${action === "publish" ? "Đã xuất bản" : "Đã lưu trữ"} ${done} câu hỏi${failed ? `, ${failed} lỗi` : ""}`,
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
          await adminApi.archiveQuestion(row.id);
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
        title: `Lưu trữ ${selected.size} câu hỏi?`,
        body: "Câu hỏi đã lưu trữ sẽ rời khỏi kho published và hàng đợi duyệt.",
        confirmLabel: "Lưu trữ",
        tone: "danger",
      });
      if (!ok) return;
    }
    bulk.mutate(action);
  };

  const columns: Column<AdminQuestion>[] = [
    {
      key: "id",
      header: "ID",
      width: "70px",
      sortValue: (question) => question.id,
      render: (question) => <span className="font-mono text-[12px] text-muted">{question.id}</span>,
    },
    {
      key: "title",
      header: "Tiêu đề",
      sortValue: (question) => questionTitle(question),
      render: (question) => (
        <div className="max-w-[28rem]">
          <p className="truncate" title={questionTitle(question)}>
            {questionTitle(question)}
          </p>
          <p className="truncate text-[11px] text-muted">{questionSummary(question)}</p>
        </div>
      ),
    },
    {
      key: "format",
      header: "Định dạng",
      width: "130px",
      render: (question) => <Badge tone="muted">{formatLabel(question.format)}</Badge>,
    },
    {
      key: "mastery",
      header: "Mức",
      width: "130px",
      sortValue: (question) => question.mastery_level,
      render: (question) => <span className="text-[12px]">{masteryLabel(question.mastery_level)}</span>,
    },
    {
      key: "level",
      header: "Level",
      width: "90px",
      sortValue: (question) => question.level,
      render: (question) => <Badge tone={levelBadge(question.level).tone}>{question.level}</Badge>,
    },
    {
      key: "topic",
      header: "Chủ đề",
      width: "150px",
      render: (question) => (
        <span className="truncate text-[12px]">{names.get(question.topic_id) ?? `#${question.topic_id}`}</span>
      ),
    },
    {
      key: "concept",
      header: "Khái niệm",
      width: "180px",
      render: (question) => <span className="truncate text-[12px]">{question.concept_title}</span>,
    },
    {
      key: "status",
      header: "Trạng thái",
      width: "120px",
      render: (question) => <Badge tone={statusBadge(question.status).tone}>{statusBadge(question.status).label}</Badge>,
    },
    ...(showSource
      ? [
          {
            key: "source",
            header: "Nguồn",
            width: "80px",
            render: (question: AdminQuestion) => (
              <span className="font-mono text-[12px] text-muted">
                {question.source_id ? `#${question.source_id}` : "—"}
              </span>
            ),
          },
        ]
      : []),
    {
      key: "created",
      header: "Ngày",
      width: "100px",
      sortValue: (question) => question.created_at,
      render: (question) => <span className="text-[12px] text-muted">{formatDate(question.created_at)}</span>,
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
        <Select aria-label="Chủ đề" className="h-8 min-h-8 w-40! text-[12px]" value={topicId} onChange={(event) => onTopicChange(event.target.value)}>
          <option value="">Mọi chủ đề</option>
          {topics.data?.map((topic) => (
            <option key={topic.id} value={topic.id}>
              {topic.name}
            </option>
          ))}
        </Select>
        <Select aria-label="Khái niệm" className="h-8 min-h-8 w-40! text-[12px]" value={conceptId} onChange={(event) => reset(setConceptId)(event.target.value)}>
          <option value="">Mọi khái niệm</option>
          {concepts.data?.map((concept) => (
            <option key={concept.id} value={concept.id}>
              {concept.title}
            </option>
          ))}
        </Select>
        <Select aria-label="Định dạng" className="h-8 min-h-8 w-36! text-[12px]" value={format} onChange={(event) => reset(setFormat)(event.target.value)}>
          <option value="">Mọi định dạng</option>
          {FORMATS.map((entry) => (
            <option key={entry} value={entry}>
              {formatLabel(entry)}
            </option>
          ))}
        </Select>
        <Select aria-label="Mức làm chủ" className="h-8 min-h-8 w-36! text-[12px]" value={mastery} onChange={(event) => reset(setMastery)(event.target.value)}>
          <option value="">Mọi mức</option>
          {MASTERY_LEVELS.map((entry) => (
            <option key={entry} value={entry}>
              {masteryLabel(entry)}
            </option>
          ))}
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
      <ErrorNote error={questions.error} />
      <ErrorNote error={bulk.error ?? archiveAll.error} />
      <DataTable
        rows={rows}
        columns={columns}
        loading={questions.isPending}
        selectable
        selected={selected}
        onSelectedChange={setSelected}
        onRowClick={(question) => setDrawerId(question.id)}
        empty={
          <EmptyState
            title="Không có câu hỏi nào"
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
        hasNext={(questions.data?.length ?? 0) === pageSize}
        count={questions.data?.length}
      />
      <QuestionDrawer questionId={drawerId} onClose={() => setDrawerId(null)} onOpenQuestion={setDrawerId} />
    </div>
  );
}
