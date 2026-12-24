// Fails fast when docs/architecture/openapi.json lacks an operation the SPA calls.
// Run it before `pnpm run gen:api`: a missing backend plan shows up here as a clear
// list instead of as dozens of TypeScript errors.
import { readFileSync } from "node:fs";

const REQUIRED = {
  "/api/auth/login": ["post"],
  "/api/auth/logout": ["post"],
  "/api/auth/me": ["get"],
  "/api/admin/users": ["get", "post"],
  "/api/admin/users/{user_id}": ["patch"],
  "/api/admin/topics": ["get", "post"],
  "/api/admin/topics/{topic_id}": ["patch", "delete"],
  "/api/admin/concepts": ["get", "post"],
  "/api/admin/concepts/merge": ["post"],
  "/api/admin/concepts/{concept_id}": ["get", "patch", "delete"],
  "/api/admin/questions": ["get", "post"],
  "/api/admin/questions/check-duplicate": ["post"],
  "/api/admin/questions/{question_id}": ["get", "patch"],
  "/api/admin/questions/{question_id}/publish": ["post"],
  "/api/admin/questions/{question_id}/archive": ["post"],
  "/api/admin/exams": ["get", "post"],
  "/api/admin/exams/preview": ["post"],
  "/api/admin/exams/{exam_id}": ["get", "patch", "delete"],
  "/api/admin/exams/{exam_id}/publish": ["post"],
  "/api/admin/exams/{exam_id}/archive": ["post"],
  "/api/admin/sources": ["get"],
  "/api/admin/sources/text": ["post"],
  "/api/admin/sources/url": ["post"],
  "/api/admin/sources/pdf": ["post"],
  "/api/admin/jobs": ["get", "post"],
  "/api/admin/jobs/{job_id}": ["get"],
  "/api/admin/jobs/{job_id}/candidates": ["get"],
  "/api/admin/jobs/{job_id}/candidates/{candidate_id}": ["patch", "delete"],
  "/api/admin/jobs/{job_id}/commit": ["post"],
  "/api/admin/overview": ["get"],
  "/api/topics": ["get"],
  "/api/study/queue": ["get"],
  "/api/study/questions/{question_id}/reveal": ["post"],
  "/api/study/attempts": ["post"],
  "/api/study/attempts/{attempt_id}/grade": ["post"],
  "/api/review/wrong": ["get"],
  "/api/stats": ["get"],
  "/api/stats/series": ["get"],
  "/api/insights/knowledge": ["get"],
  "/api/vocab": ["get"],
  "/api/attempts": ["get"],
  "/api/attempts/{attempt_id}": ["get"],
  "/api/exams": ["get"],
  "/api/exams/{exam_id}": ["get"],
  "/api/exams/{exam_id}/attempts": ["post"],
  "/api/attempts/{attempt_id}/answers/{question_id}": ["put"],
  "/api/attempts/{attempt_id}/submit": ["post"],
};

const file = new URL("../../docs/architecture/openapi.json", import.meta.url);
const paths = JSON.parse(readFileSync(file, "utf8")).paths ?? {};

const missing = [];
let total = 0;
for (const [path, methods] of Object.entries(REQUIRED)) {
  for (const method of methods) {
    total += 1;
    if (!paths[path]?.[method]) missing.push(`${method.toUpperCase()} ${path}`);
  }
}

if (missing.length > 0) {
  console.error(`check-contract: ${missing.length} of ${total} operations are missing:`);
  for (const entry of missing) console.error(`  ${entry}`);
  console.error("Merge the backend plans (2 and 3), run the export script, then retry.");
  process.exit(1);
}
console.log(`check-contract: ok (${total} operations present)`);
