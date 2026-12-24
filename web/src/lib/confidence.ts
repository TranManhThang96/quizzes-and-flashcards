import type { Confidence } from "../api/types";

export interface ConfidenceOption {
  value: Confidence;
  label: string;
  /** Lower-case key. 1-4 already grade a revealed card (lib/grades.ts). */
  key: "a" | "s" | "d" | "f";
}

export const CONFIDENCE_OPTIONS: readonly ConfidenceOption[] = [
  { value: 1, label: "Không biết", key: "a" },
  { value: 2, label: "Đoán", key: "s" },
  { value: 3, label: "Khá chắc chắn", key: "d" },
  { value: 4, label: "Hoàn toàn chắc chắn", key: "f" },
];

export function confidenceForKey(key: string): Confidence | null {
  const lower = key.toLowerCase();
  return CONFIDENCE_OPTIONS.find((option) => option.key === lower)?.value ?? null;
}
