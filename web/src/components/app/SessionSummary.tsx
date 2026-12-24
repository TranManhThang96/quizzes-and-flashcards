import { useQueryClient } from "@tanstack/react-query";
import { qk } from "../../api/endpoints";
import type { Grade } from "../../api/types";
import { clock, summarizeSession } from "../../lib/studySummary";
import { Card, LinkButton } from "../ui";
import { ProgressRing } from "./ProgressRing";

const GRADE_CELLS: { grade: Grade; label: string; tone: string }[] = [
  { grade: "again", label: "Lại", tone: "text-danger" },
  { grade: "hard", label: "Khó", tone: "text-warn" },
  { grade: "good", label: "Được", tone: "text-accent" },
  { grade: "easy", label: "Dễ", tone: "text-ok" },
];

export function SessionSummary({
  grades,
  skipped,
  seconds,
  doneText,
}: {
  grades: readonly Grade[];
  skipped: number;
  seconds: number;
  doneText: string;
}) {
  const client = useQueryClient();
  const totals = summarizeSession(grades, seconds);
  const percent = Math.round(totals.accuracy * 100);

  const leave = () => {
    void client.invalidateQueries({ queryKey: qk.stats });
    void client.invalidateQueries({ queryKey: qk.insights });
    void client.invalidateQueries({ queryKey: ["queue"] });
    void client.invalidateQueries({ queryKey: qk.wrong });
    void client.invalidateQueries({ queryKey: qk.attempts });
    void client.invalidateQueries({ queryKey: ["stats", "series"] });
  };

  return (
    <Card className="grid justify-items-center gap-4 text-center">
      <p className="font-display text-2xl font-semibold">{doneText}</p>
      <ProgressRing value={percent} label={`Độ chính xác ${percent}%`}>
        <span className="font-display text-2xl font-semibold">{percent}%</span>
        <span className="text-xs text-muted">chính xác</span>
      </ProgressRing>
      <dl className="grid w-full grid-cols-4 gap-2">
        {GRADE_CELLS.map((cell) => (
          <div key={cell.grade} className="rounded-2xl bg-surface-2 px-1 py-2">
            <dt className={`text-xs ${cell.tone}`}>{cell.label}</dt>
            <dd className="font-display text-xl font-semibold">
              {totals.counts[cell.grade]}
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted">
        {totals.total} thẻ · {clock(totals.seconds)}
        {skipped > 0 ? ` · bỏ qua ${skipped}` : ""}
      </p>
      <div className="grid w-full gap-2">
        {totals.counts.again > 0 ? (
          <LinkButton to="/review-wrong" variant="secondary" onClick={leave}>
            Ôn câu sai
          </LinkButton>
        ) : null}
        <LinkButton to="/" onClick={leave}>
          Về hôm nay
        </LinkButton>
      </div>
    </Card>
  );
}
