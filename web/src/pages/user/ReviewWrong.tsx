import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { qk, userApi } from "../../api/endpoints";
import { StudySession } from "../../components/StudySession";
import { Card, ErrorNote, PageTitle, Spinner } from "../../components/ui";

export default function ReviewWrong() {
  const [visit] = useState(() => Date.now());
  const wrong = useQuery({
    queryKey: [...qk.wrong, visit],
    queryFn: () => userApi.wrong(30),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (wrong.isPending) return <Spinner />;
  if (wrong.isError) return <ErrorNote error={wrong.error} />;

  return (
    <div className="grid gap-4">
      <PageTitle>Ôn câu sai</PageTitle>
      {wrong.data.length === 0 ? (
        <Card>Chưa có câu sai nào đến hạn. Câu sai xuất hiện lại sau 10 phút.</Card>
      ) : (
        <StudySession cards={wrong.data} source="wrong_queue" doneText="Xong lượt ôn câu sai" />
      )}
    </div>
  );
}
