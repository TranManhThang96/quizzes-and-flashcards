import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { userApi } from "../api/endpoints";
import type { Confidence, Grade, QueueCard, ReviewSource } from "../api/types";
import { SessionSummary } from "./app/SessionSummary";
import { StudyCard } from "./StudyCard";
import { Button, ErrorNote } from "./ui";

interface Props {
  cards: readonly QueueCard[];
  source: ReviewSource;
  doneText: string;
}

/** Walks a fixed list of cards. One POST /api/review/answer (with confidence) per card. */
export function StudySession({ cards, source, doneText }: Props) {
  const [index, setIndex] = useState(0);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [finished, setFinished] = useState(false);
  const startedAt = useRef(Date.now());

  const answer = useMutation({
    mutationFn: (vars: { itemId: number; grade: Grade; confidence: Confidence }) =>
      userApi.answer({
        item_id: vars.itemId,
        grade: vars.grade,
        source,
        confidence: vars.confidence,
      }),
    onSuccess: (_data, vars) => {
      setGrades((list) => [...list, vars.grade]);
      setIndex((current) => current + 1);
    },
  });

  const card = cards[index];
  const done = finished || !card;

  const skip = () => {
    if (answer.isPending || done) return;
    setSkipped((count) => count + 1);
    if (index + 1 >= cards.length) setFinished(true);
    else setIndex((current) => current + 1);
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        skip();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  if (done) {
    return (
      <SessionSummary
        grades={grades}
        skipped={skipped}
        seconds={(Date.now() - startedAt.current) / 1000}
        doneText={doneText}
      />
    );
  }

  const percent = cards.length === 0 ? 0 : (index / cards.length) * 100;
  const busy = answer.isPending;

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3">
        <div
          role="progressbar"
          aria-valuenow={index}
          aria-valuemin={0}
          aria-valuemax={cards.length}
          aria-label="Tiến độ phiên ôn"
          className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2"
        >
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-200"
            style={{ width: `${percent}%` }}
          />
        </div>
        <span className="shrink-0 text-sm text-muted" aria-live="polite">
          {index + 1}/{cards.length}
        </span>
      </div>
      <StudyCard
        card={card}
        busy={busy}
        onGrade={(grade, confidence) => {
          if (!busy) answer.mutate({ itemId: card.item_id, grade, confidence });
        }}
      />
      <ErrorNote error={answer.error} />
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          onClick={skip}
          disabled={busy}
          aria-label="Bỏ qua thẻ này"
        >
          Bỏ qua
        </Button>
        <Button
          variant="ghost"
          onClick={() => setFinished(true)}
          disabled={busy}
        >
          Kết thúc
        </Button>
      </div>
      <p className="text-center text-xs text-muted">
        A/S/D/F độ tự tin · 1–4 chấm · Space lật · → bỏ qua
      </p>
    </div>
  );
}
