import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { qk, userApi } from "../api/endpoints";
import type { Grade, QueueCard, ReviewSource } from "../api/types";
import { StudyCard } from "./StudyCard";
import { Card, ErrorNote, LinkButton } from "./ui";

interface Props {
  cards: readonly QueueCard[];
  source: ReviewSource;
  doneText: string;
}

/** Walks a fixed list of cards. One POST /api/review/answer per card. */
export function StudySession({ cards, source, doneText }: Props) {
  const client = useQueryClient();
  const [index, setIndex] = useState(0);
  const [graded, setGraded] = useState(0);

  const answer = useMutation({
    mutationFn: (vars: { itemId: number; grade: Grade }) =>
      userApi.answer({ item_id: vars.itemId, grade: vars.grade, source }),
    onSuccess: () => {
      setGraded((count) => count + 1);
      setIndex((current) => current + 1);
    },
  });

  const card = cards[index];
  if (!card) {
    return (
      <Card className="grid gap-4 text-center">
        <p className="font-display text-2xl font-semibold">{doneText}</p>
        <p className="text-muted">Đã chấm {graded} thẻ trong lượt này.</p>
        <LinkButton
          to="/"
          onClick={() => {
            void client.invalidateQueries({ queryKey: qk.stats });
            void client.invalidateQueries({ queryKey: ["queue"] });
            void client.invalidateQueries({ queryKey: qk.wrong });
          }}
        >
          Về trang hôm nay
        </LinkButton>
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted" aria-live="polite">
        Thẻ {index + 1}/{cards.length}
      </p>
      <StudyCard
        card={card}
        busy={answer.isPending}
        onGrade={(grade) => answer.mutate({ itemId: card.item_id, grade })}
      />
      <ErrorNote error={answer.error} />
    </div>
  );
}
