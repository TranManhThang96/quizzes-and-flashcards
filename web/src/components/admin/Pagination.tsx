import { Button } from "../ui/button";
import { Select } from "../ui/field";

export function Pagination({
  page,
  pageSize,
  onPage,
  onPageSize,
  hasNext,
  count,
}: {
  page: number;
  pageSize: number;
  onPage: (page: number) => void;
  onPageSize?: (size: number) => void;
  hasNext: boolean;
  count?: number;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
      <span>
        Trang {page + 1}
        {count !== undefined ? ` · ${count} dòng` : ""}
      </span>
      <div className="flex items-center gap-2">
        {onPageSize ? (
          <Select
            aria-label="Số dòng mỗi trang"
            className="h-8 min-h-8 w-20! py-0 text-xs"
            value={pageSize}
            onChange={(event) => onPageSize(Number(event.target.value))}
          >
            {[25, 50, 100].map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
        ) : null}
        <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => onPage(page - 1)}>
          Trang trước
        </Button>
        <Button size="sm" variant="secondary" disabled={!hasNext} onClick={() => onPage(page + 1)}>
          Trang sau
        </Button>
      </div>
    </div>
  );
}
