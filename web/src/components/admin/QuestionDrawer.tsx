import { useQuery, useQueryClient } from "@tanstack/react-query";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminQuestion } from "../../api/types";
import { Drawer } from "../ui/Drawer";
import { ErrorNote, Spinner } from "../ui";
import { QuestionEditor } from "./QuestionEditor";

export function QuestionDrawer({
  questionId,
  onClose,
  onOpenQuestion,
}: {
  questionId: number | null;
  onClose: () => void;
  onOpenQuestion?: (questionId: number) => void;
}) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["admin", "question", questionId],
    queryFn: () => adminApi.question(questionId!),
    enabled: questionId !== null,
  });

  const saved = (question: AdminQuestion) => {
    client.setQueryData(["admin", "question", question.id], question);
    void client.invalidateQueries({ queryKey: qk.admin.questionsAll });
    void client.invalidateQueries({ queryKey: ["admin", "overview"] });
  };

  return (
    <Drawer
      open={questionId !== null}
      onClose={onClose}
      side="right"
      title={questionId !== null ? `Sửa câu hỏi #${questionId}` : "Sửa câu hỏi"}
    >
      {query.isPending ? <Spinner label="Đang tải câu hỏi…" /> : null}
      <ErrorNote error={query.error} />
      {query.data ? (
        <QuestionEditor
          key={query.data.id}
          question={query.data}
          onSaved={saved}
          onOpenQuestion={onOpenQuestion}
          excludeQuestionId={query.data.id}
        />
      ) : null}
    </Drawer>
  );
}
