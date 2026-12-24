export function text(content: object, key: string): string {
  const record = content as Record<string, unknown>;
  const value = record[key];
  return typeof value === "string" ? value : "";
}

export function list(content: object, key: string): string[] {
  const record = content as Record<string, unknown>;
  const value = record[key];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
