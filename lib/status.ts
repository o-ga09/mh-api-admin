import type { StatusKind } from "@/components/ui/Status";
import type { HealthStatus, JobStatus, StagingStatus, ValidationLevel } from "@/lib/domain/types";

export const healthKind = (s: HealthStatus): StatusKind => (s === "ok" ? "ok" : s === "error" ? "error" : "unknown");

export const JOB_STATUS: Record<JobStatus, { kind: StatusKind; label: string }> = {
  uploaded: { kind: "pending", label: "アップロード済" },
  extracting: { kind: "running", label: "抽出中" },
  extracted: { kind: "review", label: "レビュー待ち" },
  approved: { kind: "ok", label: "承認済" },
  registered: { kind: "done", label: "登録済" },
  failed: { kind: "error", label: "失敗" },
  rejected: { kind: "rejected", label: "却下" },
};

export const STAGING_STATUS: Record<StagingStatus, { kind: StatusKind; label: string }> = {
  pending: { kind: "review", label: "承認待ち" },
  rejected: { kind: "rejected", label: "却下" },
  registered: { kind: "done", label: "承認済（反映済）" },
};

export const VALIDATION: Record<ValidationLevel, { kind: StatusKind; label: string }> = {
  ok: { kind: "ok", label: "検証 OK" },
  error: { kind: "error", label: "検証エラー" },
};
