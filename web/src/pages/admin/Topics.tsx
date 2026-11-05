import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { adminApi, qk } from "../../api/endpoints";
import type { AdminTopic } from "../../api/types";
import {
  Button,
  Card,
  ErrorNote,
  Field,
  PageTitle,
  Spinner,
  inputClass,
} from "../../components/ui";

function TopicRow({ topic }: { topic: AdminTopic }) {
  const client = useQueryClient();
  const [name, setName] = useState(topic.name);
  const refresh = () => void client.invalidateQueries({ queryKey: qk.admin.topics });
  const rename = useMutation({
    mutationFn: () => adminApi.renameTopic(topic.id, name),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => adminApi.deleteTopic(topic.id),
    onSuccess: refresh,
  });
  return (
    <tr className="border-t border-line align-top">
      <td className="p-2">
        <input
          aria-label={`Tên chủ đề ${topic.slug}`}
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </td>
      <td className="p-2 text-muted">{topic.slug}</td>
      <td className="p-2">
        <div className="flex gap-2">
          <Button
            variant="secondary"
            disabled={name === topic.name || !name.trim()}
            onClick={() => rename.mutate()}
          >
            Đổi tên
          </Button>
          <Button variant="danger" onClick={() => remove.mutate()}>
            Xóa
          </Button>
        </div>
        <ErrorNote error={rename.error ?? remove.error} />
      </td>
    </tr>
  );
}

export default function Topics() {
  const client = useQueryClient();
  const topics = useQuery({ queryKey: qk.admin.topics, queryFn: adminApi.topics });
  const [name, setName] = useState("");
  const create = useMutation({
    mutationFn: () => adminApi.createTopic(name),
    onSuccess: () => {
      setName("");
      void client.invalidateQueries({ queryKey: qk.admin.topics });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <div className="grid max-w-3xl gap-6">
      <PageTitle>Chủ đề</PageTitle>
      <Card>
        <form onSubmit={submit} className="flex items-end gap-3" aria-label="Thêm chủ đề">
          <div className="flex-1">
            <Field label="Tên chủ đề mới">
              <input
                className={inputClass}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </Field>
          </div>
          <Button type="submit" disabled={create.isPending}>
            Thêm
          </Button>
        </form>
        <ErrorNote error={create.error} />
      </Card>
      {topics.isPending ? <Spinner /> : null}
      <ErrorNote error={topics.error} />
      {topics.data ? (
        <div className="overflow-x-auto rounded-card border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="p-2">Tên</th>
                <th className="p-2">Slug</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody>
              {topics.data.map((topic) => (
                <TopicRow key={topic.id} topic={topic} />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="text-sm text-muted">Chỉ xóa được chủ đề không còn item.</p>
    </div>
  );
}
