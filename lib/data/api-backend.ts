import { ApiError, toUserError } from "../api/errors.ts";
import type { AdminApi } from "../api/client.ts";
import type { RecordDto } from "../api/schemas.ts";
import type { DataBackend } from "./backend.ts";
import { mockHealthChecks, mockHealthDetail } from "./mock/health.ts";
import { TABLES, getTableDef } from "./schema.ts";
import type { DataRecord, HealthCheck, TableKey } from "./types";

const RELATED_LIMIT = 100;

function def(table: string) {
  const d = getTableDef(table);
  if (!d) throw new Error(`unknown table: ${table}`);
  return d;
}

const toRecord = (r: RecordDto): DataRecord => ({ id: r.id, values: r.values, createdAt: r.createdAt, updatedAt: r.updatedAt, deletedAt: r.deletedAt });

/** 管理 API 経由の実装。API の応答は client が zod で検証済み。ここでは画面の型への変換と、画面ごとの呼び方を決める */
export function createApiBackend(api: AdminApi): DataBackend {
  /** データベースの死活だけが実データ。管理 API から取得できなかった場合は、DB の異常とは言えないので「未取得」にして、その理由を表示する */
  async function dbCheck(): Promise<HealthCheck> {
    const base = { key: "db" as const, label: "データベース", target: "MH-API の MySQL（管理 API の読み取り用接続）", live: true };
    try {
      const { db } = await api.getHealth();
      const ok = db.status === "ok";
      return { ...base, status: db.status, responseMs: ok ? db.responseMs : null, checkedAt: db.checkedAt, summary: ok ? "接続できます" : "接続できません", error: db.error ?? undefined };
    } catch (e) {
      const u = toUserError(e);
      if (!u) throw e;
      return { ...base, status: "unknown", responseMs: null, checkedAt: new Date().toISOString(), summary: "管理 API から結果を取得できませんでした", error: u.title };
    }
  }

  async function getHealthChecks(): Promise<HealthCheck[]> {
    const db = await dbCheck();
    return mockHealthChecks().map((c) => (c.key === "db" ? db : c));
  }

  return {
    async listRecords(table, q = {}) {
      const { q: text, includeDeleted, filters, page = 1, pageSize = 20 } = q;
      const r = await api.listData(table, { q: text?.trim(), includeDeleted, filters, page, pageSize });
      return { items: r.items.map(toRecord), total: r.total, page: r.page, pageSize: r.pageSize };
    },

    async getRecord(table, id) {
      try {
        return toRecord(await api.getData(table, id, true));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },

    async listRelated(table, fk, parentBusinessId) {
      const r = await api.listData(table, { filters: { [fk]: parentBusinessId }, pageSize: RELATED_LIMIT });
      return { items: r.items.map(toRecord), total: r.total, page: r.page, pageSize: r.pageSize };
    },

    async countRecords() {
      const entries = await Promise.all(TABLES.map(async (t) => [t.key, (await api.listData(t.key, { pageSize: 1 })).total] as const));
      return Object.fromEntries(entries) as Record<TableKey, number>;
    },

    async createRecord(table, values) {
      def(table);
      return toRecord(await api.createData(table, values));
    },
    async updateRecord(table, id, values) {
      def(table);
      return toRecord(await api.updateData(table, id, values));
    },
    deleteRecord: (table, id) => api.deleteData(table, id),

    getHealthChecks,
    async getHealthDetail() {
      return mockHealthDetail(await getHealthChecks());
    },

    listStaging: async (q = {}) => ({ ...(await api.listStaging({ page: 1, pageSize: 20, ...q })) }),
    createStaging: (input) => api.createStaging(input),
    approveStaging: (id) => api.approveStaging(id),
    rejectStaging: (id, reason) => api.rejectStaging(id, reason),

    listAudit: async (q = {}) => ({ ...(await api.listAudit({ page: 1, pageSize: 20, ...q })) }),

    async issueUploadUrl(input) {
      const { media, url, headers, expiresAt } = await api.issueUploadUrl(input);
      return { media, url, headers, expiresAt };
    },
    async issueViewUrl(id) {
      const { media, url, expiresAt } = await api.issueViewUrl(id);
      return { media, url, expiresAt };
    },
  };
}

