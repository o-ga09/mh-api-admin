import type { z } from "zod";
import { ApiError, ApiNetworkError, ApiResponseError } from "./errors.ts";
import {
  ApiErrorBody,
  ApproveBatchSchema,
  AuditPageSchema,
  ClassificationSchema,
  ExtractionJobPageSchema,
  ExtractionJobSchema,
  HealthSchema,
  ImportResultSchema,
  MediaPageSchema,
  RecordPageSchema,
  RecordSchema,
  StagingItemSchema,
  StagingPageSchema,
  UploadUrlSchema,
  ViewUrlSchema,
} from "./schemas.ts";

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

export interface ApproveBatchInput {
  jobId: string;
  /** この id より後の候補から処理する（前回の応答の lastId） */
  afterId?: number;
  limit?: number;
}

export interface ListJobsParams {
  /** 画面向けの状態。extracted / registered / rejected は候補の状態から導いた値 */
  status?: "uploaded" | "extracting" | "extracted" | "failed" | "registered" | "rejected";
  resource?: string;
  mediaId?: number;
  page?: number;
  pageSize?: number;
}

export interface ListMediaParams {
  kind?: "image" | "video";
  page?: number;
  pageSize?: number;
}

export interface CreateJobInput {
  mediaId: number;
  resource: string;
  note?: string;
}

export interface ClassifyFrameInput {
  contentType: string;
  /** base64 エンコード済みの画像データ */
  data: string;
}

export interface ClassifyMediaInput {
  frames: ClassifyFrameInput[];
  filename?: string;
}

export interface UploadUrlInput {
  kind: "image" | "video";
  filename: string;
  contentType: string;
  size: number;
}

export interface AdminApiClientOptions {
  /**
   * 管理 API の入口。既定はブラウザと同じオリジンの `/api/proxy`（Next.js の Route Handler。ログイン中の操作者を検証し、署名を付けて Go の `/api/admin/**` へ中継する）。
   * 署名シークレットはブラウザに渡さないので、ブラウザから署名付きの API を直接呼ぶことはできない。
   */
  baseUrl?: string;
  /** テストや MSW 以外の差し替え用 */
  fetch?: typeof fetch;
  /** 応答を待つ上限（ミリ秒）。既定 15 秒 */
  timeoutMs?: number;
}

export const DEFAULT_BASE_URL = "/api/proxy";
const DEFAULT_TIMEOUT_MS = 15_000;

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

const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/**
 * 管理 API の型付きクライアント（fetch）。応答は zod で検証し、形が違えば ApiResponseError、HTTP エラーは ApiError、接続失敗は ApiNetworkError にする。
 * 画面からは直接ではなく、TanStack Query のフック（lib/queries）経由で使う。
 */
export class AdminApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly timeoutMs: number;

  constructor({ baseUrl = DEFAULT_BASE_URL, fetch: fetchImpl, timeoutMs = DEFAULT_TIMEOUT_MS }: AdminApiClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.fetchImpl = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  // ---- ヘルス ----
  getHealth() {
    return this.request("GET /health", HealthSchema, "/health");
  }

  // ---- データ ----
  listData(type: string, p: ListDataParams = {}) {
    const filters = Object.fromEntries(Object.entries(p.filters ?? {}).filter(([, v]) => v !== "").map(([k, v]) => [`filter.${k}`, v]));
    return this.request(`GET /data/${type}`, RecordPageSchema, `/data/${seg(type)}${query({ q: p.q, includeDeleted: p.includeDeleted, sort: p.sort, page: p.page, pageSize: p.pageSize, ...filters })}`);
  }
  getData(type: string, id: number, includeDeleted = false) {
    return this.request(`GET /data/${type}/${id}`, RecordSchema, `/data/${seg(type)}/${seg(id)}${query({ includeDeleted })}`);
  }
  createData(type: string, values: Values) {
    return this.request(`POST /data/${type}`, RecordSchema, `/data/${seg(type)}`, jsonInit("POST", { values }));
  }
  updateData(type: string, id: number, values: Values) {
    return this.request(`PUT /data/${type}/${id}`, RecordSchema, `/data/${seg(type)}/${seg(id)}`, jsonInit("PUT", { values }));
  }
  deleteData(type: string, id: number) {
    return this.requestNoContent(`/data/${seg(type)}/${seg(id)}`, { method: "DELETE" });
  }

  // ---- ステージング（抽出結果の候補） ----
  listStaging(p: ListStagingParams = {}) {
    return this.request("GET /staging", StagingPageSchema, `/staging${query({ ...p })}`);
  }
  getStaging(id: number) {
    return this.request(`GET /staging/${id}`, StagingItemSchema, `/staging/${seg(id)}`);
  }
  createStaging(input: CreateStagingInput) {
    return this.request("POST /staging", StagingItemSchema, "/staging", jsonInit("POST", input));
  }
  /** 修正後データを保存する。null で修正を取り消す（検証は API が修正後の値で行い直す） */
  saveCorrected(id: number, corrected: Record<string, unknown> | null) {
    return this.request(`PUT /staging/${id}/corrected`, StagingItemSchema, `/staging/${seg(id)}/corrected`, jsonInit("PUT", { corrected }));
  }
  approveStaging(id: number) {
    return this.request(`POST /staging/${id}/approve`, StagingItemSchema, `/staging/${seg(id)}/approve`, { method: "POST" });
  }
  rejectStaging(id: number, reason?: string) {
    return this.request(`POST /staging/${id}/reject`, StagingItemSchema, `/staging/${seg(id)}/reject`, jsonInit("POST", reason ? { reason } : {}));
  }

  /** ジョブの承認待ちを、afterId より後から最大 limit 件まとめて承認する。hasMore が偽になるまで、lastId を afterId に渡して繰り返す */
  approveStagingBatch(input: ApproveBatchInput) {
    return this.request("POST /staging/approve-batch", ApproveBatchSchema, "/staging/approve-batch", jsonInit("POST", input));
  }

  // ---- CSV 取り込み ----
  /** CSV の行をステージングへ pending で登録する（本番には入らない） */
  importCsv(resource: string, csv: string) {
    return this.request("POST /import/csv", ImportResultSchema, "/import/csv", jsonInit("POST", { resource, csv }));
  }

  // ---- 監査ログ ----
  listAudit(p: ListAuditParams = {}) {
    return this.request("GET /audit", AuditPageSchema, `/audit${query({ ...p })}`);
  }

  // ---- 抽出ジョブ（Vertex AI） ----
  classifyMedia(input: ClassifyMediaInput) {
    return this.request("POST /extraction/classify", ClassificationSchema, "/extraction/classify", jsonInit("POST", input));
  }
  listJobs(p: ListJobsParams = {}) {
    return this.request("GET /extraction/jobs", ExtractionJobPageSchema, `/extraction/jobs${query({ ...p })}`);
  }
  getJob(id: number) {
    return this.request(`GET /extraction/jobs/${id}`, ExtractionJobSchema, `/extraction/jobs/${seg(id)}`);
  }
  createJob(input: CreateJobInput) {
    return this.request("POST /extraction/jobs", ExtractionJobSchema, "/extraction/jobs", jsonInit("POST", input));
  }
  retryJob(id: number) {
    return this.request(`POST /extraction/jobs/${id}/retry`, ExtractionJobSchema, `/extraction/jobs/${seg(id)}/retry`, { method: "POST" });
  }
  cancelJob(id: number) {
    return this.request(`POST /extraction/jobs/${id}/cancel`, ExtractionJobSchema, `/extraction/jobs/${seg(id)}/cancel`, { method: "POST" });
  }

  // ---- 素材（R2 の署名付き URL） ----
  listMedia(p: ListMediaParams = {}) {
    return this.request("GET /media", MediaPageSchema, `/media${query({ ...p })}`);
  }
  issueUploadUrl(input: UploadUrlInput) {
    return this.request("POST /media/upload-url", UploadUrlSchema, "/media/upload-url", jsonInit("POST", input));
  }
  issueViewUrl(id: number) {
    return this.request(`GET /media/${id}/url`, ViewUrlSchema, `/media/${seg(id)}/url`);
  }

  // ---- 内部 ----
  private async send(path: string, init: RequestInit = {}): Promise<Response> {
    const doFetch = this.fetchImpl ?? globalThis.fetch.bind(globalThis);
    try {
      return await doFetch(this.baseUrl + path, { ...init, credentials: "same-origin", cache: "no-store", signal: init.signal ?? AbortSignal.timeout(this.timeoutMs) });
    } catch (e) {
      throw new ApiNetworkError(e instanceof Error ? e.message : String(e));
    }
  }

  private async fail(res: Response): Promise<never> {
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

  private async request<S extends z.ZodType>(what: string, schema: S, path: string, init?: RequestInit): Promise<z.infer<S>> {
    const res = await this.send(path, init);
    if (!res.ok) return this.fail(res);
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

  private async requestNoContent(path: string, init: RequestInit): Promise<void> {
    const res = await this.send(path, init);
    if (!res.ok) return this.fail(res);
  }
}
