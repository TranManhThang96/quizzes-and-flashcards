import { useEffect, useRef, useState, type ReactNode } from "react";
import { sortRows, type SortDirection } from "../../lib/table";
import { Icon } from "../ui/icon";
import { EmptyState } from "./EmptyState";
import { Skeleton } from "./Skeleton";

export interface Column<T> {
  key: string;
  header: string;
  width?: string;
  align?: "left" | "right";
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
}

export interface SortState {
  key: string;
  direction: SortDirection;
}

function SelectAll({
  checked,
  mixed,
  onChange,
}: {
  checked: boolean;
  mixed: boolean;
  onChange: (checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed && !checked;
  }, [mixed, checked]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label="Chọn tất cả dòng đang hiển thị"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
      className="h-4 w-4"
    />
  );
}

export function DataTable<T extends { id: number }>({
  rows,
  columns,
  rowKey = (row) => row.id,
  selectable = false,
  selected,
  onSelectedChange,
  onRowClick,
  loading = false,
  empty,
  sort,
  onSort,
  footer,
}: {
  rows: readonly T[];
  columns: Column<T>[];
  rowKey?: (row: T) => number;
  selectable?: boolean;
  selected?: ReadonlySet<number>;
  onSelectedChange?: (next: Set<number>) => void;
  onRowClick?: (row: T) => void;
  loading?: boolean;
  empty?: ReactNode;
  sort?: SortState | null;
  onSort?: (next: SortState | null) => void;
  footer?: ReactNode;
}) {
  const [innerSort, setInnerSort] = useState<SortState | null>(null);
  const activeSort = sort !== undefined ? sort : innerSort;
  const setSort = (next: SortState | null) => {
    if (onSort) onSort(next);
    else setInnerSort(next);
  };

  const ordered =
    activeSort === null
      ? [...rows]
      : (() => {
          const column = columns.find((c) => c.key === activeSort.key);
          return column?.sortValue
            ? sortRows(rows, column.sortValue, activeSort.direction)
            : [...rows];
        })();

  const ids = ordered.map((row) => rowKey(row));
  const selectedSet = selected ?? new Set<number>();
  const allSelected = ids.length > 0 && ids.every((id) => selectedSet.has(id));
  const someSelected = ids.some((id) => selectedSet.has(id));

  const toggleAll = (checked: boolean) => {
    const next = new Set(selectedSet);
    for (const id of ids) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    onSelectedChange?.(next);
  };

  const toggleRow = (id: number, checked: boolean) => {
    const next = new Set(selectedSet);
    if (checked) next.add(id);
    else next.delete(id);
    onSelectedChange?.(next);
  };

  const headerSort = (column: Column<T>) => {
    if (!column.sortValue) return;
    if (activeSort?.key !== column.key) {
      setSort({ key: column.key, direction: "asc" });
    } else if (activeSort.direction === "asc") {
      setSort({ key: column.key, direction: "desc" });
    } else {
      setSort(null);
    }
  };

  return (
    <div className="max-h-[70vh] overflow-auto rounded-lg border border-line bg-surface">
      <table className="w-full border-collapse text-left text-[13px]">
        <thead className="sticky top-0 z-10 bg-surface-2 text-[12px] text-muted">
          <tr>
            {selectable ? (
              <th className="w-10 px-3 py-2">
                <SelectAll checked={allSelected} mixed={someSelected} onChange={toggleAll} />
              </th>
            ) : null}
            {columns.map((column) => {
              const active = activeSort?.key === column.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  style={column.width ? { width: column.width } : undefined}
                  className={`px-3 py-2 font-medium ${column.align === "right" ? "text-right" : ""}`}
                  aria-sort={active ? (activeSort.direction === "asc" ? "ascending" : "descending") : undefined}
                >
                  {column.sortValue ? (
                    <button
                      type="button"
                      onClick={() => headerSort(column)}
                      className="inline-flex items-center gap-1 hover:text-fg"
                    >
                      {column.header}
                      {active ? (
                        <Icon
                          name="chevron"
                          size={12}
                          className={activeSort.direction === "asc" ? "-rotate-90" : "rotate-90"}
                        />
                      ) : null}
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            Array.from({ length: 5 }, (_, index) => (
              <tr key={index} className="border-t border-line">
                {selectable ? (
                  <td className="px-3 py-3">
                    <Skeleton width="16px" />
                  </td>
                ) : null}
                {columns.map((column) => (
                  <td key={column.key} className="px-3 py-3">
                    <Skeleton width={index % 2 === 0 ? "70%" : "45%"} />
                  </td>
                ))}
              </tr>
            ))
          ) : ordered.length === 0 ? (
            <tr>
              <td colSpan={columns.length + (selectable ? 1 : 0)} className="p-4">
                {empty ?? <EmptyState title="Không có dữ liệu" />}
              </td>
            </tr>
          ) : (
            ordered.map((row, index) => {
              const id = rowKey(row);
              const isSelected = selectedSet.has(id);
              return (
                <tr
                  key={id}
                  onClick={() => onRowClick?.(row)}
                  className={`border-t border-line ${onRowClick ? "cursor-pointer" : ""} ${
                    isSelected ? "bg-accent-soft" : "hover:bg-surface-2"
                  }`}
                >
                  {selectable ? (
                    <td className="px-3 py-2" onClick={(event) => event.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Chọn dòng ${index + 1}`}
                        checked={isSelected}
                        onChange={(event) => toggleRow(id, event.target.checked)}
                        className="h-4 w-4"
                      />
                    </td>
                  ) : null}
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={`px-3 py-2 align-middle ${column.align === "right" ? "text-right" : ""}`}
                    >
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
        {footer ? <tfoot className="border-t border-line text-[12px] text-muted">{footer}</tfoot> : null}
      </table>
    </div>
  );
}
