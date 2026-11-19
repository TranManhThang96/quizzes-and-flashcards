export type SortDirection = "asc" | "desc";

/** Copy and sort; the caller keeps its original order (selection indices, etc.). */
export function sortRows<T>(
  rows: readonly T[],
  getValue: (row: T) => string | number,
  direction: SortDirection,
): T[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = getValue(a);
    const right = getValue(b);
    if (left === right) return 0;
    return left < right ? -factor : factor;
  });
}

export function toggleSelected(
  selected: ReadonlySet<number>,
  id: number,
  checked: boolean,
): Set<number> {
  const next = new Set(selected);
  if (checked) next.add(id);
  else next.delete(id);
  return next;
}

export function selectAllVisible<T extends { id: number }>(
  rows: readonly T[],
  selected: ReadonlySet<number>,
  checked: boolean,
): Set<number> {
  const next = new Set(selected);
  for (const row of rows) {
    if (checked) next.add(row.id);
    else next.delete(row.id);
  }
  return next;
}

/** Zero-based page slice. Out-of-range pages return an empty array. */
export function pageSlice<T>(rows: readonly T[], page: number, size: number): T[] {
  const start = Math.max(0, page) * size;
  return rows.slice(start, start + size);
}
