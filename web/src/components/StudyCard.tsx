import type { Confidence, Grade, QueueCard, Reveal, StudyAttempt } from "../api/types";
import { ChoiceCard } from "./study/ChoiceCard";
import { FlipCard } from "./study/FlipCard";
import { OpenAnswerCard } from "./study/OpenAnswerCard";

export interface StudyCardProps {
  card: QueueCard;
  busy: boolean;
  confidence: Confidence | null;
  revealed: Reveal | null;
  result: StudyAttempt | null;
  onReveal: () => void;
  onAnswer: (option: string) => void;
  onSubmitText: (text: string) => void;
  onGrade: (grade: Grade) => void;
  onConfirm: (grade: Grade, score?: number) => void;
  onContinue: () => void;
}

export function StudyCard(props: StudyCardProps) {
  const key = String(props.card.question_id);
  if (props.card.format === "flashcard" || props.card.format === "vocab") {
    return <FlipCard key={key} {...props} />;
  }
  if (props.card.format === "mcq" || props.card.format === "true_false") {
    return <ChoiceCard key={key} {...props} />;
  }
  return <OpenAnswerCard key={key} {...props} />;
}
