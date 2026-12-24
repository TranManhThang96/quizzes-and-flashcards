import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminQuestion } from "../../api/types";
import { PageHeader } from "../../components/admin/PageHeader";
import { QuestionEditor } from "../../components/admin/QuestionEditor";
import { QuestionTable } from "../../components/admin/QuestionTable";
import { Drawer } from "../../components/ui/Drawer";
import { Select } from "../../components/ui/field";

export default function Questions() {
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [creating, setCreating] = useState(false);
  const [topicId, setTopicId] = useState("");
  const [refresh, setRefresh] = useState(0);
  const seed: AdminQuestion | null =
    topicId === ""
      ? null
      : {
          id: 0, topic_id: Number(topicId), concept_id: 0, concept_title: "",
          format: "flashcard", mastery_level: 1, level: "easy",
          content: { front: "", back: "" }, status: "draft", content_hash: "",
          source_id: null, created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
  return (
    <div className="grid gap-5">
      <PageHeader
        title="Câu hỏi"
        description="Kho nội dung đã duyệt: 6 định dạng, mức làm chủ 1–4 và khái niệm. Kiểm trùng trước khi lưu."
        action={
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex h-8 items-center rounded-md bg-accent px-2.5 text-xs font-medium text-on-accent"
          >
            Thêm câu hỏi
          </button>
        }
      />
      <QuestionTable key={refresh} />
      <Drawer open={creating} onClose={() => setCreating(false)} side="right" title="Câu hỏi mới">
        <div className="grid gap-3">
          <label className="grid gap-1 text-[13px]">
            <span className="font-medium">Chủ đề</span>
            <Select value={topicId} onChange={(event) => setTopicId(event.target.value)}>
              <option value="">Chọn chủ đề…</option>
              {topics.data?.map((topic) => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
            </Select>
          </label>
          {creating && seed ? (
            <QuestionEditor
              key={topicId}
              question={seed}
              createTopicId={Number(topicId)}
              onSaved={() => { setCreating(false); setRefresh((n) => n + 1); }}
              savedMessage="Đã tạo câu hỏi"
            />
          ) : null}
        </div>
      </Drawer>
    </div>
  );
}
