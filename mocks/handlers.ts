import { http, HttpResponse, type HttpHandler } from "msw";
import { getTableDef, isTableKey, TABLES } from "../lib/domain/schema.ts";
import type { AuditEntry, DataRecord, FieldDef, FieldMessage, FieldValue, StagingItem, TableKey } from "../lib/domain/types.ts";
import { AUDIT, STAGING, getTableRows } from "./db.ts";

// 管理 API（docs/api/openapi.yaml）の MSW ハンドラ。画面の API クライアントが呼ぶ `{BASE}/**`（既定 /api/proxy/**）を、メモリ上のデータで返す。
// 作成・更新・削除・承認・却下はこのメモリに反映される（ページを読み込み直すと初期データに戻る）。API の検証は簡略版（必須・文字数・整数・業務 ID の重複）。

/** 既定のベース（ブラウザと同じオリジンの /api/proxy）。node のテストでは絶対 URL のベースを渡す */
export const DEFAULT_MOCK_BASE = "*/api/proxy";
export const MOCK_OPERATOR = "owner@example.com";
/** アップロード用の署名付き URL のホスト（実在しない。ブラウザからの PUT も MSW が受ける） */
export const MOCK_UPLOAD_ORIGIN = "https://r2.mock.invalid";

export interface MockStore {
  rows: Record<TableKey, DataRecord[]>;
  staging: StagingItem[];
  audit: AuditEntry[];
  media: Map<number, { id: number; kind: "image" | "video"; key: string; filename: string; contentType: string; size: number; createdAt: string }>;
  nextId: number;
}

export function createMockStore(): MockStore {
  return {
    rows: Object.fromEntries(TABLES.map((t) => [t.key, structuredClone(getTableRows(t.key))])) as Record<TableKey, DataRecord[]>,
    staging: structuredClone(STAGING),
    audit: structuredClone(AUDIT),
    media: new Map(),
    nextId: 1000,
  };
}

type Page<T> = { items: T[]; total: number; page: number; pageSize: number };

function paginate<T>(rows: T[], url: URL): Page<T> {
  const page = Math.max(1, Math.floor(Number(url.searchParams.get("page"))) || 1);
  const pageSize = Math.min(100, Math.max(1, Math.floor(Number(url.searchParams.get("pageSize"))) || 20));
  const start = (page - 1) * pageSize;
  return { items: rows.slice(start, start + pageSize), total: rows.length, page, pageSize };
}

const apiError = (status: number, code: string, message: string, fields?: FieldMessage[]) =>
  HttpResponse.json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status, headers: { "X-Request-Id": "mock-request" } });

const notFound = () => apiError(404, "not_found", "not found");
const length = (s: string) => [...s].length;

/** 簡略版の検証。create は全項目、update は渡された項目だけを見る */
function validateValues(fields: readonly FieldDef[], values: Record<string, FieldValue>, mode: "create" | "update"): FieldMessage[] {
  const errors: FieldMessage[] = [];
  for (const f of fields) {
    if (mode === "update" && !(f.key in values)) continue;
    const v = values[f.key];
    const empty = v === null || v === undefined || (typeof v === "string" && v.trim() === "");
    if (empty) {
      if (f.required) errors.push({ field: f.key, message: "必須です" });
      continue;
    }
    if (f.type === "number") {
      if (typeof v !== "number" || !Number.isInteger(v)) errors.push({ field: f.key, message: "整数で指定してください" });
      else if (f.min !== undefined && v < f.min) errors.push({ field: f.key, message: `${f.min} 以上で指定してください` });
    } else if (f.maxLength && length(String(v)) > f.maxLength) {
      errors.push({ field: f.key, message: `${f.maxLength} 文字以内で指定してください` });
    }
  }
  return errors;
}

const isValues = (v: unknown): v is Record<string, FieldValue> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => x === null || typeof x === "string" || typeof x === "number");

export function createHandlers(store: MockStore = createMockStore(), base: string = DEFAULT_MOCK_BASE): HttpHandler[] {
  const now = () => new Date().toISOString();
  const id = () => ++store.nextId;
  const url = (path: string) => `${base}${path}`;

  const tableOf = (type: unknown) => (typeof type === "string" && isTableKey(type) ? { key: type, def: getTableDef(type)! } : null);
  const businessId = (key: TableKey, r: DataRecord) => String(r.values[getTableDef(key)!.businessIdKey ?? ""] ?? r.id);
  const audit = (table: TableKey, r: DataRecord, operation: AuditEntry["operation"], stagingId: number | null = null) =>
    store.audit.unshift({ id: id(), at: now(), actor: MOCK_OPERATOR, actorSub: "owner", table, primaryKey: businessId(table, r), operation, stagingId });

  /** 業務 ID の重複（論理削除済みは別扱いにしない） */
  function duplicate(key: TableKey, values: Record<string, FieldValue>, exceptId?: number): FieldMessage[] {
    const bk = getTableDef(key)!.businessIdKey;
    if (!bk || values[bk] === undefined || values[bk] === null) return [];
    const taken = store.rows[key].some((r) => r.id !== exceptId && r.values[bk] === values[bk]);
    return taken ? [{ field: bk, message: "既に使われている ID です" }] : [];
  }

  function insert(key: TableKey, values: Record<string, FieldValue>): DataRecord {
    const t = now();
    const record: DataRecord = { id: id(), values: { ...values }, createdAt: t, updatedAt: t, deletedAt: null };
    store.rows[key].push(record);
    return record;
  }

  return [
    http.get(url("/health"), () => {
      const ok = { status: "ok", responseMs: 24, checkedAt: now(), error: null };
      return HttpResponse.json({
        api: { ...ok, responseMs: 178 },
        db: ok,
        r2: { ...ok, responseMs: 96 },
        k8s: {
          ...ok,
          responseMs: 41,
          namespace: "mh-api",
          deployments: [{ name: "mh-api", desired: 2, ready: 2, status: "ok" }, { name: "mh-mcp", desired: 1, ready: 1, status: "ok" }],
          pods: [
            { name: "mh-api-6d9f7c8b5-x2kqp", app: "mh-api", phase: "Running", ready: "1/1", restarts: 0, startedAt: now(), status: "ok" },
            { name: "mh-mcp-5b7d6c4f9-q8wnd", app: "mh-mcp", phase: "Running", ready: "1/1", restarts: 1, startedAt: now(), status: "ok" },
          ],
        },
      });
    }),

    // ---- データ ----
    http.get(url("/data/:type"), ({ request, params }) => {
      const t = tableOf(params.type);
      if (!t) return notFound();
      const u = new URL(request.url);
      const includeDeleted = u.searchParams.get("includeDeleted") === "true";
      const q = (u.searchParams.get("q") ?? "").trim().toLowerCase();
      const filters = [...u.searchParams.entries()].filter(([k, v]) => k.startsWith("filter.") && v);
      let rows = store.rows[t.key].filter((r) => {
        if (!includeDeleted && r.deletedAt) return false;
        if (filters.some(([k, v]) => String(r.values[k.slice("filter.".length)]) !== v)) return false;
        return !q || Object.values(r.values).some((v) => v !== null && String(v).toLowerCase().includes(q));
      });
      const sort = u.searchParams.get("sort");
      if (sort) {
        const desc = sort.startsWith("-");
        const key = desc ? sort.slice(1) : sort;
        const val = (r: DataRecord) => (key === "id" ? r.id : String(r.values[key] ?? ""));
        rows = [...rows].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * (desc ? -1 : 1));
      }
      return HttpResponse.json(paginate(rows, u));
    }),
    http.get(url("/data/:type/:id"), ({ request, params }) => {
      const t = tableOf(params.type);
      const r = t ? store.rows[t.key].find((x) => x.id === Number(params.id)) : undefined;
      if (!r || (r.deletedAt && new URL(request.url).searchParams.get("includeDeleted") !== "true")) return notFound();
      return HttpResponse.json(r);
    }),
    http.post(url("/data/:type"), async ({ request, params }) => {
      const t = tableOf(params.type);
      if (!t) return notFound();
      const body = (await request.json().catch(() => null)) as { values?: unknown } | null;
      if (!body || !isValues(body.values)) return apiError(400, "bad_request", "invalid body");
      const errors = [...validateValues(t.def.fields, body.values, "create"), ...duplicate(t.key, body.values)];
      if (errors.length) return apiError(422, "validation_failed", "validation failed", errors);
      const record = insert(t.key, body.values);
      audit(t.key, record, "create");
      return HttpResponse.json(record, { status: 201 });
    }),
    http.put(url("/data/:type/:id"), async ({ request, params }) => {
      const t = tableOf(params.type);
      const r = t ? store.rows[t.key].find((x) => x.id === Number(params.id) && !x.deletedAt) : undefined;
      if (!t || !r) return notFound();
      const body = (await request.json().catch(() => null)) as { values?: unknown } | null;
      if (!body || !isValues(body.values)) return apiError(400, "bad_request", "invalid body");
      const errors = [...validateValues(t.def.fields, body.values, "update"), ...duplicate(t.key, body.values, r.id)];
      if (errors.length) return apiError(422, "validation_failed", "validation failed", errors);
      r.values = { ...r.values, ...body.values };
      r.updatedAt = now();
      audit(t.key, r, "update");
      return HttpResponse.json(r);
    }),
    http.delete(url("/data/:type/:id"), ({ params }) => {
      const t = tableOf(params.type);
      const r = t ? store.rows[t.key].find((x) => x.id === Number(params.id) && !x.deletedAt) : undefined;
      if (!t || !r) return notFound();
      r.deletedAt = now();
      audit(t.key, r, "delete");
      return new HttpResponse(null, { status: 204 });
    }),

    // ---- ステージング ----
    http.get(url("/staging"), ({ request }) => {
      const u = new URL(request.url);
      const status = u.searchParams.get("status");
      const resource = u.searchParams.get("resource");
      const jobId = u.searchParams.get("jobId");
      const rows = store.staging.filter((s) => (!status || s.status === status) && (!resource || s.resource === resource) && (!jobId || s.jobId === jobId));
      return HttpResponse.json(paginate(rows, u));
    }),
    http.get(url("/staging/:id"), ({ params }) => {
      const s = store.staging.find((x) => x.id === Number(params.id));
      return s ? HttpResponse.json(s) : notFound();
    }),
    http.post(url("/staging"), async ({ request }) => {
      const b = (await request.json().catch(() => null)) as Partial<StagingItem> | null;
      const def = b && typeof b.resource === "string" ? getTableDef(b.resource) : undefined;
      if (!b || !def || typeof b.jobId !== "string" || typeof b.extracted !== "object" || b.extracted === null) return apiError(400, "bad_request", "invalid body");
      const payload = b.extracted as Record<string, FieldValue>;
      const item: StagingItem = {
        id: id(), jobId: b.jobId, mediaId: b.mediaId ?? null, resource: def.key, operation: b.operation ?? "create", targetId: b.targetId ?? null,
        extracted: b.extracted, corrected: null, payload, validationErrors: validateValues(def.fields, payload, "create"), status: "pending",
        rejectReason: null, reviewedBy: null, reviewedAt: null, appliedId: null, createdAt: now(),
      };
      store.staging.unshift(item);
      return HttpResponse.json(item, { status: 201 });
    }),
    http.post(url("/staging/:id/approve"), ({ params }) => {
      const s = store.staging.find((x) => x.id === Number(params.id));
      if (!s) return notFound();
      if (s.status !== "pending") return apiError(409, "conflict", "already decided");
      const t = tableOf(s.resource);
      if (!t) return apiError(422, "validation_failed", "unknown resource");
      const values = s.payload as Record<string, FieldValue>;
      const errors = [...validateValues(t.def.fields, values, "create"), ...(s.operation === "create" ? duplicate(t.key, values) : [])];
      if (errors.length) {
        s.validationErrors = errors;
        return apiError(422, "validation_failed", "validation failed", errors);
      }
      let record: DataRecord | undefined;
      if (s.operation === "update" && s.targetId !== null) {
        record = store.rows[t.key].find((r) => r.id === s.targetId);
        if (!record) return notFound();
        record.values = { ...record.values, ...values };
        record.updatedAt = now();
      } else {
        record = insert(t.key, values);
      }
      audit(t.key, record, s.operation === "update" ? "update" : "create", s.id);
      Object.assign(s, { status: "registered", reviewedBy: MOCK_OPERATOR, reviewedAt: now(), appliedId: record.id, validationErrors: [] });
      return HttpResponse.json(s);
    }),
    http.post(url("/staging/:id/reject"), async ({ request, params }) => {
      const s = store.staging.find((x) => x.id === Number(params.id));
      if (!s) return notFound();
      if (s.status !== "pending") return apiError(409, "conflict", "already decided");
      const b = (await request.json().catch(() => ({}))) as { reason?: unknown };
      Object.assign(s, { status: "rejected", reviewedBy: MOCK_OPERATOR, reviewedAt: now(), rejectReason: typeof b.reason === "string" && b.reason ? b.reason : null });
      return HttpResponse.json(s);
    }),

    // ---- 監査ログ ----
    http.get(url("/audit"), ({ request }) => {
      const u = new URL(request.url);
      const table = u.searchParams.get("table");
      const operation = u.searchParams.get("operation");
      const actor = u.searchParams.get("actor");
      const rows = store.audit.filter((a) => (!table || a.table === table) && (!operation || a.operation === operation) && (!actor || a.actor === actor || a.actorSub === actor));
      return HttpResponse.json(paginate(rows, u));
    }),

    // ---- 素材 ----
    http.post(url("/media/upload-url"), async ({ request }) => {
      const b = (await request.json().catch(() => null)) as { kind?: "image" | "video"; filename?: string; contentType?: string; size?: number } | null;
      if (!b || (b.kind !== "image" && b.kind !== "video") || !b.filename || !b.contentType || !Number.isInteger(b.size)) return apiError(400, "bad_request", "invalid body");
      const mediaId = id();
      const media = { id: mediaId, kind: b.kind, key: `uploads/mock/${mediaId}/${b.filename}`, filename: b.filename, contentType: b.contentType, size: b.size as number, createdAt: now() };
      store.media.set(mediaId, media);
      return HttpResponse.json({ media, url: `${MOCK_UPLOAD_ORIGIN}/${media.key}`, method: "PUT", headers: { "Content-Type": b.contentType }, expiresAt: new Date(Date.now() + 300_000).toISOString() }, { status: 201 });
    }),
    http.get(url("/media/:id/url"), ({ params }) => {
      const media = store.media.get(Number(params.id)) ?? { id: Number(params.id), kind: "image" as const, key: `uploads/mock/${params.id}/sample.svg`, filename: "sample.svg", contentType: "image/svg+xml", size: 1024, createdAt: now() };
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="100%" height="100%" fill="#d8d3c8"/><text x="50%" y="50%" text-anchor="middle" font-size="24" fill="#555">MSW mock media #${media.id}</text></svg>`;
      return HttpResponse.json({ media, url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, expiresAt: new Date(Date.now() + 300_000).toISOString() });
    }),
    // ブラウザが署名付き URL へ直接 PUT する先（R2 の代わり）
    http.put(`${MOCK_UPLOAD_ORIGIN}/*`, () => new HttpResponse(null, { status: 200 })),
  ];
}

