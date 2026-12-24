import type { Format } from "../../lib/questionForm";
import { removeOption, type FormErrors } from "../../lib/questionForm";
import { Button } from "../ui/button";
import { Input, Textarea } from "../ui/field";

type Content = Record<string, unknown>;

function asText(content: Content, key: string): string {
  const value = content[key];
  return typeof value === "string" ? value : "";
}

function asList(content: Content, key: string): string[] {
  const value = content[key];
  return Array.isArray(value) ? value.map((entry) => String(entry)) : [];
}

function LinesEditor({
  label,
  values,
  max,
  error,
  onChange,
}: {
  label: string;
  values: string[];
  max: number;
  error?: string;
  onChange: (next: string[]) => void;
}) {
  return (
    <div className="grid gap-2">
      <span className="text-[13px] font-medium">{label}</span>
      {values.map((value, index) => (
        <div key={index} className="flex items-center gap-1">
          <Input
            aria-label={`${label} ${index + 1}`}
            className="h-8 min-h-8 text-[13px]"
            value={value}
            onChange={(event) => {
              const next = [...values];
              next[index] = event.target.value;
              onChange(next);
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Xoá ${label.toLowerCase()} ${index + 1}`}
            onClick={() => onChange(values.filter((_, position) => position !== index))}
          >
            ×
          </Button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" disabled={values.length >= max} onClick={() => onChange([...values, ""])}>
          + Thêm {label.toLowerCase()}
        </Button>
        {error ? <span role="alert" className="text-[12px] text-danger">{error}</span> : null}
      </div>
    </div>
  );
}

export function QuestionFields({
  format,
  content,
  errors,
  onChange,
}: {
  format: Format;
  content: Content;
  errors: FormErrors;
  onChange: (content: Content) => void;
}) {
  const set = (key: string, value: unknown) => onChange({ ...content, [key]: value });

  if (format === "flashcard") {
    return (
      <div className="grid gap-3">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Mặt trước</span>
          <Input value={asText(content, "front")} invalid={Boolean(errors.front)} hint={errors.front} onChange={(event) => set("front", event.target.value)} />
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Mặt sau</span>
          <Textarea value={asText(content, "back")} invalid={Boolean(errors.back)} hint={errors.back} onChange={(event) => set("back", event.target.value)} />
        </label>
      </div>
    );
  }

  if (format === "vocab") {
    return (
      <div className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Từ</span>
            <Input value={asText(content, "word")} invalid={Boolean(errors.word)} hint={errors.word} onChange={(event) => set("word", event.target.value)} />
          </label>
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Từ loại</span>
            <Input value={asText(content, "part_of_speech")} invalid={Boolean(errors.part_of_speech)} hint={errors.part_of_speech} onChange={(event) => set("part_of_speech", event.target.value)} />
          </label>
        </div>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Nghĩa</span>
          <Textarea value={asText(content, "meaning")} invalid={Boolean(errors.meaning)} hint={errors.meaning} onChange={(event) => set("meaning", event.target.value)} />
        </label>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">IPA</span>
          <Input value={asText(content, "ipa")} onChange={(event) => set("ipa", event.target.value)} />
        </label>
        <LinesEditor label="Ví dụ" values={asList(content, "examples")} max={10} onChange={(next) => set("examples", next)} />
      </div>
    );
  }

  if (format === "mcq" || format === "true_false") {
    const options = asList(content, "options");
    const answer = asText(content, "answer");
    const setOption = (index: number, value: string) => {
      const next = [...options];
      const previous = next[index];
      next[index] = value;
      onChange({ ...content, options: next, ...(answer === previous ? { answer: value } : {}) });
    };
    const moveOption = (index: number, delta: number) => {
      const target = index + delta;
      if (target < 0 || target >= options.length) return;
      const next = [...options];
      [next[index], next[target]] = [next[target]!, next[index]!];
      set("options", next);
    };
    return (
      <div className="grid gap-3">
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Câu hỏi</span>
          <Textarea value={asText(content, "prompt")} invalid={Boolean(errors.prompt)} hint={errors.prompt} onChange={(event) => set("prompt", event.target.value)} />
        </label>
        <div className="grid gap-1">
          <span className="text-[13px] font-medium">Lựa chọn (chọn radio làm đáp án)</span>
          {options.map((option, index) => (
            <div key={index} className="flex items-center gap-1">
              <input
                type="radio"
                name="question-answer"
                aria-label="Đáp án"
                checked={answer === option}
                onChange={() => set("answer", option)}
                className="h-4 w-4"
              />
              <Input aria-label={`Lựa chọn ${index + 1}`} className="h-8 min-h-8 text-[13px]" value={option} onChange={(event) => setOption(index, event.target.value)} />
              <Button size="sm" variant="secondary" aria-label="Lên" disabled={index === 0} onClick={() => moveOption(index, -1)}>↑</Button>
              <Button size="sm" variant="secondary" aria-label="Xuống" disabled={index === options.length - 1} onClick={() => moveOption(index, 1)}>↓</Button>
              <Button
                size="sm"
                variant="secondary"
                aria-label={`Xoá lựa chọn ${index + 1}`}
                disabled={format === "true_false"}
                onClick={() => {
                  const result = removeOption(options, answer, index);
                  onChange({ ...content, options: result.options, answer: result.answer });
                }}
              >
                ×
              </Button>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={format === "true_false" || options.length >= 8}
              onClick={() => set("options", [...options, ""])}
            >
              + Thêm lựa chọn
            </Button>
            {errors.options ? <span role="alert" className="text-[12px] text-danger">{errors.options}</span> : null}
            {errors.answer ? <span role="alert" className="text-[12px] text-danger">{errors.answer}</span> : null}
          </div>
        </div>
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Giải thích</span>
          <Textarea value={asText(content, "explanation")} onChange={(event) => set("explanation", event.target.value)} />
        </label>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {format === "scenario" ? (
        <label className="grid gap-1 text-[13px]">
          <span className="font-medium">Tình huống</span>
          <Textarea value={asText(content, "situation")} invalid={Boolean(errors.situation)} hint={errors.situation} onChange={(event) => set("situation", event.target.value)} />
        </label>
      ) : null}
      <label className="grid gap-1 text-[13px]">
        <span className="font-medium">Câu hỏi</span>
        <Textarea value={asText(content, "prompt")} invalid={Boolean(errors.prompt)} hint={errors.prompt} onChange={(event) => set("prompt", event.target.value)} />
      </label>
      <label className="grid gap-1 text-[13px]">
        <span className="font-medium">Đáp án tham chiếu</span>
        <Textarea value={asText(content, "reference_answer")} invalid={Boolean(errors.reference_answer)} hint={errors.reference_answer} onChange={(event) => set("reference_answer", event.target.value)} />
      </label>
      <LinesEditor label="Ý chính" values={asList(content, "key_points")} max={10} error={errors.key_points} onChange={(next) => set("key_points", next)} />
      {format === "scenario" ? (
        <LinesEditor label="Đánh đổi" values={asList(content, "tradeoffs")} max={10} error={errors.tradeoffs} onChange={(next) => set("tradeoffs", next)} />
      ) : null}
      <label className="grid gap-1 text-[13px]">
        <span className="font-medium">Giải thích</span>
        <Textarea value={asText(content, "explanation")} onChange={(event) => set("explanation", event.target.value)} />
      </label>
    </div>
  );
}
