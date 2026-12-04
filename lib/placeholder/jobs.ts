// 抽出ジョブ（Vertex AI での抽出）の API はまだ無い。画面は「未接続」と表示して、ここの固定データを使う（MSW のモックではなく、画面の仮表示）。
import type { ExtractionJob } from "../domain/types.ts";

export const JOBS: ExtractionJob[] = [
  { id: "job-0412", sourceName: "monster-select-rathalos.png", sourceKind: "image", sourceKey: "uploads/2026/12/job-0412/monster-select-rathalos.png", targetTable: "monster", status: "extracted", model: "gemini-4-hydrogen", createdAt: "2026-12-03T20:48:00+09:00", candidates: 2 },
  { id: "job-0411", sourceName: "weapon-tree-longsword.mp4", sourceKind: "video", sourceKey: "uploads/2026/12/job-0411/weapon-tree-longsword.mp4", targetTable: "weapon", status: "extracting", model: "gemini-4-hydrogen", createdAt: "2026-12-03T20:30:00+09:00", candidates: 0 },
  { id: "job-0410", sourceName: "armor-set-zinogre.jpg", sourceKind: "image", sourceKey: "uploads/2026/12/job-0410/armor-set-zinogre.jpg", targetTable: "armor", status: "failed", model: "gemini-4-hydrogen", createdAt: "2026-12-03T19:15:00+09:00", candidates: 0, failureReason: "抽出結果が出力スキーマに合いません（slot が空）。素材の画質を上げて再実行してください" },
  { id: "job-0409", sourceName: "skill-list.png", sourceKind: "image", sourceKey: "uploads/2026/12/job-0409/skill-list.png", targetTable: "skill", status: "registered", model: "gemini-4-hydrogen", createdAt: "2026-12-02T22:05:00+09:00", candidates: 4 },
  { id: "job-0408", sourceName: "tribe-table.png", sourceKind: "image", sourceKey: "uploads/2026/12/job-0408/tribe-table.png", targetTable: "tribe", status: "approved", model: "gemini-4-hydrogen", createdAt: "2026-12-02T21:40:00+09:00", candidates: 3 },
  { id: "job-0407", sourceName: "blurry-capture.png", sourceKind: "image", sourceKey: "uploads/2026/12/job-0407/blurry-capture.png", targetTable: "item", status: "rejected", model: "gemini-4-hydrogen", createdAt: "2026-12-01T23:10:00+09:00", candidates: 1 },
  { id: "job-0406", sourceName: "intro-movie.mp4", sourceKind: "video", sourceKey: "uploads/2026/12/job-0406/intro-movie.mp4", targetTable: "monster", status: "uploaded", model: "gemini-4-hydrogen", createdAt: "2026-12-01T22:00:00+09:00", candidates: 0 },
];

export const listJobs = (): ExtractionJob[] => JOBS;
export const getJob = (id: string): ExtractionJob | null => JOBS.find((j) => j.id === id) ?? null;
