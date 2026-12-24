import type { DuplicateMatch } from "../../api/types";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { statusBadge } from "../../lib/status";

export function DuplicatePanel({
  matches,
  blocking,
  onOpen,
}: {
  matches: DuplicateMatch[];
  blocking?: boolean;
  onOpen: (questionId: number) => void;
}) {
  if (matches.length === 0) return null;
  return (
    <section className="rounded-md border border-line bg-surface-2 p-3">
      <p className="mb-2 text-[12px] font-semibold">
        {blocking ? "Trùng với câu đã có" : "Câu tương tự đã có"}
      </p>
      <ul className="grid gap-1">
        {matches.map((match) => (
          <li key={`${match.question_id}-${match.source}`} className="flex items-center gap-2 text-[12px]">
            <Badge tone={match.blocking ? "danger" : "warn"}>
              {Math.round(match.similarity * 100)}%
            </Badge>
            <span className="min-w-0 flex-1 truncate" title={match.title}>
              #{match.question_id} · {match.title}
            </span>
            <Badge tone={statusBadge(match.status).tone}>{match.status}</Badge>
            <Button size="sm" variant="ghost" onClick={() => onOpen(match.question_id)}>
              Xem câu gốc
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
