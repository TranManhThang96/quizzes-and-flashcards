export type Format = "flashcard" | "vocab" | "mcq" | "true_false" | "short_answer" | "scenario";
export const FORMATS: readonly Format[] = [
  "flashcard", "vocab", "mcq", "true_false", "short_answer", "scenario",
];

export interface FormErrors {
  [field: string]: string;
}

const MASTERY: Record<Format, number> = {
  flashcard: 1, vocab: 1, mcq: 2, true_false: 2, short_answer: 3, scenario: 4,
};

function text(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function listOf(content: Record<string, unknown>, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.map((entry) => String(entry)) : [];
}

export function defaultMastery(format: Format): number {
  return MASTERY[format];
}

export function legacyFormat(kind: string, content: Record<string, unknown>): Format {
  if (kind === "flashcard" || kind === "vocab") return kind;
  return content["type"] === "true_false" ? "true_false" : "mcq";
}

export function emptyContent(format: Format): Record<string, unknown> {
  switch (format) {
    case "flashcard": return { front: "", back: "" };
    case "vocab": return { word: "", part_of_speech: "", meaning: "", ipa: "", examples: [] };
    case "mcq": case "true_false":
      return { prompt: "", options: ["", ""], answer: "", explanation: "" };
    case "short_answer":
      return { prompt: "", reference_answer: "", key_points: [""], explanation: "" };
    case "scenario":
      return { situation: "", prompt: "", reference_answer: "", key_points: [""], tradeoffs: [], explanation: "" };
  }
}

export function removeOption(
  options: readonly string[],
  answer: string,
  index: number,
): { options: string[]; answer: string } {
  const next = options.filter((_, position) => position !== index);
  if (next.length < 2) return { options: next, answer: "" };
  return { options: next, answer: answer === options[index] ? next[0]! : answer };
}

function checkPoints(points: string[], field: string, errors: FormErrors, min: number, max: number): void {
  if (points.length < min || points.length > max) {
    errors[field] = min === 0 ? `Tối đa ${max} ý.` : `Cần từ ${min} đến ${max} ý.`;
  } else if (points.some((point) => !point.trim())) {
    errors[field] = "Ý không được để trống.";
  } else if (points.some((point) => point.length > 500)) {
    errors[field] = "Mỗi ý tối đa 500 ký tự.";
  }
}

/** Client-side mirror of the server's content rules; never the only check. */
export function validateContent(format: Format, content: Record<string, unknown>): FormErrors {
  const errors: FormErrors = {};
  if (format === "flashcard") {
    if (!text(content, "front").trim()) errors.front = "Mặt trước không được để trống.";
    if (!text(content, "back").trim()) errors.back = "Mặt sau không được để trống.";
    return errors;
  }
  if (format === "vocab") {
    if (!text(content, "word").trim()) errors.word = "Từ không được để trống.";
    if (!text(content, "part_of_speech").trim()) errors.part_of_speech = "Từ loại không được để trống.";
    if (!text(content, "meaning").trim()) errors.meaning = "Nghĩa không được để trống.";
    return errors;
  }
  if (format === "mcq" || format === "true_false") {
    if (!text(content, "prompt").trim()) errors.prompt = "Câu hỏi không được để trống.";
    const options = listOf(content, "options");
    const answer = text(content, "answer");
    if (format === "true_false" && options.length !== 2) {
      errors.options = "Câu đúng/sai cần đúng 2 lựa chọn.";
    } else if (options.length < 2) {
      errors.options = "Cần ít nhất 2 lựa chọn.";
    } else if (options.length > 8) {
      errors.options = "Tối đa 8 lựa chọn.";
    } else if (options.some((option) => !option.trim())) {
      errors.options = "Lựa chọn không được để trống.";
    } else if (new Set(options).size !== options.length) {
      errors.options = "Các lựa chọn phải khác nhau.";
    }
    if (!answer.trim()) errors.answer = "Chọn một đáp án.";
    else if (!options.includes(answer)) errors.answer = "Đáp án phải thuộc danh sách lựa chọn.";
    return errors;
  }
  if (!text(content, "prompt").trim()) errors.prompt = "Câu hỏi không được để trống.";
  if (!text(content, "reference_answer").trim()) errors.reference_answer = "Đáp án tham chiếu không được để trống.";
  if (format === "scenario" && !text(content, "situation").trim()) {
    errors.situation = "Tình huống không được để trống.";
  }
  checkPoints(listOf(content, "key_points"), "key_points", errors, 1, 10);
  if (format === "scenario") checkPoints(listOf(content, "tradeoffs"), "tradeoffs", errors, 0, 10);
  return errors;
}
