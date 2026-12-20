import { z } from "zod";

// docs/api/openapi.yaml の応答スキーマ。API の応答がこの形から外れたら ApiResponseError にする（画面が壊れた値を黙って使わない）。
// 必要な項目だけを検証し、知らない項目は無視する（API に項目が増えても壊れない）。

const time = z.string().nullish().transform((v) => v ?? null);
const fieldError = z.object({ field: z.string(), message: z.string() });

export const ApiErrorBody = z.object({ error: z.object({ code: z.string(), message: z.string(), fields: z.array(fieldError).nullish() }) });

/** 値は varchar（文字列）が大半で、armor の防御力・耐性と skill_level.level だけが整数 */
const Value = z.union([z.string(), z.number(), z.null()]);

export const RecordSchema = z.object({
  id: z.number().int(),
  values: z.record(z.string(), Value),
  createdAt: time,
  updatedAt: time,
  deletedAt: time,
});

const pageOf = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), total: z.number().int(), page: z.number().int(), pageSize: z.number().int() });

export const RecordPageSchema = pageOf(RecordSchema);

export const StagingStatusSchema = z.enum(["pending", "registered", "rejected"]);

const jsonObject = z.record(z.string(), z.unknown());

export const StagingItemSchema = z.object({
  id: z.number().int(),
  jobId: z.string(),
  mediaId: z.number().int().nullish().transform((v) => v ?? null),
  resource: z.string(),
  operation: z.enum(["create", "update"]),
  targetId: z.number().int().nullish().transform((v) => v ?? null),
  extracted: jsonObject,
  corrected: jsonObject.nullish().transform((v) => v ?? null),
  payload: jsonObject,
  validationErrors: z.array(fieldError).nullish().transform((v) => v ?? []),
  status: StagingStatusSchema,
  rejectReason: z.string().nullish().transform((v) => v ?? null),
  reviewedBy: z.string().nullish().transform((v) => v ?? null),
  reviewedAt: time,
  appliedId: z.number().int().nullish().transform((v) => v ?? null),
  createdAt: z.string(),
});

export const StagingPageSchema = pageOf(StagingItemSchema);

/** POST /import/csv の応答 */
export const ImportResultSchema = z.object({
  jobId: z.string(),
  resource: z.string(),
  total: z.number().int(),
  submitted: z.number().int(),
  updated: z.number().int().default(0),
  skipped: z.number().int(),
});

/** POST /staging/approve-batch の応答 */
export const ApproveBatchSchema = z.object({
  approved: z.number().int(),
  failed: z.array(z.object({ id: z.number().int(), message: z.string() })).nullish().transform((v) => v ?? []),
  failedCount: z.number().int(),
  lastId: z.number().int(),
  hasMore: z.boolean(),
});

export const AuditEntrySchema = z.object({
  id: z.number().int(),
  at: z.string(),
  actor: z.string(),
  actorSub: z.string().nullish().transform((v) => v ?? ""),
  table: z.string(),
  primaryKey: z.string(),
  operation: z.enum(["create", "update", "delete"]),
  stagingId: z.number().int().nullish().transform((v) => v ?? null),
});

export const AuditPageSchema = pageOf(AuditEntrySchema);

const checkOf = {
  status: z.enum(["ok", "error", "unconfigured", "unavailable"]),
  responseMs: z.number().nullish().transform((v) => v ?? null),
  checkedAt: z.string(),
  error: z.string().nullish().transform((v) => v ?? null),
};

export const HealthSchema = z.object({
  api: z.object(checkOf),
  db: z.object(checkOf),
  r2: z.object(checkOf),
  k8s: z.object({
    ...checkOf,
    namespace: z.string(),
    deployments: z.array(z.object({ name: z.string(), desired: z.number(), ready: z.number(), status: z.enum(["ok", "error"]), note: z.string().nullish().transform((v) => v ?? undefined) })),
    pods: z.array(
      z.object({
        name: z.string(),
        app: z.string().nullish().transform((v) => v ?? ""),
        phase: z.string(),
        ready: z.string(),
        restarts: z.number(),
        startedAt: z.string().nullish().transform((v) => v ?? null),
        status: z.enum(["ok", "error"]),
        note: z.string().nullish().transform((v) => v ?? undefined),
      }),
    ),
  }),
});

export const MediaSchema = z.object({
  id: z.number().int(),
  kind: z.enum(["image", "video"]),
  key: z.string(),
  filename: z.string(),
  contentType: z.string(),
  size: z.number(),
  createdAt: z.string(),
});

export const MediaPageSchema = pageOf(MediaSchema);

export const JobStatusSchema = z.enum(["uploaded", "extracting", "extracted", "failed", "registered", "rejected"]);

const nullable = <T extends z.ZodType>(t: T) => t.nullish().transform((v) => v ?? null);

export const ExtractionJobSchema = z.object({
  id: z.number().int(),
  mediaId: z.number().int(),
  media: nullable(MediaSchema),
  resource: z.string(),
  note: nullable(z.string()),
  status: JobStatusSchema,
  model: z.string(),
  attempts: z.number().int(),
  failureReason: nullable(z.string()),
  candidates: z.number().int(),
  review: z.object({ pending: z.number().int(), registered: z.number().int(), rejected: z.number().int() }),
  inputTokens: nullable(z.number()),
  outputTokens: nullable(z.number()),
  createdBy: z.string(),
  createdAt: z.string(),
  startedAt: time,
  finishedAt: time,
});

export const ExtractionJobPageSchema = pageOf(ExtractionJobSchema);

export const BBoxSchema = z.tuple([z.number(), z.number(), z.number(), z.number()]);

/** 抽出ジョブの SSE（`GET /extraction/jobs/{id}/events`）の data。変化があるたびにその時点の全状態が届く */
export const JobEventSchema = z.object({
  status: z.enum(["uploaded", "extracting", "extracted", "failed"]),
  attempts: z.number().int(),
  progressSec: nullable(z.number()),
  candidates: z.array(z.object({ fields: z.record(z.string(), z.unknown()), closed: z.boolean(), sec: nullable(z.number()), bbox: nullable(BBoxSchema) })),
  total: z.number().int(),
  failureReason: nullable(z.string()),
});
export type JobEvent = z.infer<typeof JobEventSchema>;

export const UploadUrlSchema = z.object({
  media: MediaSchema,
  url: z.string(),
  method: z.literal("PUT"),
  headers: z.record(z.string(), z.string()),
  expiresAt: z.string(),
});

export const ViewUrlSchema = z.object({ media: MediaSchema, url: z.string(), expiresAt: z.string() });

/** POST /extraction/classify の応答（代表フレームからの種別自動判定） */
export const ClassificationSchema = z.object({
  resource: z.string(),
  confidence: z.enum(["high", "medium", "low"]),
  reason: z.string(),
});

export type RecordDto = z.infer<typeof RecordSchema>;
export type RecordPageDto = z.infer<typeof RecordPageSchema>;
export type StagingItemDto = z.infer<typeof StagingItemSchema>;
export type StagingPageDto = z.infer<typeof StagingPageSchema>;
export type AuditEntryDto = z.infer<typeof AuditEntrySchema>;
export type HealthDto = z.infer<typeof HealthSchema>;
export type MediaDto = z.infer<typeof MediaSchema>;
export type MediaPageDto = z.infer<typeof MediaPageSchema>;
export type ExtractionJobDto = z.infer<typeof ExtractionJobSchema>;
export type ExtractionJobPageDto = z.infer<typeof ExtractionJobPageSchema>;
export type UploadUrlDto = z.infer<typeof UploadUrlSchema>;
export type ViewUrlDto = z.infer<typeof ViewUrlSchema>;
export type ClassificationDto = z.infer<typeof ClassificationSchema>;
