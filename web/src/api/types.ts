import type { paths } from "./schema";

// Every type below is derived from the generated OpenAPI paths, so a renamed
// field or route in the backend fails `pnpm run typecheck` here.
type Json<T> = T extends { content: { "application/json": infer J } } ? J : never;

export type Res<
  P extends keyof paths,
  M extends keyof paths[P],
  S extends number = 200,
> = paths[P][M] extends { responses: infer R }
  ? S extends keyof R
    ? Json<R[S]>
    : never
  : never;

export type Body<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  requestBody: { content: { "application/json": infer B } };
}
  ? B
  : never;

export type Query<P extends keyof paths, M extends keyof paths[P] = "get"> = paths[P][M] extends {
  parameters: { query?: infer Q };
}
  ? NonNullable<Q>
  : never;

export type Me = Res<"/api/auth/me", "get">;
export type AdminUser = Res<"/api/admin/users", "get">[number];

export type TopicCard = Res<"/api/topics", "get">[number];
export type AdminTopic = Res<"/api/admin/topics", "get">[number];
export type QueueCard = Res<"/api/study/queue", "get">[number];
export type Stats = Res<"/api/stats", "get">;
export type StatsSeries = Res<"/api/stats/series", "get">;
export type SeriesDay = StatsSeries["days"][number];
export type TopicStat = StatsSeries["topics"][number];
export type Knowledge = Res<"/api/insights/knowledge", "get">;
export type TopicInsight = Knowledge["topics"][number];
export type BlindSpot = Knowledge["blind_spots"][number];
export type Assessment = TopicInsight["assessment"];
export type AttemptSummary = Res<"/api/attempts", "get">[number];
export type VocabPage = Res<"/api/vocab", "get">;
export type VocabItem = VocabPage["items"][number];
export type StudyAttemptIn = Body<"/api/study/attempts", "post">;
export type StudyAttempt = Res<"/api/study/attempts", "post">;
export type StudyEvaluation = NonNullable<StudyAttempt["evaluation"]>;
export type Reveal = Res<"/api/study/questions/{question_id}/reveal", "post">;
export type Grade = NonNullable<StudyAttemptIn["grade"]>;
export type Confidence = StudyAttemptIn["confidence"];
export type ReviewSource = StudyAttemptIn["context"];

export type ExamSummary = Res<"/api/exams", "get">[number];
export type ExamDetail = Res<"/api/exams/{exam_id}", "get">;
export type Attempt = Res<"/api/attempts/{attempt_id}", "get">;
export type AttemptItem = Attempt["items"][number];

export type AdminOverview = Res<"/api/admin/overview", "get">;
export type AdminQuestion = Res<"/api/admin/questions", "get">[number];
export type AdminConcept = Res<"/api/admin/concepts", "get">[number];
export type DuplicateResult = Res<"/api/admin/questions/check-duplicate", "post">;

/** `find_matches` rows are free-form in OpenAPI, so pin the contract here. */
export interface DuplicateMatch {
  question_id: number;
  topic_id: number;
  topic_name: string;
  level: string;
  format: string;
  title: string;
  status: string;
  similarity: number;
  source: string;
  same_topic: boolean;
  blocking: boolean;
}
export type AdminExamSummary = Res<"/api/admin/exams", "get">[number];
export type AdminExamDetail = Res<"/api/admin/exams/{exam_id}", "get">;
export type ExamPreview = Res<"/api/admin/exams/preview", "post">;
export type PreviewLine = ExamPreview["lines"][number];

export type Source = Res<"/api/admin/sources/text", "post", 201>;
export type SourceListItem = Res<"/api/admin/sources", "get">[number];
export type Job = Res<"/api/admin/jobs", "get">[number];
export type JobCreate = Body<"/api/admin/jobs", "post">;
export type Candidate = Res<"/api/admin/jobs/{job_id}/candidates", "get">[number];
export type CandidatePatch = Body<"/api/admin/jobs/{job_id}/candidates/{candidate_id}", "patch">;
export type CommitBody = Body<"/api/admin/jobs/{job_id}/commit", "post">;
export type CommitResult = Res<"/api/admin/jobs/{job_id}/commit", "post">;
