import { useEffect, useState } from "react";
import type { StudyCardProps } from "../StudyCard";
import { GradeButtons } from "../GradeButtons";
import { SpeakButton } from "../SpeakButton";
import { Button } from "../ui";
import { list, text } from "./content";

/** Flashcard / vocab: pick confidence, reveal through the API, then grade 4 levels. */
export function FlipCard({ card, busy, confidence, revealed, onReveal, onGrade }: StudyCardProps) {
  const [shown, setShown] = useState(false);
  const content = card.content;
  const isVocab = card.format === "vocab";
  const front = isVocab ? text(content, "word") : text(content, "front");
  const examples = revealed ? list(revealed, "examples") : [];

  useEffect(() => {
    if (revealed) setShown(true);
  }, [revealed]);

  const ready = confidence !== null && !busy;

  return (
    <div className="grid gap-4">
      <button
        type="button"
        data-testid="card-front"
        disabled={!ready}
        onClick={() => {
          if (!revealed) onReveal();
          else setShown((value) => !value);
        }}
        aria-expanded={shown}
        aria-controls="card-back"
        className="min-h-64 rounded-card border border-line bg-surface p-6 text-left disabled:opacity-100"
      >
        <span className="text-sm text-muted">
          {card.topic_name} · {card.concept_title} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <span className="mt-4 block font-display text-3xl font-semibold">{front}</span>
        {isVocab ? (
          <span className="mt-2 block text-muted">{text(content, "part_of_speech")}</span>
        ) : null}
        <span className="mt-6 block text-sm text-muted">
          {confidence === null
            ? "Chọn độ tự tin trước khi lật thẻ"
            : shown
              ? "Chạm để ẩn đáp án"
              : "Chạm để lật thẻ"}
        </span>
      </button>

      {isVocab ? <SpeakButton text={front} /> : null}

      <div id="card-back" role="region" aria-label="Mặt sau của thẻ" hidden={!shown}>
        {shown && revealed ? (
          <div className="flip-in rounded-card border border-line bg-accent-soft p-5">
            <p className="text-xl">{isVocab ? text(revealed, "meaning") : text(revealed, "back")}</p>
            {isVocab && text(revealed, "ipa") ? (
              <p className="mt-1 text-sm text-muted">{text(revealed, "ipa")}</p>
            ) : null}
            {examples.length > 0 ? (
              <ul className="mt-3 list-disc pl-5 text-muted">
                {examples.map((example) => (
                  <li key={example}>{example}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>

      {shown && revealed ? (
        <GradeButtons onGrade={onGrade} disabled={busy} />
      ) : (
        <Button disabled={!ready} onClick={onReveal}>
          Hiện đáp án
        </Button>
      )}
    </div>
  );
}
