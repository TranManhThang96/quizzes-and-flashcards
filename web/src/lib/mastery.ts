export type MasteryLevel = 1 | 2 | 3 | 4;
export const MASTERY_LEVELS: readonly MasteryLevel[] = [1, 2, 3, 4];

export function masteryLabel(level: number): string {
  return (
    { 1: "1 · Nhận biết", 2: "2 · Nhớ lại", 3: "3 · Hiểu bản chất", 4: "4 · Vận dụng" } as Record<number, string>
  )[level] ?? String(level);
}
