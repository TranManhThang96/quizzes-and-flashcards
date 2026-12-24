import type { BadgeTone } from "../components/ui/badge";

export interface BadgeSpec {
  tone: BadgeTone;
  label: string;
}

/** Question lifecycle → badge wording and tone. */
export function statusBadge(status: string): BadgeSpec {
  switch (status) {
    case "draft":
      return { tone: "warn", label: "Nháp" };
    case "published":
      return { tone: "ok", label: "Đã xuất bản" };
    case "archived":
      return { tone: "muted", label: "Lưu trữ" };
    default:
      return { tone: "muted", label: status };
  }
}

export function levelBadge(level: string): BadgeSpec {
  switch (level) {
    case "easy":
      return { tone: "ok", label: level };
    case "medium":
      return { tone: "accent", label: level };
    case "hard":
      return { tone: "warn", label: level };
    case "expert":
      return { tone: "danger", label: level };
    default:
      return { tone: "muted", label: level };
  }
}

/** Format values are English in the API; admins read Vietnamese labels. */
export function formatLabel(format: string): string {
  switch (format) {
    case "flashcard":
      return "Flashcard";
    case "vocab":
      return "Từ vựng";
    case "mcq":
      return "Trắc nghiệm";
    case "true_false":
      return "Đúng / Sai";
    case "short_answer":
      return "Tự luận";
    case "scenario":
      return "Tình huống";
    default:
      return format;
  }
}
