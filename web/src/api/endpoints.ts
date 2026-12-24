import { api } from "./client";
import { ApiError } from "./errors";
import type {
  AdminConcept,
  AdminExamDetail,
  AdminExamSummary,
  AdminOverview,
  AdminQuestion,
  AdminTopic,
  AdminUser,
  Attempt,
  AttemptSummary,
  Body,
  Candidate,
  CandidatePatch,
  CommitBody,
  CommitResult,
  DuplicateResult,
  ExamDetail,
  ExamPreview,
  ExamSummary,
  Job,
  JobCreate,
  Knowledge,
  Me,
  Query,
  QueueCard,
  Res,
  Reveal,
  Source,
  SourceListItem,
  Stats,
  StatsSeries,
  StudyAttempt,
  StudyAttemptIn,
  TopicCard,
  VocabPage,
} from "./types";

/** Query-key factory. One place, so invalidation never drifts from usage. */
export const qk = {
  me: ["me"] as const,
  topics: ["topics"] as const,
  stats: ["stats"] as const,
  series: (days: number) => ["stats", "series", days] as const,
  insights: ["insights"] as const,
  attempts: ["attempts"] as const,
  queue: (query: object) => ["queue", query] as const,
  wrong: ["wrong"] as const,
  exams: ["exams"] as const,
  exam: (id: number) => ["exam", id] as const,
  admin: {
    users: ["admin", "users"] as const,
    topics: ["admin", "topics"] as const,
    questions: (query: object) => ["admin", "questions", query] as const,
    questionsAll: ["admin", "questions"] as const,
    concepts: (query: object) => ["admin", "concepts", query] as const,
    conceptsAll: ["admin", "concepts"] as const,
    exams: ["admin", "exams"] as const,
    sources: ["admin", "sources"] as const,
    jobs: ["admin", "jobs"] as const,
    insights: ["insights"] as const,
  },
};

export const authApi = {
  /** `null` when signed out; any other failure is thrown. */
  me: async (): Promise<Me | null> => {
    try {
      return await api.get<Me>("/api/auth/me");
    } catch (error) {
      if (error instanceof ApiError && error.kind === "unauthorized") return null;
      throw error;
    }
  },
  login: (username: string, password: string) =>
    api.post<Res<"/api/auth/login", "post">>("/api/auth/login", { username, password }),
  logout: () => api.post<void>("/api/auth/logout"),
};

export const userApi = {
  topics: () => api.get<TopicCard[]>("/api/topics"),
  queue: (query: Query<"/api/study/queue">) => api.get<QueueCard[]>("/api/study/queue", query),
  wrong: (limit: number) => api.get<QueueCard[]>("/api/review/wrong", { limit }),
  reveal: (questionId: number) =>
    api.post<Reveal>(`/api/study/questions/${questionId}/reveal`),
  recordAttempt: (body: StudyAttemptIn) =>
    api.post<StudyAttempt>("/api/study/attempts", body),
  confirmGrade: (
    attemptId: number,
    body: Body<"/api/study/attempts/{attempt_id}/grade", "post">,
  ) => api.post<StudyAttempt>(`/api/study/attempts/${attemptId}/grade`, body),
  stats: () => api.get<Stats>("/api/stats"),
  statsSeries: (days = 30) =>
    api.get<StatsSeries>("/api/stats/series", { days }),
  insights: () => api.get<Knowledge>("/api/insights/knowledge"),
  attempts: (query: Query<"/api/attempts"> = { limit: 50 }) =>
    api.get<AttemptSummary[]>("/api/attempts", query),
  attempt: (id: number) => api.get<Attempt>(`/api/attempts/${id}`),
  vocab: (query: Query<"/api/vocab">) => api.get<VocabPage>("/api/vocab", query),
  exams: () => api.get<ExamSummary[]>("/api/exams"),
  exam: (id: number) => api.get<ExamDetail>(`/api/exams/${id}`),
  startAttempt: (examId: number) => api.post<Attempt>(`/api/exams/${examId}/attempts`),
  saveAnswer: (attemptId: number, questionId: number, answer: string) =>
    api.put<void>(`/api/attempts/${attemptId}/answers/${questionId}`, { answer }),
  submitAttempt: (attemptId: number) => api.post<Attempt>(`/api/attempts/${attemptId}/submit`),
};

export const adminApi = {
  overview: () => api.get<AdminOverview>("/api/admin/overview"),

  users: () => api.get<AdminUser[]>("/api/admin/users"),
  createUser: (body: Body<"/api/admin/users", "post">) =>
    api.post<AdminUser>("/api/admin/users", body),
  patchUser: (id: number, body: Body<"/api/admin/users/{user_id}", "patch">) =>
    api.patch<AdminUser>(`/api/admin/users/${id}`, body),

  topics: () => api.get<AdminTopic[]>("/api/admin/topics"),
  createTopic: (name: string) => api.post<AdminTopic>("/api/admin/topics", { name }),
  renameTopic: (id: number, name: string) =>
    api.patch<AdminTopic>(`/api/admin/topics/${id}`, { name }),
  deleteTopic: (id: number) => api.delete(`/api/admin/topics/${id}`),

  questions: (query: Query<"/api/admin/questions">) =>
    api.get<AdminQuestion[]>("/api/admin/questions", query),
  question: (id: number) => api.get<AdminQuestion>(`/api/admin/questions/${id}`),
  checkDuplicate: (body: Body<"/api/admin/questions/check-duplicate", "post">) =>
    api.post<DuplicateResult>("/api/admin/questions/check-duplicate", body),
  createQuestion: (body: Body<"/api/admin/questions", "post">) =>
    api.post<AdminQuestion>("/api/admin/questions", body),
  patchQuestion: (id: number, body: Body<"/api/admin/questions/{question_id}", "patch">) =>
    api.patch<AdminQuestion>(`/api/admin/questions/${id}`, body),
  publishQuestion: (id: number) => api.post<AdminQuestion>(`/api/admin/questions/${id}/publish`),
  archiveQuestion: (id: number) => api.post<AdminQuestion>(`/api/admin/questions/${id}/archive`),

  concepts: (query: Query<"/api/admin/concepts"> = {}) =>
    api.get<AdminConcept[]>("/api/admin/concepts", query),
  concept: (id: number) => api.get<AdminConcept>(`/api/admin/concepts/${id}`),
  createConcept: (body: Body<"/api/admin/concepts", "post">) =>
    api.post<AdminConcept>("/api/admin/concepts", body),
  patchConcept: (id: number, body: Body<"/api/admin/concepts/{concept_id}", "patch">) =>
    api.patch<AdminConcept>(`/api/admin/concepts/${id}`, body),
  deleteConcept: (id: number) => api.delete(`/api/admin/concepts/${id}`),
  mergeConcepts: (body: Body<"/api/admin/concepts/merge", "post">) =>
    api.post<Res<"/api/admin/concepts/merge", "post">>("/api/admin/concepts/merge", body),

  exams: () => api.get<AdminExamSummary[]>("/api/admin/exams"),
  getExam: (id: number) => api.get<AdminExamDetail>(`/api/admin/exams/${id}`),
  previewExam: (body: Body<"/api/admin/exams/preview", "post">) =>
    api.post<ExamPreview>("/api/admin/exams/preview", body),
  createExam: (body: Body<"/api/admin/exams", "post">) =>
    api.post<AdminExamDetail>("/api/admin/exams", body),
  patchExam: (id: number, body: Body<"/api/admin/exams/{exam_id}", "patch">) =>
    api.patch<AdminExamDetail>(`/api/admin/exams/${id}`, body),
  publishExam: (id: number) => api.post<AdminExamDetail>(`/api/admin/exams/${id}/publish`),
  archiveExam: (id: number) => api.post<AdminExamDetail>(`/api/admin/exams/${id}/archive`),
  deleteExam: (id: number) => api.delete(`/api/admin/exams/${id}`),

  sources: () => api.get<SourceListItem[]>("/api/admin/sources", { limit: 50 }),
  sourceFromText: (text: string) => api.post<Source>("/api/admin/sources/text", { text }),
  sourceFromUrl: (url: string) => api.post<Source>("/api/admin/sources/url", { url }),
  sourceFromPdf: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return api.postForm<Source>("/api/admin/sources/pdf", form);
  },
  jobs: (query: Query<"/api/admin/jobs"> = { limit: 20 }) =>
    api.get<Job[]>("/api/admin/jobs", query),
  createJob: (body: JobCreate) => api.post<Job>("/api/admin/jobs", body),
  job: (id: number) => api.get<Job>(`/api/admin/jobs/${id}`),
  candidates: (jobId: number) =>
    api.get<Candidate[]>(`/api/admin/jobs/${jobId}/candidates`),
  patchCandidate: (jobId: number, candidateId: number, body: CandidatePatch) =>
    api.patch<Candidate>(`/api/admin/jobs/${jobId}/candidates/${candidateId}`, body),
  discardCandidate: (jobId: number, candidateId: number) =>
    api.delete(`/api/admin/jobs/${jobId}/candidates/${candidateId}`),
  commitJob: (jobId: number, body: CommitBody) =>
    api.post<CommitResult>(`/api/admin/jobs/${jobId}/commit`, body),
};
