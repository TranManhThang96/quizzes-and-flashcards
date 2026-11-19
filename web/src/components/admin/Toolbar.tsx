import type { ReactNode } from "react";
import { Icon } from "../ui/icon";
import { Input } from "../ui/field";

export function Toolbar({
  search,
  onSearch,
  placeholder = "Tìm…",
  children,
}: {
  search?: string;
  onSearch?: (value: string) => void;
  placeholder?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="search">
      {onSearch ? (
        <div className="relative min-w-56 flex-1">
          <Icon
            name="search"
            size={14}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
          />
          <Input
            aria-label={placeholder}
            placeholder={placeholder}
            className="h-8 min-h-8 pl-8 text-[13px]"
            value={search ?? ""}
            onChange={(event) => onSearch(event.target.value)}
          />
        </div>
      ) : null}
      {children}
    </div>
  );
}
