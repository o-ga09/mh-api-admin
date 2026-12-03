import { JOBS, STAGING } from "./mock-db";
import type { ExtractionJob, StagingItem } from "./types";

export async function listJobs(): Promise<ExtractionJob[]> {
  return JOBS;
}

export async function getJob(id: string): Promise<ExtractionJob | null> {
  return JOBS.find((j) => j.id === id) ?? null;
}

export async function listStaging(jobId?: string): Promise<StagingItem[]> {
  return STAGING.filter((s) => !jobId || s.jobId === jobId);
}
