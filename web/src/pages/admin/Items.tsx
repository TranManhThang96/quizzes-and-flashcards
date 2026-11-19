import { Link } from "react-router-dom";
import { PageHeader } from "../../components/admin/PageHeader";
import { ItemTable } from "../../components/admin/ItemTable";

export default function Items() {
  return (
    <div className="grid gap-5">
      <PageHeader
        title="Items"
        description="Kho nội dung đã duyệt. Sửa theo từng loại, kiểm trùng trước khi lưu."
        action={
          <Link
            to="/admin/sources"
            className="inline-flex h-8 items-center rounded-md border border-line px-2.5 text-xs font-medium"
          >
            Sinh nội dung mới
          </Link>
        }
      />
      <ItemTable />
    </div>
  );
}
