import { PageHeader } from "../../components/admin/PageHeader";
import { ItemTable } from "../../components/admin/ItemTable";

export default function Drafts() {
  return (
    <div className="grid gap-5">
      <PageHeader
        title="Duyệt nháp"
        description="Nội dung AI sinh ra nằm ở đây cho tới khi được xuất bản hoặc bỏ."
      />
      <ItemTable statusLocked showSource allowArchiveAll />
    </div>
  );
}
