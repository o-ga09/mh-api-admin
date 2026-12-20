import { http, HttpResponse, type HttpHandler } from "msw";
import { getTableDef, isTableKey, TABLES } from "../lib/domain/schema.ts";
import type { AuditEntry, DataRecord, ExtractionJob, FieldDef, FieldMessage, FieldValue, MediaInfo, StagingItem, TableKey } from "../lib/domain/types.ts";
import { parseCsv } from "./csv.ts";
import { AUDIT, JOBS, MEDIA, STAGING, getTableRows } from "./db.ts";

// 管理 API（docs/api/openapi.yaml）の MSW ハンドラ。画面の API クライアントが呼ぶ `{BASE}/**`（既定 /api/proxy/**）を、メモリ上のデータで返す。
// 作成・更新・削除・承認・却下はこのメモリに反映される（ページを読み込み直すと初期データに戻る）。API の検証は簡略版（必須・文字数・整数・業務 ID の重複）。

/** 既定のベース（ブラウザと同じオリジンの /api/proxy）。node のテストでは絶対 URL のベースを渡す */
export const DEFAULT_MOCK_BASE = "*/api/proxy";
/** SSE のモックが、項目を 1 つ流す間隔（ミリ秒） */
export const MOCK_STREAM_DELAY_MS = 300;
export const MOCK_OPERATOR = "owner@example.com";
/** アップロード用の署名付き URL のホスト（実在しない。ブラウザからの PUT も MSW が受ける） */
export const MOCK_UPLOAD_ORIGIN = "https://r2.mock.invalid";

export interface MockStore {
  rows: Record<TableKey, DataRecord[]>;
  staging: StagingItem[];
  audit: AuditEntry[];
  media: Map<number, MediaInfo>;
  jobs: ExtractionJob[];
  /** 画面から作ったジョブの進み具合（読み取った回数）。初期データのジョブは進めない */
  simulated: Map<number, { reads: number; fail: boolean }>;
  nextId: number;
}

export function createMockStore(): MockStore {
  return {
    rows: Object.fromEntries(TABLES.map((t) => [t.key, structuredClone(getTableRows(t.key))])) as Record<TableKey, DataRecord[]>,
    staging: structuredClone(STAGING),
    audit: structuredClone(AUDIT),
    media: new Map(MEDIA.map((m) => [m.id, structuredClone(m)])),
    jobs: structuredClone(JOBS),
    simulated: new Map(),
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

/** 抽出の代わりに返す候補（必須項目を埋めたもの）。blank を指定すると名前を空にして、検証エラー（修正の保存で直せる）にする */
function sampleCandidate(def: { key: TableKey; label: string; fields: readonly FieldDef[]; nameKey: string }, n: number, blank: boolean): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const f of def.fields) {
    if (!f.required && f.key !== def.nameKey) continue;
    if (f.type === "number") out[f.key] = Math.max(f.min ?? 0, 1);
    else if (f.digits) out[f.key] = String(n);
    else out[f.key] = `mock-${f.key}-${n}`.slice(0, f.maxLength ?? 255);
  }
  out[def.nameKey] = blank ? "" : `モックの${def.label} ${n}`.slice(0, def.fields.find((f) => f.key === def.nameKey)?.maxLength ?? 255);
  return out;
}

const isValues = (v: unknown): v is Record<string, FieldValue> =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => x === null || typeof x === "string" || typeof x === "number");

export function createHandlers(store: MockStore = createMockStore(), base: string = DEFAULT_MOCK_BASE, opts: { streamDelayMs?: number } = {}): HttpHandler[] {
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

  /** 候補を承認して本番へ反映する。できなければ API が返すエラー（なければ null = 承認した） */
  function approveItem(s: StagingItem): { status: number; code: string; message: string; fields?: FieldMessage[] } | null {
    if (s.status !== "pending") return { status: 409, code: "conflict", message: "already decided" };
    const t = tableOf(s.resource);
    if (!t) return { status: 422, code: "validation_failed", message: "unknown resource" };
    const values = s.payload as Record<string, FieldValue>;
    const errors = [...validateValues(t.def.fields, values, "create"), ...(s.operation === "create" ? duplicate(t.key, values) : [])];
    if (errors.length) {
      s.validationErrors = errors;
      return { status: 422, code: "validation_failed", message: "validation failed", fields: errors };
    }
    let record: DataRecord | undefined;
    if (s.operation === "update" && s.targetId !== null) {
      record = store.rows[t.key].find((r) => r.id === s.targetId);
      if (!record) return { status: 404, code: "not_found", message: "not found" };
      record.values = { ...record.values, ...values };
      record.updatedAt = now();
    } else {
      record = insert(t.key, values);
    }
    audit(t.key, record, s.operation === "update" ? "update" : "create", s.id);
    Object.assign(s, { status: "registered", reviewedBy: MOCK_OPERATOR, reviewedAt: now(), appliedId: record.id, validationErrors: [] });
    return null;
  }

  /** 画面から作ったジョブを 1 段進める（待機 → 抽出中 → レビュー待ち。note に fail を含めると 1 回目は失敗）。初期データのジョブは動かさない */
  function advance(job: ExtractionJob) {
    const sim = store.simulated.get(job.id);
    if (!sim) return;
    sim.reads += 1;
    if (job.status === "uploaded" && sim.reads >= 1) {
      Object.assign(job, { status: "extracting", attempts: job.attempts + 1, startedAt: now() });
    } else if (job.status === "extracting" && sim.reads >= 2) {
      if (sim.fail) {
        sim.fail = false;
        Object.assign(job, { status: "failed", failureReason: "Vertex AI のクォータ超過（429）です。時間をおいて再試行してください（モック）", finishedAt: now() });
        return;
      }
      const def = getTableDef(job.resource)!;
      const items = [sampleCandidate(def, 1, false), sampleCandidate(def, 2, true)];
      for (const payload of items) {
        store.staging.unshift({
          id: id(), jobId: String(job.id), mediaId: job.mediaId, resource: def.key, operation: "create", targetId: null, extracted: payload, corrected: null, payload,
          validationErrors: validateValues(def.fields, payload, "create"), status: "pending", rejectReason: null, reviewedBy: null, reviewedAt: null, appliedId: null, createdAt: now(),
        });
      }
      Object.assign(job, { status: "extracted", candidates: items.length, inputTokens: 1_500, outputTokens: 200, finishedAt: now() });
    }
  }

  /** 承認・却下の結果を反映した、画面向けのジョブ（API と同じ導出） */
  function jobView(job: ExtractionJob): ExtractionJob {
    const mine = store.staging.filter((s) => s.jobId === String(job.id));
    if (mine.length === 0 || job.status !== "extracted") return { ...job, media: store.media.get(job.mediaId) ?? job.media };
    const review = { pending: mine.filter((s) => s.status === "pending").length, registered: mine.filter((s) => s.status === "registered").length, rejected: mine.filter((s) => s.status === "rejected").length };
    const status = review.pending > 0 ? "extracted" : review.registered > 0 ? "registered" : "rejected";
    return { ...job, status, review, candidates: Math.max(job.candidates, mine.length), media: store.media.get(job.mediaId) ?? job.media };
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
    http.put(url("/staging/:id/corrected"), async ({ request, params }) => {
      const s = store.staging.find((x) => x.id === Number(params.id));
      if (!s) return notFound();
      const b = (await request.json().catch(() => null)) as { corrected?: unknown } | null;
      if (!b || !("corrected" in b)) return apiError(422, "validation_failed", "入力に誤りがあります", [{ field: "corrected", message: "必須です" }]);
      if (b.corrected !== null && !isValues(b.corrected)) return apiError(422, "validation_failed", "入力に誤りがあります", [{ field: "corrected", message: "JSON オブジェクトで指定してください" }]);
      if (s.status !== "pending") return apiError(409, "conflict", "conflict: status is " + s.status);
      const def = getTableDef(s.resource);
      s.corrected = b.corrected as Record<string, FieldValue> | null;
      s.payload = s.corrected ?? s.extracted;
      s.validationErrors = def ? validateValues(def.fields, s.payload as Record<string, FieldValue>, s.operation === "update" ? "update" : "create") : [];
      return HttpResponse.json(s);
    }),
    http.post(url("/staging/:id/approve"), ({ params }) => {
      const s = store.staging.find((x) => x.id === Number(params.id));
      if (!s) return notFound();
      const failure = approveItem(s);
      return failure ? apiError(failure.status, failure.code, failure.message, failure.fields) : HttpResponse.json(s);
    }),
    http.post(url("/staging/approve-batch"), async ({ request }) => {
      const b = (await request.json().catch(() => null)) as { jobId?: unknown; afterId?: unknown; limit?: unknown } | null;
      if (!b || typeof b.jobId !== "string" || b.jobId === "") return apiError(422, "validation_failed", "validation failed", [{ field: "jobId", message: "必須です" }]);
      const afterId = typeof b.afterId === "number" ? b.afterId : 0;
      const limit = typeof b.limit === "number" && b.limit > 0 ? Math.min(b.limit, 500) : 200;
      const pending = store.staging.filter((s) => s.jobId === b.jobId && s.status === "pending" && s.id > afterId).sort((x, y) => x.id - y.id);
      const chunk = pending.slice(0, limit);
      const failed: { id: number; message: string }[] = [];
      let approved = 0;
      for (const s of chunk) {
        const failure = approveItem(s);
        if (!failure) approved++;
        else failed.push({ id: s.id, message: failure.fields?.map((f) => `${f.field}: ${f.message}`).join(" / ") || failure.message });
      }
      return HttpResponse.json({ approved, failed: failed.slice(0, 50), failedCount: failed.length, lastId: chunk.at(-1)?.id ?? 0, hasMore: pending.length > limit });
    }),
    http.post(url("/import/csv"), async ({ request }) => {
      const b = (await request.json().catch(() => null)) as { resource?: unknown; csv?: unknown } | null;
      const t = tableOf(b?.resource);
      if (!b || !t) return apiError(400, "bad_request", "unknown resource");
      if (typeof b.csv !== "string" || b.csv === "") return apiError(422, "validation_failed", "validation failed", [{ field: "csv", message: "必須です" }]);
      const [header, ...lines] = parseCsv(b.csv);
      if (!header) return apiError(422, "validation_failed", "validation failed", [{ field: "csv", message: "ヘッダ行がありません" }]);
      const cols = header.map((h) => t.def.fields.find((f) => f.key === h.trim()));
      const unknown = header.filter((_, i) => !cols[i]);
      if (unknown.length) return apiError(422, "validation_failed", "validation failed", unknown.map((h) => ({ field: h, message: `「${t.def.label}」にない列です` })));
      if (lines.length === 0) return apiError(422, "validation_failed", "validation failed", [{ field: "csv", message: "データ行がありません" }]);
      const jobId = `csv-${t.key}-${now().replace(/\D/g, "").slice(0, 14)}`;
      let submitted = 0;
      let skipped = 0;
      let updated = 0;
      const bk = t.def.businessIdKey;
      for (const line of lines) {
        const payload: Record<string, FieldValue> = {};
        line.forEach((cell, i) => {
          const f = cols[i];
          if (!f || cell === "") return;
          payload[f.key] = f.type === "number" ? Number(cell) : cell;
        });
        // 業務 ID が本番にあれば、値が違う項目だけを更新の候補にする。同じ内容なら登録しない
        const existing = bk && payload[bk] !== undefined ? store.rows[t.key].find((r) => r.values[bk] === payload[bk]) : undefined;
        let operation: "create" | "update" = "create";
        let targetId: number | null = null;
        let body = payload;
        if (existing) {
          const changed = Object.entries(payload).filter(([k, v]) => k !== bk && existing.values[k] !== v);
          if (changed.length === 0) {
            skipped++;
            continue;
          }
          operation = "update";
          targetId = existing.id;
          body = { [bk!]: payload[bk!]!, ...Object.fromEntries(changed) };
          updated++;
        }
        store.staging.unshift({
          id: id(), jobId, mediaId: null, resource: t.key, operation, targetId, extracted: body, corrected: null, payload: body,
          validationErrors: validateValues(t.def.fields, body, operation), status: "pending", rejectReason: null, reviewedBy: null, reviewedAt: null, appliedId: null, createdAt: now(),
        });
        submitted++;
      }
      return HttpResponse.json({ jobId, resource: t.key, total: lines.length, submitted, updated, skipped }, { status: 201 });
    }),
    http.post(url("/staging/:id/reject"), async ({ request, params }) => {
      const s = store.staging.find((x) => x.id === Number(params.id));
      if (!s) return notFound();
      if (s.status !== "pending") return apiError(409, "conflict", "already decided");
      const b = (await request.json().catch(() => ({}))) as { reason?: unknown };
      Object.assign(s, { status: "rejected", reviewedBy: MOCK_OPERATOR, reviewedAt: now(), rejectReason: typeof b.reason === "string" && b.reason ? b.reason : null });
      return HttpResponse.json(s);
    }),

    // ---- 抽出ジョブ（Vertex AI の代わりに、画面から作ったジョブを少しずつ進める） ----
    http.post(url("/extraction/classify"), async ({ request }) => {
      const b = (await request.json().catch(() => null)) as { frames?: unknown; filename?: unknown } | null;
      if (!b || !Array.isArray(b.frames) || b.frames.length === 0 || b.frames.length > 3) {
        return apiError(422, "validation_failed", "入力に誤りがあります", [{ field: "frames", message: "代表フレームは 1〜3 枚で指定してください" }]);
      }
      const name = typeof b.filename === "string" ? b.filename.toLowerCase() : "";
      const guess: TableKey = name.includes("weapon") || name.includes("武器")
        ? "weapon"
        : name.includes("monster") || name.includes("モンスター")
          ? "monster"
          : name.includes("skill") || name.includes("スキル")
            ? "skill"
            : name.includes("item") || name.includes("アイテム")
              ? "item"
              : "armor";
      const def = getTableDef(guess)!;
      return HttpResponse.json({
        resource: def.key,
        confidence: "high",
        reason: `${def.label}の詳細画面と判定しました（モック）`,
      });
    }),
    http.get(url("/extraction/jobs"), ({ request }) => {
      const u = new URL(request.url);
      store.jobs.forEach(advance);
      const status = u.searchParams.get("status");
      const resource = u.searchParams.get("resource");
      const mediaId = u.searchParams.get("mediaId");
      const rows = store.jobs.map(jobView).filter((j) => (!status || j.status === status) && (!resource || j.resource === resource) && (!mediaId || j.mediaId === Number(mediaId))).sort((a, b) => b.id - a.id);
      return HttpResponse.json(paginate(rows, u));
    }),
    http.post(url("/extraction/jobs"), async ({ request }) => {
      const b = (await request.json().catch(() => null)) as { mediaId?: unknown; resource?: unknown; note?: unknown } | null;
      if (!b || !Number.isInteger(b.mediaId) || typeof b.resource !== "string") return apiError(400, "bad_request", "invalid request");
      const def = getTableDef(b.resource);
      const media = store.media.get(b.mediaId as number);
      if (!def) return apiError(422, "validation_failed", "入力に誤りがあります", [{ field: "resource", message: "未知のデータ種別です" }]);
      if (!media) return apiError(422, "validation_failed", "入力に誤りがあります", [{ field: "mediaId", message: "存在しない素材です" }]);
      const note = typeof b.note === "string" && b.note ? b.note : null;
      const job: ExtractionJob = {
        id: id(), mediaId: media.id, media, resource: def.key, note, status: "uploaded", model: "gemini-4-hydrogen", attempts: 0, failureReason: null, candidates: 0,
        review: { pending: 0, registered: 0, rejected: 0 }, inputTokens: null, outputTokens: null, createdBy: MOCK_OPERATOR, createdAt: now(), startedAt: null, finishedAt: null,
      };
      store.jobs.unshift(job);
      store.simulated.set(job.id, { reads: 0, fail: Boolean(note?.includes("fail")) });
      return HttpResponse.json(jobView(job), { status: 201 });
    }),
    http.get(url("/extraction/jobs/:id"), ({ params }) => {
      const job = store.jobs.find((j) => j.id === Number(params.id));
      if (!job) return notFound();
      advance(job);
      return HttpResponse.json(jobView(job));
    }),
    // 抽出の途中状態（SSE）。本物のワーカーの代わりに、候補の項目を 1 つずつ流し、最後にジョブを完了（または失敗）させる。
    // MSW の sse() は EventSource が要る（node のテストにはない）ので、text/event-stream のストリームを普通の応答として返す
    http.get(url("/extraction/jobs/:id/events"), ({ params }) => {
      const job = store.jobs.find((j) => j.id === Number(params.id));
      if (!job) return notFound();
      const enc = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const send = (event: string, data: unknown) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
          const snapshot = (j: ExtractionJob, candidates: unknown[], progressSec: number | null) => ({
            status: j.status === "registered" || j.status === "rejected" ? "extracted" : j.status, attempts: j.attempts, progressSec, candidates, total: j.candidates, failureReason: j.failureReason,
          });
          if (!store.simulated.has(job.id)) {
            send(job.status === "failed" ? "failed" : job.status === "uploaded" || job.status === "extracting" ? "progress" : "done", snapshot(job, [], null));
            controller.close();
            return;
          }
          advance(job); // 待機 → 抽出中
          const def = getTableDef(job.resource)!;
          const cands = [sampleCandidate(def, 1, false), sampleCandidate(def, 2, false)];
          const shown: { fields: Record<string, FieldValue>; closed: boolean; sec: number; bbox: [number, number, number, number] }[] = [];
          const isFailed = () => job.status === "failed";
          for (const [ci, cand] of cands.entries()) {
            if (isFailed()) break;
            shown.push({ fields: {}, closed: false, sec: ci * 6.4 + 1.2, bbox: [80, 560, 920, 950] });
            send("progress", snapshot(job, structuredClone(shown), null));
            for (const f of def.fields) {
              if (cand[f.key] === undefined) continue;
              await new Promise((r) => setTimeout(r, opts.streamDelayMs ?? MOCK_STREAM_DELAY_MS));
              if (isFailed()) break;
              shown[ci]!.fields[f.key] = cand[f.key]!;
              send("progress", snapshot(job, structuredClone(shown), shown[ci]!.sec));
            }
            if (isFailed()) break;
            shown[ci]!.closed = true;
            if (ci === 0 && store.simulated.get(job.id)?.fail) break; // 失敗するジョブは、1 件目の途中で止まる
          }
          if (!isFailed()) advance(job); // 抽出中 → 抽出済み（または失敗）
          send(isFailed() ? "failed" : "done", snapshot(job, [], null));
          controller.close();
        },
      });
      return new HttpResponse(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
    }),
    http.post(url("/extraction/jobs/:id/retry"), ({ params }) => {
      const job = store.jobs.find((j) => j.id === Number(params.id));
      if (!job) return notFound();
      if (job.status !== "failed") return apiError(409, "conflict", `conflict: status is ${job.status}（再試行できるのは失敗したジョブだけです）`);
      Object.assign(job, { status: "uploaded", failureReason: null, finishedAt: null });
      store.simulated.set(job.id, { reads: 0, fail: false });
      return HttpResponse.json(jobView(job));
    }),
    http.post(url("/extraction/jobs/:id/cancel"), ({ params }) => {
      const job = store.jobs.find((j) => j.id === Number(params.id));
      if (!job) return notFound();
      if (job.status !== "uploaded" && job.status !== "extracting") {
        return apiError(409, "conflict", `conflict: status is ${job.status}（中止できるのは待機中・抽出中のジョブだけです）`);
      }
      Object.assign(job, { status: "failed", failureReason: "操作者により中止されました", finishedAt: now() });
      return HttpResponse.json(jobView(job));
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
    http.get(url("/media"), ({ request }) => {
      const u = new URL(request.url);
      const kind = u.searchParams.get("kind");
      if (kind && kind !== "image" && kind !== "video") return apiError(422, "validation_failed", "入力に誤りがあります", [{ field: "kind", message: "image または video を指定してください" }]);
      const rows = [...store.media.values()].filter((m) => !kind || m.kind === kind).sort((a, b) => b.id - a.id);
      return HttpResponse.json(paginate(rows, u));
    }),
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

