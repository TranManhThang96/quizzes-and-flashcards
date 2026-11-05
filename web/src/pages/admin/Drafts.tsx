import { useQuery } from "@tanstack/react-query";
import { adminApi, qk } from "../../api/endpoints";
import { ItemRow } from "../../components/ItemViews";
import { ErrorNote, PageTitle, Spinner } from "../../components/ui";

const QUERY = { status: "draft", limit: 50 } as const;

/** Approval queue: AI output is always a draft until an admin publishes it. */
export default function Drafts() {
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const drafts = useQuery({
    queryKey: qk.admin.items(QUERY),
    queryFn: () => adminApi.items(QUERY),
  });
  const names = new Map(topics.data?.map((t) => [t.id, t.name]));
  return (
    <div className="grid max-w-4xl gap-4">
      <PageTitle>Duyệt nháp</PageTitle>
      <p className="text-muted">
        Kiểm tra từng mục, nhất là tài chính và toán, rồi xuất bản hoặc bỏ. Đã duyệt thì rời hàng
        đợi.
      </p>
      {drafts.isPending ? <Spinner /> : null}
      <ErrorNote error={drafts.error} />
      {drafts.data?.length === 0 ? <p>Hàng đợi trống.</p> : null}
      <div className="grid gap-3">
        {drafts.data?.map((item) => (
          <ItemRow
            key={item.id}
            item={item}
            topicName={names.get(item.topic_id) ?? `#${item.topic_id}`}
            actions={["edit", "publish", "archive"]}
          />
        ))}
      </div>
    </div>
  );
}
