import type { ExtractionJob } from "../domain/types.ts";
import { JobEventSchema, type JobEvent } from "./schemas.ts";

/** SSE の data（JSON 文字列）を読む。壊れている・形が違うときは null（その 1 件は捨てる） */
export function parseJobEvent(data: string): JobEvent | null {
  try {
    const r = JobEventSchema.safeParse(JSON.parse(data));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/**
 * SSE が使えないとき（未対応・接続できない）の代わり。ジョブ 1 件の取得（ポーリング）の結果を、イベントの形にする。
 * 途中の項目は無い（完了すると候補がステージングに並ぶ）。承認・却下まで進んだ状態は、抽出としては完了として扱う。
 */
export function jobToEvent(job: Pick<ExtractionJob, "status" | "attempts" | "candidates" | "failureReason">): JobEvent {
  const status = job.status === "registered" || job.status === "rejected" ? "extracted" : job.status;
  return { status, attempts: job.attempts, progressSec: null, candidates: [], total: job.candidates, failureReason: job.failureReason };
}
