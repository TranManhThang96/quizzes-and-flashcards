import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { userApi } from "../api/endpoints";
import type {
  Confidence, Grade, QueueCard, Reveal, ReviewSource, StudyAttempt, StudyAttemptIn,
} from "../api/types";
import { SessionSummary } from "./app/SessionSummary";
import { ConfidencePicker } from "./ConfidencePicker";
import { StudyCard } from "./StudyCard";
import { Button, ErrorNote } from "./ui";

interface Props {
  cards: readonly QueueCard[];
  source: ReviewSource;
  doneText: string;
}

/** Walks the fixed queue; confidence is chosen per card before any answer is requested. */
export function StudySession({ cards, source, doneText }: Props) {
  const [index, setIndex] = useState(0);
  const [grades, setGrades] = useState<Grade[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [finished, setFinished] = useState(false);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [revealed, setRevealed] = useState<Reveal | null>(null);
  const [result, setResult] = useState<StudyAttempt | null>(null);
  const startedAt = useRef(Date.now());

  const card = cards[index];
  const done = finished || !card;
  const needsSelfGrade = result?.needs_self_grade === true;

  const advance = (grade?: Grade | null) => {
    if (grade) setGrades((list) => [...list, grade]);
    setConfidence(null);
    setRevealed(null);
    setResult(null);
    if (index + 1 >= cards.length) setFinished(true);
    else setIndex((current) => current + 1);
  };

  const reveal = useMutation({
    mutationFn: (questionId: number) => userApi.reveal(questionId),
    onSuccess: (data) => setRevealed(data),
  });

  const attempt = useMutation({
    mutationFn: (body: StudyAttemptIn) => userApi.recordAttempt(body),
    onSuccess: (data) => {
      if (card.format === "flashcard" || card.format === "vocab") {
        advance(data.grade);
      } else {
        setResult(data);
      }
    },
  });

  const confirm = useMutation({
    mutationFn: (vars: { attemptId: number; grade: Grade; score?: number }) =>
      userApi.confirmGrade(vars.attemptId, {
        grade: vars.grade,
        ...(vars.score === undefined ? {} : { score: vars.score }),
      }),
    onSuccess: (data, vars) => {
      setResult(data);
      advance(vars.grade);
    },
  });

  const skip = () => {
    if (busy || done || needsSelfGrade) return;
    setSkipped((count) => count + 1);
    advance();
  };

  const busy = reveal.isPending || attempt.isPending || confirm.isPending;

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        skip();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  useEffect(() => {
    if (!needsSelfGrade) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [needsSelfGrade]);

  if (done || !card) {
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
  const locked = busy || revealed !== null || result !== null;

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
          <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${percent}%` }} />
        </div>
        <span className="shrink-0 text-sm text-muted" aria-live="polite">
          {index + 1}/{cards.length}
        </span>
      </div>

      <ConfidencePicker value={confidence} onChange={setConfidence} disabled={locked || busy} />

      <StudyCard
        card={card}
        busy={busy}
        confidence={confidence}
        revealed={revealed}
        result={result}
        onReveal={() => {
          if (!busy && confidence !== null) reveal.mutate(card.question_id);
        }}
        onAnswer={(option) => {
          if (!busy && confidence !== null) {
            attempt.mutate({
              question_id: card.question_id, context: source, confidence, answer: option,
            });
          }
        }}
        onSubmitText={(answerText) => {
          if (!busy && confidence !== null) {
            attempt.mutate({
              question_id: card.question_id, context: source, confidence, text: answerText,
            });
          }
        }}
        onGrade={(grade) => {
          if (!busy && confidence !== null) {
            attempt.mutate({
              question_id: card.question_id, context: source, confidence, grade,
            });
          }
        }}
        onConfirm={(grade, score) => {
          if (!busy && result) confirm.mutate({ attemptId: result.id, grade, score });
        }}
        onContinue={() => {
          if (result?.grade) advance(result.grade);
        }}
      />

      <ErrorNote error={reveal.error ?? attempt.error ?? confirm.error} />
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={skip} disabled={busy || needsSelfGrade} aria-label="Bỏ qua thẻ này">
          Bỏ qua
        </Button>
        <Button variant="ghost" onClick={() => setFinished(true)} disabled={busy || needsSelfGrade}>
          Kết thúc
        </Button>
      </div>
      <p className="text-center text-xs text-muted">
        A/S/D/F độ tự tin · 1–4 chấm · Space lật · → bỏ qua
      </p>
    </div>
  );
}
