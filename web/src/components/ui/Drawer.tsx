import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./icon";

/** Bottom sheet built on <dialog>, so focus trapping and Escape are native. */
export function Drawer({
  open,
  onClose,
  title,
  children,
  footer,
  side = "bottom",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  side?: "bottom" | "right";
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onClose={onClose}
      className={
        side === "right"
          ? "fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-[480px] max-w-[92vw] rounded-none border-l border-line bg-surface p-0 text-fg backdrop:bg-black/40"
          : "fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-[520px] rounded-t-3xl border-0 bg-surface p-0 text-fg backdrop:bg-black/40"
      }
    >
      <div className={`flex h-full flex-col ${side === "right" ? "max-h-dvh" : "max-h-[85dvh]"}`}>
        <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="font-display text-lg font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="grid h-11 w-11 place-content-center rounded-full text-muted"
          >
            <Icon name="close" size={20} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer ? (
          <footer className="border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </footer>
        ) : null}
      </div>
    </dialog>
  );
}
