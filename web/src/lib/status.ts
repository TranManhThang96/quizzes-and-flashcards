import type { BadgeTone } from "../components/ui/badge";

export interface BadgeSpec {
  tone: BadgeTone;
  label: string;
}

/** Item lifecycle → badge wording and tone. */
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

/** Kind values are English in the API; admins read Vietnamese labels. */
export function kindLabel(kind: string): string {
  switch (kind) {
    case "question":
      return "Trắc nghiệm";
    case "flashcard":
      return "Flashcard";
    case "vocab":
      return "Từ vựng";
    default:
      return kind;
  }
}
