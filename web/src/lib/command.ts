import type { IconName } from "../components/ui/icon";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  group: string;
  icon?: IconName;
  run: () => void;
}

/** Diacritics-insensitive match: "duyet" finds "Duyệt", "TAI KHOAN" finds "tài khoản". */
export function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

export function filterCommands(commands: readonly Command[], query: string): Command[] {
  const needle = fold(query);
  if (!needle) return [...commands];
  return commands
    .map((command) => {
      const label = fold(command.label);
      const score = label.startsWith(needle) ? 2 : label.includes(needle) ? 1 : 0;
      return { command, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) =>
      b.score - a.score || a.command.label.localeCompare(b.command.label, "vi"),
    )
    .map((entry) => entry.command);
}
