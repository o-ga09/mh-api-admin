import type { ListAuditParams, ListDataParams, ListJobsParams, ListStagingParams } from "../api/client.ts";

// クエリキーの一元管理。書き込み後の無効化は、先頭のキー（"data" / "counts" / "staging" / "audit" / "health"）単位で行う。
export const keys = {
  data: ["data"] as const,
  records: (table: string, p: ListDataParams) => ["data", table, "list", p] as const,
  record: (table: string, id: number) => ["data", table, "record", id] as const,
  related: (table: string, fk: string, parentId: string) => ["data", table, "related", fk, parentId] as const,
  counts: ["counts"] as const,
  staging: ["staging"] as const,
  stagingList: (p: ListStagingParams) => ["staging", "list", p] as const,
  audit: ["audit"] as const,
  auditList: (p: ListAuditParams) => ["audit", "list", p] as const,
  jobs: ["jobs"] as const,
  jobList: (p: ListJobsParams) => ["jobs", "list", p] as const,
  job: (id: number) => ["jobs", "job", id] as const,
  health: ["health"] as const,
  media: (id: number) => ["media", id, "view"] as const,
};
