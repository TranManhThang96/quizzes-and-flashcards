import { useEffect, useRef, useState } from "react";
import type { Grade, QueueCard } from "../api/types";
import { gradeForQuestion } from "../lib/grades";
import { GradeButtons } from "./GradeButtons";
import { SpeakButton } from "./SpeakButton";
import { Button } from "./ui";

interface Props {
  card: QueueCard;
  /** Parent sets `busy` while the answer is posted; the card ignores input then. */
  busy: boolean;
  onGrade: (grade: Grade) => void;
}

function text(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function list(content: Record<string, unknown>, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

/** Flip card (flashcard, vocab). Tap or Enter/Space reveals; then four grades. */
function FlipCard({ card, busy, onGrade }: Props) {
  const [revealed, setRevealed] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const dragStart = useRef<number | null>(null);
  const [dragX, setDragX] = useState(0);
  const content = card.content;
  const isVocab = card.kind === "vocab";

  const front = isVocab ? text(content, "word") : text(content, "front");
  const examples = list(content, "examples");

  useEffect(() => {
    toggle.current?.focus();
  }, []);

  const endDrag = () => {
    if (dragStart.current === null) return;
    const moved = dragX;
    dragStart.current = null;
    setDragX(0);
    if (Math.abs(moved) >= 80 && !busy) onGrade(moved > 0 ? "good" : "again");
  };

  return (
    <div
      className="relative grid gap-4"
      style={{
        transform: dragX === 0 ? undefined : `translateX(${dragX * 0.4}px)`,
        touchAction: "pan-y",
      }}
      onPointerDown={(event) => {
        if (!revealed || busy) return;
        // Grade buttons live inside this wrapper; their clicks must not start a drag.
        if ((event.target as HTMLElement).closest("button") !== toggle.current) return;
        dragStart.current = event.clientX;
      }}
      onPointerMove={(event) => {
        if (dragStart.current === null) return;
        setDragX(event.clientX - dragStart.current);
      }}
      onPointerUp={endDrag}
      onPointerCancel={() => {
        dragStart.current = null;
        setDragX(0);
      }}
    >
      {revealed ? (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-danger-soft px-3 py-1 text-sm font-medium text-danger"
            style={{ opacity: dragX < -20 ? 1 : 0 }}
          >
            Lại
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-accent-soft px-3 py-1 text-sm font-medium text-accent"
            style={{ opacity: dragX > 20 ? 1 : 0 }}
          >
            Được
          </span>
        </>
      ) : null}
      <button
        ref={toggle}
        type="button"
        onClick={() => setRevealed((value) => !value)}
        aria-expanded={revealed}
        aria-controls="card-back"
        className="min-h-64 rounded-card border border-line bg-surface p-6 text-left"
      >
        <span className="text-sm text-muted">
          {card.topic_name} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <span className="mt-4 block font-display text-3xl font-semibold">{front}</span>
        {isVocab ? (
          <span className="mt-2 block text-muted">
            {text(content, "part_of_speech")} {text(content, "ipa")}
          </span>
        ) : null}
        <span className="mt-6 block text-sm text-muted">
          {revealed ? "Chạm để ẩn đáp án" : "Chạm để lật thẻ"}
        </span>
      </button>

      {isVocab ? <SpeakButton text={front} /> : null}

      <div id="card-back" role="region" aria-label="Mặt sau của thẻ" hidden={!revealed}>
        {revealed ? (
          <div className="flip-in rounded-card border border-line bg-accent-soft p-5">
            <p className="text-xl">{isVocab ? text(content, "meaning") : text(content, "back")}</p>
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

      {revealed ? (
        <GradeButtons onGrade={onGrade} disabled={busy} />
      ) : (
        <Button onClick={() => setRevealed(true)}>Hiện đáp án</Button>
      )}
      <p className="text-center text-xs text-muted">
        1–4 chấm · Space lật · vuốt trái/phải
      </p>
    </div>
  );
}

/** Question card: choose an option, see the answer, then grade good or again. */
function QuestionCard({ card, busy, onGrade }: Props) {
  const [picked, setPicked] = useState<string | null>(null);
  const content = card.content;
  const options = list(content, "options");
  const answer = text(content, "answer");
  const explanation = text(content, "explanation");
  const revealed = picked !== null;
  const correct = picked === answer;
  const firstOption = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstOption.current?.focus();
  }, []);

  return (
    <div className="grid gap-4">
      <div className="rounded-card border border-line bg-surface p-5">
        <span className="text-sm text-muted">
          {card.topic_name} · {card.level}
          {card.is_new ? " · mới" : ""}
        </span>
        <p id="question-prompt" className="mt-3 font-display text-2xl font-semibold">
          {text(content, "prompt")}
        </p>
      </div>

      <div role="group" aria-labelledby="question-prompt" className="grid gap-2">
        {options.map((option, index) => {
          const isAnswer = revealed && option === answer;
          const isWrongPick = revealed && option === picked && !correct;
          return (
            <button
              key={option}
              ref={index === 0 ? firstOption : undefined}
              type="button"
              aria-pressed={picked === option}
              disabled={revealed}
              onClick={() => setPicked(option)}
              className={`min-h-14 rounded-2xl border-2 px-4 py-3 text-left disabled:opacity-100 ${
                isAnswer
                  ? "border-ok bg-surface"
                  : isWrongPick
                    ? "border-danger bg-surface"
                    : "border-line bg-surface"
              }`}
            >
              {option}
              {isAnswer ? <span className="ml-2 text-ok">(đáp án đúng)</span> : null}
              {isWrongPick ? <span className="ml-2 text-danger">(bạn chọn)</span> : null}
            </button>
          );
        })}
      </div>

      {revealed ? (
        <div className="grid gap-3">
          <p role="status" className={correct ? "font-semibold text-ok" : "font-semibold text-danger"}>
            {correct ? "Đúng" : "Chưa đúng"}
          </p>
          {explanation ? <p className="text-muted">{explanation}</p> : null}
          <Button disabled={busy} onClick={() => onGrade(gradeForQuestion(correct))}>
            Tiếp tục
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function StudyCard(props: Props) {
  // key resets local state (revealed / picked) for every new card.
  return props.card.kind === "question" ? (
    <QuestionCard key={props.card.item_id} {...props} />
  ) : (
    <FlipCard key={props.card.item_id} {...props} />
  );
}
