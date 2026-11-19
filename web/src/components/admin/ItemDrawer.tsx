import { useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi } from "../../api/endpoints";
import type { AdminItem } from "../../api/types";
import { Drawer } from "../ui/Drawer";
import { ErrorNote, Spinner } from "../ui";
import { ItemEditor } from "./ItemEditor";

export function ItemDrawer({
  itemId,
  onClose,
  onOpenItem,
}: {
  itemId: number | null;
  onClose: () => void;
  onOpenItem?: (itemId: number) => void;
}) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "item", itemId],
    queryFn: () => adminApi.item(itemId!),
    enabled: itemId !== null,
  });

  const saved = (item: AdminItem) => {
    client.setQueryData(["admin", "item", item.id], item);
    void client.invalidateQueries({ queryKey: ["admin", "items"] });
    void client.invalidateQueries({ queryKey: ["admin", "overview"] });
  };

  return (
    <Drawer
      open={itemId !== null}
      onClose={onClose}
      side="right"
      title={itemId !== null ? `Sửa item #${itemId}` : "Sửa item"}
    >
      {query.isPending ? <Spinner label="Đang tải item…" /> : null}
      <ErrorNote error={query.error} />
      {query.data ? (
        <ItemEditor key={query.data.id} item={query.data} onSaved={saved} onOpenItem={onOpenItem} />
      ) : null}
    </Drawer>
  );
}
