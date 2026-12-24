interface QuestionLike {
  format: string;
  content: Record<string, unknown>;
}

function str(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function list(content: Record<string, unknown>, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

export function questionTitle(question: QuestionLike): string {
  if (question.format === "vocab") {
    return `${str(question.content, "word")} (${str(question.content, "part_of_speech")})`;
  }
  if (question.format === "flashcard") return str(question.content, "front");
  return str(question.content, "prompt");
}

export function questionSummary(question: QuestionLike): string {
  const content = question.content;
  if (question.format === "mcq" || question.format === "true_false") {
    return `${list(content, "options").length} lựa chọn · đáp án: ${str(content, "answer")}`;
  }
  if (question.format === "vocab") return str(content, "meaning");
  if (question.format === "short_answer") {
    return `${list(content, "key_points").length} ý · đáp án tham chiếu: ${str(content, "reference_answer")}`;
  }
  if (question.format === "scenario") {
    return `${list(content, "key_points").length} ý · ${list(content, "tradeoffs").length} đánh đổi`;
  }
  return str(content, "back");
}
