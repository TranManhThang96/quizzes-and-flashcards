import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import { ItemRow } from "../../components/ItemViews";
import { Button, ErrorNote, PageTitle, Spinner, inputClass } from "../../components/ui";
import { LEVELS } from "../../lib/levels";

const PAGE = 25;

export default function Items() {
  const [status, setStatus] = useState("");
  const [topicId, setTopicId] = useState("");
  const [kind, setKind] = useState("");
  const [level, setLevel] = useState("");
  const [offset, setOffset] = useState(0);

  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const query = {
    status: (status || undefined) as "draft" | "published" | "archived" | undefined,
    topic_id: topicId ? Number(topicId) : undefined,
    kind: (kind || undefined) as "flashcard" | "vocab" | "question" | undefined,
    level: (level || undefined) as "easy" | "medium" | "hard" | "expert" | undefined,
    limit: PAGE,
    offset,
  };
  const items = useQuery({
    queryKey: qk.admin.items(query),
    queryFn: () => adminApi.items(query),
  });
  const names = new Map(topics.data?.map((t) => [t.id, t.name]));

  const filter = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    setOffset(0);
  };

  return (
    <div className="grid max-w-4xl gap-4">
      <PageTitle>Item</PageTitle>
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4" role="search" aria-label="Lọc item">
        <select
          aria-label="Trạng thái"
          className={inputClass}
          value={status}
          onChange={(e) => filter(setStatus)(e.target.value)}
        >
          <option value="">Mọi trạng thái</option>
          <option value="draft">draft</option>
          <option value="published">published</option>
          <option value="archived">archived</option>
        </select>
        <select
          aria-label="Chủ đề"
          className={inputClass}
          value={topicId}
          onChange={(e) => filter(setTopicId)(e.target.value)}
        >
          <option value="">Mọi chủ đề</option>
          {topics.data?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Loại"
          className={inputClass}
          value={kind}
          onChange={(e) => filter(setKind)(e.target.value)}
        >
          <option value="">Mọi loại</option>
          <option value="flashcard">flashcard</option>
          <option value="vocab">vocab</option>
          <option value="question">question</option>
        </select>
        <select
          aria-label="Level"
          className={inputClass}
          value={level}
          onChange={(e) => filter(setLevel)(e.target.value)}
        >
          <option value="">Mọi level</option>
          {LEVELS.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </div>
      {items.isPending ? <Spinner /> : null}
      <ErrorNote error={items.error} />
      {items.data?.length === 0 ? <p className="text-muted">Không có item nào.</p> : null}
      <div className="grid gap-3">
        {items.data?.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            topicName={names.get(item.topic_id) ?? `#${item.topic_id}`}
            actions={["edit", "publish", "archive"]}
          />
        ))}
      </div>
      <div className="flex gap-2">
        <Button
          variant="secondary"
          disabled={offset === 0}
          onClick={() => setOffset(Math.max(0, offset - PAGE))}
        >
          Trang trước
        </Button>
        <Button
          variant="secondary"
          disabled={(items.data?.length ?? 0) < PAGE}
          onClick={() => setOffset(offset + PAGE)}
        >
          Trang sau
        </Button>
      </div>
    </div>
  );
}
