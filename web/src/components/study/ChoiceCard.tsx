import { useState } from "react";
import type { StudyCardProps } from "../StudyCard";
import { Button } from "../ui";
import { list, text } from "./content";

/** mcq / true_false: pick an option; the server grades and returns explanation. */
export function ChoiceCard({ card, busy, confidence, result, onAnswer, onContinue }: StudyCardProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const content = card.content;
  const options = list(content, "options");
  const answered = result !== null;
  const pickedOption = typeof result?.answer === "string" ? result.answer : picked;
  const ready = confidence !== null && !busy && !answered;

  return (
    <div className="grid gap-4">
      <div className="rounded-card border border-line bg-surface p-5">
        <span className="text-sm text-muted">
          {card.topic_name} · {card.concept_title} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <p id="question-prompt" data-testid="card-front" className="mt-3 font-display text-2xl font-semibold">
          {text(content, "prompt")}
        </p>
      </div>

      <div role="group" aria-labelledby="question-prompt" className="grid gap-2">
        {options.map((option) => {
          const isAnswer = answered && result.correct === true && option === pickedOption;
          const isWrongPick = answered && result.correct === false && option === pickedOption;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={pickedOption === option}
              disabled={!ready}
              onClick={() => {
                setPicked(option);
                if (!busy && confidence !== null) onAnswer(option);
              }}
              className={`min-h-14 rounded-2xl border-2 px-4 py-3 text-left disabled:opacity-100 ${
                isAnswer
                  ? "border-ok bg-surface"
                  : isWrongPick
                    ? "border-danger bg-surface"
                    : "border-line bg-surface"
              }`}
            >
              {option}
              {isWrongPick ? <span className="ml-2 text-danger">(bạn chọn)</span> : null}
            </button>
          );
        })}
      </div>

      {answered ? (
        <div className="grid gap-3">
          <p role="status" className={result.correct ? "font-semibold text-ok" : "font-semibold text-danger"}>
            {result.correct ? "Đúng" : "Chưa đúng"}
          </p>
          {result.explanation ? <p className="text-muted">{result.explanation}</p> : null}
          <Button disabled={busy} onClick={onContinue}>
            Tiếp tục
          </Button>
        </div>
      ) : null}
    </div>
  );
}
