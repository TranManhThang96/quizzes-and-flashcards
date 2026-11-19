import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { Source } from "../../api/types";
import { Button } from "../ui/button";
import { Drawer } from "../ui/Drawer";
import { Input, Textarea } from "../ui/field";
import { ErrorNote } from "../ui";
import { useToast } from "../ui/Toast";

type Mode = "text" | "url" | "pdf";

export function SourceDrawer({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (source: Source) => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const create = useMutation({
    mutationFn: () => {
      if (mode === "text") return adminApi.sourceFromText(text);
      if (mode === "url") return adminApi.sourceFromUrl(url);
      if (!file) throw new Error("no file");
      return adminApi.sourceFromPdf(file);
    },
    onSuccess: (source) => {
      toast.show(`Đã tạo nguồn #${source.id}`);
      void client.invalidateQueries({ queryKey: qk.admin.sources });
      setText("");
      setUrl("");
      setFile(null);
      onCreated(source);
      onClose();
    },
  });

  const ready = mode === "text" ? text.trim() !== "" : mode === "url" ? url.trim() !== "" : file !== null;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      side="right"
      title="Tạo nguồn nội dung"
      footer={
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={onClose}>
            Huỷ
          </Button>
          <Button size="sm" disabled={!ready} loading={create.isPending} onClick={() => create.mutate()}>
            {create.isPending ? "Đang trích xuất…" : "Tạo nguồn"}
          </Button>
        </div>
      }
    >
      <div className="grid gap-3" role="tablist" aria-label="Loại nguồn">
        <div className="flex gap-1">
          {(["text", "url", "pdf"] as const).map((entry) => (
            <Button
              key={entry}
              size="sm"
              role="tab"
              aria-selected={mode === entry}
              variant={mode === entry ? "primary" : "secondary"}
              onClick={() => setMode(entry)}
            >
              {entry === "text" ? "Dán văn bản" : entry === "url" ? "URL" : "Tải PDF"}
            </Button>
          ))}
        </div>
        {mode === "text" ? (
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Văn bản nguồn</span>
            <Textarea
              className="min-h-64"
              value={text}
              onChange={(event) => setText(event.target.value)}
              hint="Tối đa 200.000 ký tự."
            />
          </label>
        ) : mode === "url" ? (
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">URL</span>
            <Input
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              hint="Chỉ http/https. Server từ chối địa chỉ nội bộ."
            />
          </label>
        ) : (
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Tệp PDF</span>
            <input
              type="file"
              accept="application/pdf"
              className="rounded-md border border-line bg-surface p-2 text-[13px]"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
            <span className="text-xs text-muted">Tối đa 20 MB, cần lớp văn bản (không OCR).</span>
          </label>
        )}
        <ErrorNote error={create.error} />
      </div>
    </Drawer>
  );
}
