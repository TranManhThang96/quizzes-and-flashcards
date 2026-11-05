import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { userApi } from "../api/endpoints";
import { messageFor } from "../api/errors";
import type { Attempt, AttemptItem } from "../api/types";
import { answeredCount, firstUnanswered, formatResult } from "../lib/exam";
import { Button, Card, ErrorNote, LinkButton } from "./ui";

interface Props {
  title: string;
  initial: Attempt;
  onLeave: () => void;
}

type SaveState = "saved" | "saving" | "failed";

/**
 * Runs one attempt. Each choice is PUT immediately; a failed save keeps the
 * choice on screen and is retried by tapping "Lưu lại". Nothing is graded
 * client-side: the server returns `correct`, `answer`, `explanation` on submit.
 */
export function ExamRunner({ title, initial, onLeave }: Props) {
  const [attempt, setAttempt] = useState<Attempt>(initial);
  const [local, setLocal] = useState<Record<number, string>>({});
  const [saveState, setSaveState] = useState<Record<number, SaveState>>({});
  const [index, setIndex] = useState(() => firstUnanswered(initial.items, {}));

  const submitted = attempt.submitted_at !== null;

  const save = useMutation({
    mutationFn: (vars: { itemId: number; answer: string }) =>
      userApi.saveAnswer(attempt.id, vars.itemId, vars.answer),
    onMutate: ({ itemId }) => setSaveState((s) => ({ ...s, [itemId]: "saving" })),
    onSuccess: (_data, { itemId }) => setSaveState((s) => ({ ...s, [itemId]: "saved" })),
    onError: (_error, { itemId }) => setSaveState((s) => ({ ...s, [itemId]: "failed" })),
  });

  const submit = useMutation({
    mutationFn: () => userApi.submitAttempt(attempt.id),
    onSuccess: (graded) => setAttempt(graded),
  });

  if (submitted) {
    return <ExamResult title={title} attempt={attempt} onLeave={onLeave} />;
  }

  const items = attempt.items;
  const item = items[index];
  if (!item) return <ErrorNote error={new Error("empty exam")} />;
  const chosen = local[item.item_id] ?? item.saved_answer ?? null;
  const state = saveState[item.item_id];
  const answered = answeredCount(items, local);
  const anyFailed = Object.values(saveState).includes("failed");
  const last = index === items.length - 1;

  const choose = (option: string) => {
    setLocal((l) => ({ ...l, [item.item_id]: option }));
    save.mutate({ itemId: item.item_id, answer: option });
  };

  return (
    <div className="grid gap-4">
      <div>
        <h1 className="font-display text-xl font-semibold">{title}</h1>
        <p className="text-sm text-muted" aria-live="polite">
          Câu {index + 1}/{items.length} · đã trả lời {answered}/{items.length}
        </p>
      </div>

      <Card>
        <p id="exam-prompt" className="font-display text-2xl font-semibold">
          {item.prompt}
        </p>
      </Card>

      <div role="group" aria-labelledby="exam-prompt" className="grid gap-2">
        {item.options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={chosen === option}
            disabled={save.isPending}
            onClick={() => choose(option)}
            className={`min-h-14 rounded-2xl border-2 px-4 py-3 text-left disabled:opacity-100 ${
              chosen === option ? "border-accent bg-accent-soft" : "border-line bg-surface"
            }`}
          >
            {option}
          </button>
        ))}
      </div>

      <p role="status" className="min-h-6 text-sm">
        {state === "saving" ? <span className="text-muted">Đang lưu…</span> : null}
        {state === "saved" ? <span className="text-ok">Đã lưu</span> : null}
        {state === "failed" ? (
          <span className="text-danger">
            Chưa lưu được.{" "}
            <button
              type="button"
              className="underline"
              onClick={() => chosen && save.mutate({ itemId: item.item_id, answer: chosen })}
            >
              Lưu lại
            </button>
          </span>
        ) : null}
      </p>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>
          Câu trước
        </Button>
        <Button variant="secondary" disabled={last} onClick={() => setIndex(index + 1)}>
          Câu sau
        </Button>
      </div>

      <nav aria-label="Chọn câu" className="flex flex-wrap gap-2">
        {items.map((entry, i) => {
          const done = (local[entry.item_id] ?? entry.saved_answer) != null;
          return (
            <button
              key={entry.item_id}
              type="button"
              aria-current={i === index ? "step" : undefined}
              aria-label={`Câu ${i + 1}${done ? ", đã trả lời" : ", chưa trả lời"}`}
              onClick={() => setIndex(i)}
              className={`size-11 rounded-xl border-2 text-sm ${
                i === index ? "border-accent" : "border-line"
              } ${done ? "bg-accent-soft" : "bg-surface"}`}
            >
              {i + 1}
            </button>
          );
        })}
      </nav>

      {last || answered === items.length ? (
        <div className="grid gap-2">
          {answered < items.length ? (
            <p className="text-warn">
              Còn {items.length - answered} câu chưa trả lời. Câu bỏ trống tính là sai.
            </p>
          ) : null}
          {anyFailed ? (
            <p className="text-danger">Có câu chưa lưu được. Lưu lại trước khi nộp.</p>
          ) : null}
          <Button
            disabled={submit.isPending || anyFailed || save.isPending}
            onClick={() => submit.mutate()}
          >
            {submit.isPending ? "Đang nộp…" : "Nộp bài"}
          </Button>
          {submit.error ? (
            <p role="alert" className="text-danger">
              {messageFor(submit.error)}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ExamResult({
  title,
  attempt,
  onLeave,
}: {
  title: string;
  attempt: Attempt;
  onLeave: () => void;
}) {
  return (
    <div className="grid gap-4">
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <Card className="grid gap-1">
        <p className="text-sm text-muted">Kết quả</p>
        <p className="text-2xl font-semibold" data-testid="exam-result">
          {formatResult(attempt.items, attempt.score)}
        </p>
        <p className="text-muted">Câu sai sẽ vào mục Ôn câu sai sau 10 phút.</p>
      </Card>
      <ol className="grid gap-3">
        {attempt.items.map((item) => (
          <li key={item.item_id}>
            <ResultItem item={item} />
          </li>
        ))}
      </ol>
      <LinkButton to="/exams" onClick={onLeave}>
        Về danh sách đề
      </LinkButton>
    </div>
  );
}

function ResultItem({ item }: { item: AttemptItem }) {
  const right = item.correct === true;
  return (
    <Card className="grid gap-1">
      <p className="font-semibold">
        {item.position}. {item.prompt}
      </p>
      <p className={right ? "text-ok" : "text-danger"}>
        {right ? "Đúng" : "Sai"} · bạn chọn: {item.saved_answer ?? "(bỏ trống)"}
      </p>
      {!right && item.answer ? <p>Đáp án: {item.answer}</p> : null}
      {item.explanation ? <p className="text-muted">{item.explanation}</p> : null}
    </Card>
  );
}
