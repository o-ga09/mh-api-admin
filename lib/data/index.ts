// 画面が使うデータ取得の入口。モックと実 API の境界はこの下の関数に閉じる。
export * from "./types";
export { TABLES, getTableDef, isTableKey } from "./schema";
export { listRecords, getRecord, listRelated, countRecords } from "./records";
export { getHealthChecks, getHealthDetail } from "./health";
export { listJobs, getJob, listStaging } from "./extraction";
export { listAudit } from "./audit";
export { getDashboard } from "./dashboard";
export { applyMockState } from "./mock-state";
