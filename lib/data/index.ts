// 画面が使うデータ取得の入口（サーバー側専用）。取得元は ADMIN_DATA_SOURCE（api 既定 / mock）で決まる。
// API 経由の呼び出しはここで署名される（lib/api/signed-fetch.ts）ので、署名シークレットがブラウザに渡ることはない。
import { createAdminApi } from "../api/client.ts";
import { signedFetch } from "../api/signed-fetch.ts";
import { createApiBackend } from "./api-backend.ts";
import type { DataBackend } from "./backend.ts";
import { createMockBackend } from "./mock/backend.ts";
import { dataSource } from "./source.ts";

export * from "./types";
export type { DataBackend, UploadUrl, ViewUrl } from "./backend.ts";
export type { CreateStagingInput, ListAuditParams, ListStagingParams } from "../api/client.ts";
export { TABLES, getTableDef, isTableKey } from "./schema.ts";
export { listJobs, getJob } from "./extraction.ts";
export { dataSource } from "./source.ts";
export { stagingView, type StagingView } from "./staging-view.ts";

let api: DataBackend | undefined;
let mock: DataBackend | undefined;

function backend(): DataBackend {
  if (dataSource() === "mock") return (mock ??= createMockBackend());
  return (api ??= createApiBackend(createAdminApi(signedFetch)));
}

export const listRecords: DataBackend["listRecords"] = (...a) => backend().listRecords(...a);
export const getRecord: DataBackend["getRecord"] = (...a) => backend().getRecord(...a);
export const listRelated: DataBackend["listRelated"] = (...a) => backend().listRelated(...a);
export const countRecords: DataBackend["countRecords"] = () => backend().countRecords();
export const createRecord: DataBackend["createRecord"] = (...a) => backend().createRecord(...a);
export const updateRecord: DataBackend["updateRecord"] = (...a) => backend().updateRecord(...a);
export const deleteRecord: DataBackend["deleteRecord"] = (...a) => backend().deleteRecord(...a);
export const getHealthChecks: DataBackend["getHealthChecks"] = () => backend().getHealthChecks();
export const getHealthDetail: DataBackend["getHealthDetail"] = () => backend().getHealthDetail();
export const listStaging: DataBackend["listStaging"] = (...a) => backend().listStaging(...a);
export const createStaging: DataBackend["createStaging"] = (...a) => backend().createStaging(...a);
export const approveStaging: DataBackend["approveStaging"] = (...a) => backend().approveStaging(...a);
export const rejectStaging: DataBackend["rejectStaging"] = (...a) => backend().rejectStaging(...a);
export const listAudit: DataBackend["listAudit"] = (...a) => backend().listAudit(...a);
export const issueUploadUrl: DataBackend["issueUploadUrl"] = (...a) => backend().issueUploadUrl(...a);
export const issueViewUrl: DataBackend["issueViewUrl"] = (...a) => backend().issueViewUrl(...a);
