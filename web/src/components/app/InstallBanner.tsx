import { useInstallPrompt } from "../../hooks/useInstallPrompt";
import { Icon } from "../ui/icon";

export function InstallBanner() {
  const { available, promptInstall, dismiss } = useInstallPrompt();
  if (!available) return null;
  return (
    <div className="flex items-center gap-3 rounded-card border border-line bg-surface p-3">
      <span className="grid h-10 w-10 shrink-0 place-content-center rounded-xl bg-accent-soft text-accent">
        <Icon name="plus" size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">Cài app để mở nhanh hơn</p>
        <p className="text-xs text-muted">Thêm biểu tượng ra màn hình chính.</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => void promptInstall()}
          className="min-h-11 rounded-xl bg-accent px-3 text-sm font-medium text-on-accent"
        >
          Cài
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Đóng gợi ý cài app"
          className="grid h-11 w-9 place-content-center text-muted"
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </div>
  );
}
