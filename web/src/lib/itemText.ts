interface ItemLike {
  kind: string;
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

/** One-line human title of an item, by kind. Works for items and candidates. */
export function itemTitle(item: ItemLike): string {
  if (item.kind === "vocab") return `${str(item.content, "word")} (${str(item.content, "part_of_speech")})`;
  if (item.kind === "question") return str(item.content, "prompt");
  return str(item.content, "front");
}

/** Secondary line: the answer/meaning that matters at a glance. */
export function itemSummary(item: ItemLike): string {
  if (item.kind === "question") {
    const options = list(item.content, "options");
    return `${options.length} lựa chọn · đáp án: ${str(item.content, "answer")}`;
  }
  if (item.kind === "vocab") return str(item.content, "meaning");
  return str(item.content, "back");
}
