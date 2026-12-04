import { JOBS } from "./mock/db.ts";
import type { ExtractionJob } from "./types";

// 抽出ジョブ（Vertex AI での抽出）の API はまだ無い。画面は「未接続」と表示して、ここの固定データを使う。
// 候補（ステージング）は API があるので backend.ts の listStaging を使う。

export async function listJobs(): Promise<ExtractionJob[]> {
  return JOBS;
}

export async function getJob(id: string): Promise<ExtractionJob | null> {
  return JOBS.find((j) => j.id === id) ?? null;
}
