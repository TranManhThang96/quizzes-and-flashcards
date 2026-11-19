import { ProgressRing } from "./ProgressRing";

export function ScoreRing({
  score,
  correct,
  total,
}: {
  score: number | null;
  correct: number;
  total: number;
}) {
  return (
    <ProgressRing
      value={score ?? 0}
      size={140}
      label={score === null ? "Chưa có điểm" : `Điểm ${score} trên 100`}
    >
      <span className="font-display text-3xl font-semibold">{score ?? "—"}</span>
      <span className="text-xs text-muted">
        {correct}/{total} đúng
      </span>
    </ProgressRing>
  );
}
