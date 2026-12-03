import { listAudit } from "./audit";
import { listJobs, listStaging } from "./extraction";
import { getHealthChecks } from "./health";
import type { DashboardData } from "./types";

export async function getDashboard(): Promise<DashboardData> {
  const [checks, jobs, staging, audit] = await Promise.all([getHealthChecks(), listJobs(), listStaging(), listAudit()]);
  return {
    checks,
    recentJobs: jobs.slice(0, 5),
    pendingApprovals: staging.filter((s) => s.status === "pending").length,
    failedJobs: jobs.filter((j) => j.status === "failed").length,
    recentAudit: audit.slice(0, 4),
  };
}
