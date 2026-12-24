import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { qk, userApi } from "../api/endpoints";
import { ApiError, messageFor } from "../api/errors";
import type { Attempt, AttemptItem } from "../api/types";
import {
  answeredCount,
  firstUnanswered,
  formatResult,
  onlyWrong,
  resultCounts,
} from "../lib/exam";
import { ScoreRing } from "./app/ScoreRing";
import { Button, Card, ErrorNote, LinkButton } from "./ui";
import { Confirm } from "./ui/Confirm";
import { Drawer } from "./ui/Drawer";
import { Icon } from "./ui/icon";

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
  const client = useQueryClient();
  const [attempt, setAttempt] = useState<Attempt>(initial);
  const [local, setLocal] = useState<Record<number, string>>({});
  const [saveState, setSaveState] = useState<Record<number, SaveState>>({});
  const [index, setIndex] = useState(() => firstUnanswered(initial.items, {}));
  const [gridOpen, setGridOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const submitted = attempt.submitted_at !== null;

  const save = useMutation({
    mutationFn: (vars: { questionId: number; answer: string }) =>
      userApi.saveAnswer(attempt.id, vars.questionId, vars.answer),
    onMutate: ({ questionId }) => setSaveState((s) => ({ ...s, [questionId]: "saving" })),
    onSuccess: (_data, { questionId }) => setSaveState((s) => ({ ...s, [questionId]: "saved" })),
    onError: (_error, { questionId }) => setSaveState((s) => ({ ...s, [questionId]: "failed" })),
  });

  const submit = useMutation({
    mutationFn: () => userApi.submitAttempt(attempt.id),
    onSuccess: (graded) => {
      setConfirmOpen(false);
      setGridOpen(false);
      setAttempt(graded);
      void client.invalidateQueries({ queryKey: ["attempt", attempt.id] });
      void client.invalidateQueries({ queryKey: qk.attempts });
      void client.invalidateQueries({ queryKey: qk.exams });
    },
    onError: async (error) => {
      // The server already graded this attempt (lost response, another tab):
      // load the stored result instead of leaving the user on a 409.
      if (error instanceof ApiError && error.kind === "conflict") {
        const graded = await userApi.attempt(attempt.id);
        setConfirmOpen(false);
        setGridOpen(false);
        setAttempt(graded);
        void client.invalidateQueries({ queryKey: ["attempt", attempt.id] });
        void client.invalidateQueries({ queryKey: qk.attempts });
      }
    },
  });

  if (submitted) {
    return <ExamResult title={title} attempt={attempt} onLeave={onLeave} />;
  }

  const items = attempt.items;
  const item = items[index];
  if (!item) return <ErrorNote error={new Error("empty exam")} />;
  const chosen = local[item.question_id] ?? item.saved_answer ?? null;
  const state = saveState[item.question_id];
  const answered = answeredCount(items, local);
  const remaining = items.length - answered;
  const anyFailed = Object.values(saveState).includes("failed");
  const last = index === items.length - 1;
  const percent = items.length === 0 ? 0 : (answered / items.length) * 100;

  const choose = (option: string) => {
    setLocal((l) => ({ ...l, [item.question_id]: option }));
    save.mutate({ questionId: item.question_id, answer: option });
  };

  return (
    <div className="grid gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate font-display text-xl font-semibold">{title}</h1>
          <p className="text-sm text-muted" aria-live="polite">
            Câu {index + 1}/{items.length} · đã trả lời {answered}/{items.length}
          </p>
        </div>
        <Button
          variant="secondary"
          className="min-h-11 shrink-0 px-3 text-sm"
          onClick={() => setGridOpen(true)}
        >
          <Icon name="layers" size={16} />
          Danh sách câu
        </Button>
      </div>

      <div
        role="progressbar"
        aria-valuenow={answered}
        aria-valuemin={0}
        aria-valuemax={items.length}
        aria-label="Số câu đã trả lời"
        className="h-2 overflow-hidden rounded-full bg-surface-2"
      >
        <div
          className="h-full rounded-full bg-accent transition-[width] duration-200"
          style={{ width: `${percent}%` }}
        />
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
              onClick={() => chosen && save.mutate({ questionId: item.question_id, answer: chosen })}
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

      {last || answered === items.length ? (
        <div className="grid gap-2">
          {anyFailed ? (
            <p className="text-danger">Có câu chưa lưu được. Lưu lại trước khi nộp.</p>
          ) : null}
          <Button
            disabled={submit.isPending || anyFailed || save.isPending}
            onClick={() => setConfirmOpen(true)}
          >
            Nộp bài
          </Button>
          {submit.error ? (
            <p role="alert" className="text-danger">
              {messageFor(submit.error)}
            </p>
          ) : null}
        </div>
      ) : null}

      <Drawer
        open={gridOpen}
        onClose={() => setGridOpen(false)}
        title="Danh sách câu"
        footer={
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => setGridOpen(false)}
          >
            Đóng
          </Button>
        }
      >
        <div className="grid grid-cols-5 gap-2">
          {items.map((entry, i) => {
            const done = (local[entry.question_id] ?? entry.saved_answer) != null;
            return (
              <button
                key={entry.question_id}
                type="button"
                aria-current={i === index ? "step" : undefined}
                aria-label={`Câu ${i + 1}${done ? ", đã trả lời" : ", chưa trả lời"}`}
                onClick={() => {
                  setIndex(i);
                  setGridOpen(false);
                }}
                className={`grid aspect-square place-content-center rounded-xl border-2 text-sm ${
                  i === index ? "border-accent" : "border-line"
                } ${done ? "bg-accent-soft" : "bg-surface"}`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </Drawer>

      <Confirm
        open={confirmOpen}
        title="Nộp bài?"
        body={
          remaining > 0
            ? `Còn ${remaining} câu chưa trả lời; câu bỏ trống tính là sai.`
            : "Bạn đã trả lời tất cả các câu."
        }
        confirmLabel="Nộp bài"
        busy={submit.isPending}
        onConfirm={() => submit.mutate()}
        onCancel={() => {
          if (!submit.isPending) setConfirmOpen(false);
        }}
      />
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
  const [wrongOnly, setWrongOnly] = useState(false);
  const counts = resultCounts(attempt.items);
  const shown = wrongOnly ? onlyWrong(attempt.items) : attempt.items;

  return (
    <div className="grid gap-4">
      <h1 className="font-display text-2xl font-semibold">{title}</h1>
      <Card className="grid justify-items-center gap-3 text-center">
        <p className="text-sm text-muted">Kết quả</p>
        <ScoreRing
          score={attempt.score}
          correct={counts.correct}
          total={attempt.items.length}
        />
        <div className="flex flex-wrap justify-center gap-2 text-sm">
          <span className="rounded-full bg-ok-soft px-3 py-1 font-medium text-ok">
            Đúng {counts.correct}
          </span>
          <span className="rounded-full bg-danger-soft px-3 py-1 font-medium text-danger">
            Sai {counts.wrong}
          </span>
          <span className="rounded-full bg-surface-2 px-3 py-1 font-medium text-muted">
            Bỏ trống {counts.blank}
          </span>
        </div>
        <p className="text-sm text-muted" data-testid="exam-result">
          {formatResult(attempt.items, attempt.score)}
        </p>
        <p className="text-sm text-muted">Câu sai sẽ vào mục Ôn câu sai từ ngày mai.</p>
      </Card>

      <div className="inline-flex w-fit rounded-full border border-line bg-surface p-0.5 text-sm">
        <button
          type="button"
          onClick={() => setWrongOnly(false)}
          aria-pressed={!wrongOnly}
          className={`min-h-9 rounded-full px-3 ${
            !wrongOnly ? "bg-accent-soft font-semibold text-accent" : "text-muted"
          }`}
        >
          Tất cả {attempt.items.length}
        </button>
        <button
          type="button"
          onClick={() => setWrongOnly(true)}
          aria-pressed={wrongOnly}
          className={`min-h-9 rounded-full px-3 ${
            wrongOnly ? "bg-accent-soft font-semibold text-accent" : "text-muted"
          }`}
        >
          Sai
        </button>
      </div>

      <ol className="grid gap-2">
        {shown.map((item) => (
          <li key={item.question_id}>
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
  const [open, setOpen] = useState(!right);
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-card border border-line bg-surface p-4"
    >
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
        <span className="font-medium">
          {item.position}. {item.prompt}
        </span>
        <span
          className={`shrink-0 text-sm font-medium ${
            right ? "text-ok" : "text-danger"
          }`}
        >
          {right ? "Đúng" : item.saved_answer === null ? "Bỏ trống" : "Sai"}
        </span>
      </summary>
      <div className="grid gap-1 pt-2 text-sm">
        <p>Bạn chọn: {item.saved_answer ?? "(bỏ trống)"}</p>
        {!right && item.answer ? <p>Đáp án: {item.answer}</p> : null}
        {item.explanation ? (
          <p className="text-muted">{item.explanation}</p>
        ) : null}
      </div>
    </details>
  );
}
