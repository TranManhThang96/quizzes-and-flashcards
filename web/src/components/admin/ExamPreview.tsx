import type { AdminItem } from "../../api/types";
import { itemTitle } from "../../lib/itemText";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { EmptyState } from "./EmptyState";

export function ExamPreview({
  items,
  topicName,
  onReplace,
  replacing,
  replaceFailed,
}: {
  items: AdminItem[];
  topicName: (id: number) => string;
  onReplace: (item: AdminItem) => void;
  replacing: boolean;
  replaceFailed: boolean;
}) {
  if (items.length === 0) {
    return (
      <EmptyState
        title="Chưa có bản xem trước"
        body="Cấu hình số câu bên trái rồi bấm Xem trước để bốc câu từ kho đã xuất bản."
      />
    );
  }
  return (
    <div className="grid gap-2">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">Bản xem trước</h2>
        <span className="text-[12px] text-muted">{items.length} câu</span>
      </div>
      <ol className="grid gap-1">
        {items.map((item, index) => (
          <li key={item.id} className="flex items-start gap-2 rounded-md border border-line p-2">
            <span className="w-6 shrink-0 text-right font-mono text-[12px] text-muted">{index + 1}.</span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1 text-[11px] text-muted">
                {topicName(item.topic_id)}
                <Badge tone="muted">{item.level}</Badge>
                <span className="font-mono">#{item.id}</span>
              </p>
              <p className="truncate text-[13px]" title={itemTitle(item)}>
                {itemTitle(item)}
              </p>
            </div>
            <Button size="sm" variant="secondary" disabled={replacing} onClick={() => onReplace(item)}>
              Đổi câu
            </Button>
          </li>
        ))}
      </ol>
      {replaceFailed ? (
        <p role="alert" className="text-[12px] text-danger">
          Không còn câu nào khác cùng chủ đề và level để thay.
        </p>
      ) : null}
    </div>
  );
}
