export type ThemeChoice = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

/** Turns the stored choice into the theme actually painted. */
export function resolveTheme(
  stored: ThemeChoice | string,
  systemDark: boolean,
): ResolvedTheme {
  if (stored === "light" || stored === "dark") return stored;
  return systemDark ? "dark" : "light";
}
