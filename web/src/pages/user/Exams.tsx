import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { qk, userApi } from "../../api/endpoints";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

export default function Exams() {
  const exams = useQuery({ queryKey: qk.exams, queryFn: userApi.exams });
  if (exams.isPending) return <Spinner />;
  if (exams.isError) return <ErrorNote error={exams.error} />;
  return (
    <div className="grid gap-4">
      <PageTitle>Đề kiểm tra</PageTitle>
      {exams.data.length === 0 ? <Card>Chưa có đề nào được xuất bản.</Card> : null}
      <ul className="grid gap-3">
        {exams.data.map((exam) => (
          <li key={exam.id}>
            <Link
              to={`/exams/${exam.id}`}
              className="block min-h-14 rounded-card border border-line bg-surface p-4"
            >
              <span className="block font-semibold">{exam.title}</span>
              <span className="text-sm text-muted">{exam.item_count} câu</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
