export function Skeleton({ width = "100%", className = "" }: { width?: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`block h-4 animate-pulse rounded bg-surface-2 ${className}`}
      style={{ width }}
    />
  );
}
