import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from "react";
import { Button } from "./button";
import { Icon } from "./icon";

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = "md",
  labelledBy,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg" | "full";
  labelledBy?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const generatedId = useId();
  const titleId = labelledBy ?? generatedId;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const width = size === "lg" ? "1120px" : size === "full" ? "calc(100vw - 2rem)" : "560px";

  return (
    <dialog
      ref={ref}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : "Hộp thoại"}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
      style={{ "--modal-w": width } as CSSProperties}
      className="m-auto w-[min(100vw-2rem,var(--modal-w))] rounded-lg border border-line bg-surface p-0 text-fg backdrop:bg-black/40"
    >
      <div className="flex max-h-[90dvh] flex-col">
        {title ? (
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-line px-4">
            <h2 id={titleId} className="text-sm font-semibold">
              {title}
            </h2>
            <Button variant="ghost" size="sm" onClick={onClose} aria-label="Đóng">
              <Icon name="close" size={16} />
            </Button>
          </header>
        ) : null}
        <div className="min-h-0 flex-1 overflow-auto p-4">{children}</div>
        {footer ? (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line p-3">
            {footer}
          </footer>
        ) : null}
      </div>
    </dialog>
  );
}
