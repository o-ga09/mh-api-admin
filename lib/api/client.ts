import type { z } from "zod";
import { ApiError, ApiResponseError } from "./errors.ts";
import {
  ApiErrorBody,
  AuditPageSchema,
  HealthSchema,
  RecordPageSchema,
  RecordSchema,
  StagingItemSchema,
  StagingPageSchema,
  UploadUrlSchema,
  ViewUrlSchema,
} from "./schemas.ts";

/** 署名付きで管理 API を呼ぶ関数（本番は signedFetch。テストは fetch のモックを差した signedRequest） */
export type Transport = (path: string, init?: RequestInit) => Promise<Response>;

export type Values = Record<string, string | number | null>;

export interface ListDataParams {
  q?: string;
  includeDeleted?: boolean;
  /** 項目の完全一致（キー = API 上の項目名） */
  filters?: Record<string, string>;
  /** 先頭 `-` で降順 */
  sort?: string;
  page?: number;
  pageSize?: number;
}

export interface ListStagingParams {
  status?: "pending" | "registered" | "rejected";
  resource?: string;
  jobId?: string;
  page?: number;
  pageSize?: number;
}

export interface ListAuditParams {
  table?: string;
  operation?: "create" | "update" | "delete";
  actor?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface CreateStagingInput {
  jobId: string;
  resource: string;
  operation?: "create" | "update";
  targetId?: number;
  mediaId?: number | null;
  extracted: Record<string, unknown>;
}

export interface UploadUrlInput {
  kind: "image" | "video";
  filename: string;
  contentType: string;
  size: number;
}

/** クエリ文字列を作る。undefined / 空文字 / false は付けない（API の既定値に任せる） */
export function query(params: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === "" || v === false) continue;
    qs.set(k, String(v));
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

const seg = (v: string | number) => encodeURIComponent(String(v));

/** 管理 API の型付きクライアント。応答は zod で検証し、形が違えば ApiResponseError、HTTP エラーは ApiError にする */
export function createAdminApi(transport: Transport) {
  async function fail(res: Response): Promise<never> {
    const requestId = res.headers.get("X-Request-Id") ?? undefined;
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    const parsed = ApiErrorBody.safeParse(body);
    if (parsed.success) {
      const { code, message, fields } = parsed.data.error;
      throw new ApiError({ status: res.status, code, message, fields: fields ?? [], requestId });
    }
    // 統一エラー形式でない失敗（Next.js 自身の 404 / 500、プロキシの 502 など）
    throw new ApiError({ status: res.status, code: res.status >= 500 ? "internal" : "bad_request", message: res.statusText || `HTTP ${res.status}`, requestId });
  }

  async function call<S extends z.ZodType>(what: string, schema: S, path: string, init?: RequestInit): Promise<z.infer<S>> {
    const res = await transport(path, init);
    if (!res.ok) return fail(res);
    let body: unknown;
    try {
      body = await res.json();
    } catch {
      throw new ApiResponseError(what, "応答が JSON ではありません");
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new ApiResponseError(what, `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    }
    return parsed.data;
  }

  async function callNoContent(path: string, init: RequestInit): Promise<void> {
    const res = await transport(path, init);
    if (!res.ok) return fail(res);
  }

  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  return {
    getHealth: () => call("GET /health", HealthSchema, "/api/admin/health"),

    listData(type: string, p: ListDataParams = {}) {
      const filters = Object.fromEntries(Object.entries(p.filters ?? {}).filter(([, v]) => v !== "").map(([k, v]) => [`filter.${k}`, v]));
      return call(`GET /data/${type}`, RecordPageSchema, `/api/admin/data/${seg(type)}${query({ q: p.q, includeDeleted: p.includeDeleted, sort: p.sort, page: p.page, pageSize: p.pageSize, ...filters })}`);
    },
    getData: (type: string, id: number, includeDeleted = false) =>
      call(`GET /data/${type}/${id}`, RecordSchema, `/api/admin/data/${seg(type)}/${seg(id)}${query({ includeDeleted })}`),
    createData: (type: string, values: Values) => call(`POST /data/${type}`, RecordSchema, `/api/admin/data/${seg(type)}`, json("POST", { values })),
    updateData: (type: string, id: number, values: Values) => call(`PUT /data/${type}/${id}`, RecordSchema, `/api/admin/data/${seg(type)}/${seg(id)}`, json("PUT", { values })),
    deleteData: (type: string, id: number) => callNoContent(`/api/admin/data/${seg(type)}/${seg(id)}`, { method: "DELETE" }),

    listStaging: (p: ListStagingParams = {}) => call("GET /staging", StagingPageSchema, `/api/admin/staging${query({ ...p })}`),
    getStaging: (id: number) => call(`GET /staging/${id}`, StagingItemSchema, `/api/admin/staging/${seg(id)}`),
    createStaging: (input: CreateStagingInput) => call("POST /staging", StagingItemSchema, "/api/admin/staging", json("POST", input)),
    approveStaging: (id: number) => call(`POST /staging/${id}/approve`, StagingItemSchema, `/api/admin/staging/${seg(id)}/approve`, { method: "POST" }),
    rejectStaging: (id: number, reason?: string) =>
      call(`POST /staging/${id}/reject`, StagingItemSchema, `/api/admin/staging/${seg(id)}/reject`, json("POST", reason ? { reason } : {})),

    listAudit: (p: ListAuditParams = {}) => call("GET /audit", AuditPageSchema, `/api/admin/audit${query({ ...p })}`),

    issueUploadUrl: (input: UploadUrlInput) => call("POST /media/upload-url", UploadUrlSchema, "/api/admin/media/upload-url", json("POST", input)),
    issueViewUrl: (id: number) => call(`GET /media/${id}/url`, ViewUrlSchema, `/api/admin/media/${seg(id)}/url`),
  };
}

export type AdminApi = ReturnType<typeof createAdminApi>;
