import { ApiConfigError } from "../../api/errors.ts";
import type { DataBackend } from "../backend.ts";
import { TABLES } from "../schema.ts";
import type { AuditEntry, DataRecord, ListQuery, Page, StagingItem, TableKey } from "../types";
import { AUDIT, STAGING, getTableRows } from "./db.ts";
import { mockHealthChecks, mockHealthDetail } from "./health.ts";

// ADMIN_DATA_SOURCE=mock のときの実装。固定のダミーデータを返し、書き込みは保存しない（画面側が「モック」と表示する）。

function paginate<T>(rows: T[], page = 1, pageSize = 20): Page<T> {
  const start = (page - 1) * pageSize;
  return { items: rows.slice(start, start + pageSize), total: rows.length, page, pageSize };
}

function matches(r: DataRecord, { q = "", includeDeleted = false, filters = {} }: ListQuery): boolean {
  if (!includeDeleted && r.deletedAt) return false;
  if (Object.entries(filters).some(([k, v]) => v && String(r.values[k]) !== v)) return false;
  const needle = q.trim().toLowerCase();
  return !needle || Object.values(r.values).some((v) => v !== null && String(v).toLowerCase().includes(needle));
}

const unavailable = (what: string) => new ApiConfigError(`ADMIN_DATA_SOURCE=mock のため、${what}はできません（管理 API と R2 が必要です）`);

export function createMockBackend(): DataBackend {
  const now = () => new Date().toISOString();
  let nextId = 1000;
  return {
    async listRecords(table, query = {}) {
      return paginate(getTableRows(table).filter((r) => matches(r, query)), query.page, query.pageSize ?? 10);
    },
    async getRecord(table, id) {
      return getTableRows(table).find((r) => r.id === id) ?? null;
    },
    async listRelated(table, fk, parentBusinessId) {
      return paginate(getTableRows(table).filter((r) => !r.deletedAt && r.values[fk] === parentBusinessId), 1, 100);
    },
    async countRecords() {
      return Object.fromEntries(TABLES.map((t) => [t.key, getTableRows(t.key).filter((r) => !r.deletedAt).length])) as Record<TableKey, number>;
    },
    async createRecord(_table, values) {
      return { id: ++nextId, values, createdAt: now(), updatedAt: now(), deletedAt: null };
    },
    async updateRecord(table, id, values) {
      const cur = getTableRows(table).find((r) => r.id === id);
      if (!cur) throw new ApiConfigError("モックに存在しない行です");
      return { ...cur, values: { ...cur.values, ...values }, updatedAt: now() };
    },
    async deleteRecord() {},

    async getHealthChecks() {
      return mockHealthChecks();
    },
    async getHealthDetail() {
      return mockHealthDetail(mockHealthChecks());
    },

    async listStaging({ status, resource, jobId, page, pageSize } = {}) {
      const rows = STAGING.filter((s) => (!status || s.status === status) && (!resource || s.resource === resource) && (!jobId || s.jobId === jobId));
      return paginate(rows, page, pageSize);
    },
    async createStaging(input) {
      const item: StagingItem = {
        id: ++nextId, jobId: input.jobId, mediaId: input.mediaId ?? null, resource: input.resource, operation: input.operation ?? "create", targetId: input.targetId ?? null,
        extracted: input.extracted, corrected: null, payload: input.extracted, validationErrors: [], status: "pending", rejectReason: null, reviewedBy: null, reviewedAt: null, appliedId: null, createdAt: now(),
      };
      return item;
    },
    async approveStaging(id) {
      const cur = STAGING.find((s) => s.id === id);
      if (!cur) throw new ApiConfigError("モックに存在しない候補です");
      return { ...cur, status: "registered" };
    },
    async rejectStaging(id, reason) {
      const cur = STAGING.find((s) => s.id === id);
      if (!cur) throw new ApiConfigError("モックに存在しない候補です");
      return { ...cur, status: "rejected", rejectReason: reason ?? null };
    },

    async listAudit({ table, operation, actor, page, pageSize } = {}) {
      const rows: AuditEntry[] = AUDIT.filter((a) => (!table || a.table === table) && (!operation || a.operation === operation) && (!actor || a.actor === actor || a.actorSub === actor));
      return paginate(rows, page, pageSize);
    },

    async issueUploadUrl() {
      throw unavailable("素材のアップロード");
    },
    async issueViewUrl() {
      throw unavailable("素材のプレビュー");
    },
  };
}
