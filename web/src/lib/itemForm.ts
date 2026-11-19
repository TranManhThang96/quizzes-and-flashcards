export interface FormErrors {
  [field: string]: string;
}

function text(content: Record<string, unknown>, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function optionsOf(content: Record<string, unknown>): string[] {
  const value = content["options"];
  return Array.isArray(value) ? value.map((entry) => String(entry)) : [];
}

/** Remove one option, keeping `answer` valid: choose the first survivor, or clear it. */
export function removeOption(
  options: readonly string[],
  answer: string,
  index: number,
): { options: string[]; answer: string } {
  const next = options.filter((_, position) => position !== index);
  if (next.length < 2) return { options: next, answer: "" };
  return { options: next, answer: answer === options[index] ? next[0]! : answer };
}

/** Client-side mirror of the server's content rules; never the only check. */
export function validateContent(kind: string, content: Record<string, unknown>): FormErrors {
  const errors: FormErrors = {};
  if (kind === "question") {
    if (!text(content, "prompt").trim()) errors.prompt = "Câu hỏi không được để trống.";
    const options = optionsOf(content);
    const answer = text(content, "answer");
    if (options.length < 2) errors.options = "Cần ít nhất 2 lựa chọn.";
    else if (options.some((option) => !option.trim())) errors.options = "Lựa chọn không được để trống.";
    else if (new Set(options).size !== options.length) errors.options = "Các lựa chọn phải khác nhau.";
    if (!answer.trim()) errors.answer = "Chọn một đáp án.";
    else if (!options.includes(answer)) errors.answer = "Đáp án phải thuộc danh sách lựa chọn.";
    if (content["type"] === "true_false" && options.length !== 2) {
      errors.options = "Câu đúng/sai cần đúng 2 lựa chọn.";
    }
  } else if (kind === "vocab") {
    if (!text(content, "word").trim()) errors.word = "Từ không được để trống.";
    if (!text(content, "part_of_speech").trim()) errors.part_of_speech = "Từ loại không được để trống.";
    if (!text(content, "meaning").trim()) errors.meaning = "Nghĩa không được để trống.";
  } else {
    if (!text(content, "front").trim()) errors.front = "Mặt trước không được để trống.";
    if (!text(content, "back").trim()) errors.back = "Mặt sau không được để trống.";
  }
  return errors;
}
