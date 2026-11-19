import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "../ui";

/** Small confirm dialog. The caller owns the promise; this only presents it. */
export function Confirm({
  open,
  title,
  body,
  confirmLabel = "Đồng ý",
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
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
      onClose={onCancel}
      className="fixed inset-0 m-auto h-fit w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-surface p-5 text-fg backdrop:bg-black/40"
    >
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {body ? <div className="mt-2 text-sm text-muted">{body}</div> : null}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          Huỷ
        </Button>
        <Button onClick={onConfirm} disabled={busy}>
          {busy ? "Đang xử lý…" : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
