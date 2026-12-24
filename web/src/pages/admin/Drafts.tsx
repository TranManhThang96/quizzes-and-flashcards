import { PageHeader } from "../../components/admin/PageHeader";
import { QuestionTable } from "../../components/admin/QuestionTable";

export default function Drafts() {
  return (
    <div className="grid gap-5">
      <PageHeader
        title="Duyệt nháp"
        description="Nội dung AI sinh ra nằm ở đây cho tới khi được xuất bản hoặc bỏ."
      />
      <QuestionTable statusLocked showSource allowArchiveAll />
    </div>
  );
}
