import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, parseTokens } from "./contrast";

const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");
const light = parseTokens(css.slice(css.indexOf(":root"), css.indexOf("@media")));
const dark = parseTokens(css.slice(css.indexOf("@media (prefers-color-scheme: dark)"), css.indexOf("/* Admin console scope")));
const adminStart = css.indexOf("/* Admin console scope");
const adminLight = parseTokens(css.slice(adminStart, css.indexOf("@media (prefers-color-scheme: dark)", adminStart)));
const adminDark = parseTokens(css.slice(css.indexOf(':root[data-theme="dark"] .admin'), css.indexOf("@theme")));

const ADMIN_PAIRS: [string, string][] = [
  ["fg", "bg"],
  ["fg", "surface"],
  ["fg", "surface-2"],
  ["muted", "surface"],
  ["muted", "surface-2"],
  ["accent", "surface"],
];

// Text pairs the UI uses, plus a few neighbours as a safety margin. This checks the
// WCAG 2.x contrast formula on these pairs only; it is not a conformance claim.
const TEXT_PAIRS: [string, string][] = [
  ["fg", "bg"],
  ["fg", "surface"],
  ["fg", "accent-soft"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["fg", "surface-2"],
  ["muted", "surface-2"],
  ["fg", "ok-soft"],
  ["fg", "warn-soft"],
  ["fg", "danger-soft"],
  ["ok", "ok-soft"],
  ["warn", "warn-soft"],
  ["danger", "danger-soft"],
  ["accent", "bg"],
  ["accent", "surface"],
  ["accent", "accent-soft"],
  ["danger", "bg"],
  ["danger", "surface"],
  ["danger", "accent-soft"],
  ["ok", "bg"],
  ["ok", "surface"],
  ["warn", "bg"],
  ["warn", "surface"],
  ["on-accent", "accent"],
  ["on-accent", "ok"],
  ["on-accent", "warn"],
  ["on-danger", "danger"],
];

describe("theme tokens", () => {
  it("defines the same tokens for light and dark", () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  for (const [name, theme, pairs] of [
    ["light", light, TEXT_PAIRS],
    ["dark", dark, TEXT_PAIRS],
    ["admin light", { ...light, ...adminLight }, ADMIN_PAIRS],
    ["admin dark", { ...dark, ...adminDark }, ADMIN_PAIRS],
  ] as const) {
    it(`keeps text pairs at 4.5:1 or better in ${name}`, () => {
      const failing = pairs.filter(([fg, bg]) => contrastRatio(theme[fg]!, theme[bg]!) < 4.5);
      expect(failing).toEqual([]);
    });
  }
});
