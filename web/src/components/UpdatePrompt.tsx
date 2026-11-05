import { reloadForUpdate, useNeedRefresh } from "../pwa/updateStore";
import { Button } from "./ui";

export function UpdatePrompt() {
  if (!useNeedRefresh()) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-20 z-50 flex items-center justify-between gap-3 rounded-card border border-line bg-surface p-3 shadow-lg md:bottom-4 md:left-auto md:max-w-sm"
    >
      <span>Có bản mới của ứng dụng.</span>
      <Button onClick={reloadForUpdate}>Tải lại</Button>
    </div>
  );
}
