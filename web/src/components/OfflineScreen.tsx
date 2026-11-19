import { useOnline } from "../hooks/useOnline";
import { useTheme } from "../hooks/useTheme";
import { Button } from "./ui";
import { Icon } from "./ui/icon";

export function OfflineScreen({ onRetry }: { onRetry: () => void }) {
  useTheme();
  const online = useOnline();
  return (
    <main className="mx-auto grid min-h-dvh max-w-md place-content-center gap-4 p-6 text-center">
      <span className="mx-auto grid h-14 w-14 place-content-center rounded-2xl bg-warn-soft text-warn">
        <Icon name="clock" size={24} />
      </span>
      <h1 className="font-display text-2xl font-semibold">
        {online ? "Không kết nối được máy chủ" : "Bạn đang offline"}
      </h1>
      <p className="text-muted">
        Giao diện đã được lưu trên máy, nhưng học và làm đề cần mạng. Dữ liệu không
        được lưu để dùng offline.
      </p>
      <Button onClick={onRetry}>Thử lại</Button>
    </main>
  );
}
