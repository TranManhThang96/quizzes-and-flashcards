import { useEffect } from "react";
import type { Grade } from "../api/types";
import { GRADE_OPTIONS, gradeForKey } from "../lib/grades";

interface Props {
  onGrade: (grade: Grade) => void;
  disabled?: boolean;
}

export function GradeButtons({ onGrade, disabled = false }: Props) {
  useEffect(() => {
    if (disabled) return;
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const grade = gradeForKey(event.key);
      if (grade) onGrade(grade);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onGrade, disabled]);

  return (
    <div role="group" aria-label="Chấm mức nhớ" className="grid grid-cols-4 gap-2">
      {GRADE_OPTIONS.map((option) => (
        <button
          key={option.grade}
          type="button"
          disabled={disabled}
          onClick={() => onGrade(option.grade)}
          aria-keyshortcuts={option.key}
          className={`min-h-16 rounded-2xl px-1 text-lg font-semibold disabled:opacity-50 ${option.tone}`}
        >
          {option.label}
          <span aria-hidden="true" className="block text-xs font-normal opacity-80">
            {option.key}
          </span>
        </button>
      ))}
    </div>
  );
}
