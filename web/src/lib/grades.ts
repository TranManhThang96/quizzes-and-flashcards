import type { Grade } from "../api/types";

export interface GradeOption {
  grade: Grade;
  label: string;
  key: "1" | "2" | "3" | "4";
  /** Tailwind classes; colors come from theme tokens only. */
  tone: string;
}

export const GRADE_OPTIONS: readonly GradeOption[] = [
  { grade: "again", label: "Lại", key: "1", tone: "bg-danger text-on-danger" },
  { grade: "hard", label: "Khó", key: "2", tone: "bg-warn text-on-accent" },
  { grade: "good", label: "Được", key: "3", tone: "bg-accent text-on-accent" },
  { grade: "easy", label: "Dễ", key: "4", tone: "bg-ok text-on-accent" },
];

export function gradeForKey(key: string): Grade | null {
  return GRADE_OPTIONS.find((option) => option.key === key)?.grade ?? null;
}

export function gradeLabel(grade: Grade): string {
  return GRADE_OPTIONS.find((option) => option.grade === grade)?.label ?? grade;
}

/** Question items only accept again/good: right is `good`, wrong is `again`. */
export function gradeForQuestion(correct: boolean): Grade {
  return correct ? "good" : "again";
}
