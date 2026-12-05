import { getTableDef } from "./schema.ts";
import type { ExtractionJob, JobStatus } from "./types.ts";

/** 待機中・抽出中は、ワーカーが進めている最中（画面は定期的に取り直す） */
export function isActiveJob(status: JobStatus): boolean {
  return status === "uploaded" || status === "extracting";
}

/** 取り直しの間隔（ミリ秒）。進行中のジョブが無ければ false（取り直さない） */
export const JOB_POLL_MS = 3_000;
export function jobRefetchInterval(statuses: readonly JobStatus[]): number | false {
  return statuses.some(isActiveJob) ? JOB_POLL_MS : false;
}

/** 画面の URL の `[id]`。抽出ジョブの id（正の整数）でなければ null（手動登録の候補の `manual-…` など、ジョブの無い候補） */
export function parseJobId(raw: string): number | null {
  return /^[1-9][0-9]*$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : null;
}

export function jobSourceName(job: Pick<ExtractionJob, "media" | "mediaId">): string {
  return job.media?.filename ?? `素材 #${job.mediaId}`;
}

export function jobTableLabel(job: Pick<ExtractionJob, "resource">): string {
  return getTableDef(job.resource)?.label ?? job.resource;
}

/** 状態の補足（一覧の「候補」列）。待機・抽出中・失敗はまだ候補が無い */
export function jobCandidatesText(job: Pick<ExtractionJob, "status" | "candidates" | "review">): string {
  if (job.status === "uploaded" || job.status === "extracting" || job.status === "failed") return "—";
  return job.review.pending > 0 ? `${job.candidates} 件（承認待ち ${job.review.pending}）` : `${job.candidates} 件`;
}

/** 失敗したジョブだけ再試行できる（API も failed 以外は 409） */
export function canRetry(job: Pick<ExtractionJob, "status">): boolean {
  return job.status === "failed";
}
