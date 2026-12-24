import { useEffect } from "react";
import type { Confidence } from "../api/types";
import { CONFIDENCE_OPTIONS, confidenceForKey } from "../lib/confidence";

interface Props {
  value: Confidence | null;
  onChange: (value: Confidence) => void;
  disabled?: boolean;
}

/** Four-level "how sure are you" chooser; A/S/D/F pick 1-4 (1-4 stay for grading). */
export function ConfidencePicker({ value, onChange, disabled = false }: Props) {
  useEffect(() => {
    if (disabled) return;
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const picked = confidenceForKey(event.key);
      if (picked) onChange(picked);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onChange, disabled]);

  return (
    <div role="group" aria-labelledby="confidence-label" className="grid gap-2">
      <p id="confidence-label" className="text-sm text-muted">
        Bạn chắc chắn đến đâu? Chọn trước khi xem đáp án.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {CONFIDENCE_OPTIONS.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              aria-keyshortcuts={option.key.toUpperCase()}
              onClick={() => onChange(option.value)}
              className={`min-h-11 rounded-2xl border-2 px-3 py-2 text-left text-sm disabled:opacity-60 ${
                selected
                  ? "border-accent bg-accent-soft font-semibold text-accent"
                  : "border-line bg-surface text-fg"
              }`}
            >
              {option.label}
              <span aria-hidden="true" className="ml-2 text-xs text-muted">
                {option.key.toUpperCase()}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
