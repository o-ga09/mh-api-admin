// 管理画面が扱うデータの型。管理 API（docs/api/openapi.yaml）の応答に合わせる。API 応答の検証は lib/api/schemas.ts。

import type { FieldMessage } from "../api/errors.ts";

export type { FieldMessage };

export type TableKey =
  | "monster"
  | "item"
  | "field"
  | "product"
  | "part"
  | "music"
  | "tribe"
  | "weakness"
  | "ranking"
  | "weapon"
  | "skill"
  | "skill_level"
  | "armor"
  | "armor_skill"
  | "armor_required_item";

export type FieldType = "text" | "textarea" | "number" | "select";
export type FieldValue = string | number | null;

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  maxLength?: number;
  /** number 型の下限 */
  min?: number;
  /** 文字列だが数字のみを許す */
  digits?: boolean;
  options?: readonly string[];
  /** 一覧に列として出す */
  list?: boolean;
  help?: string;
}

export interface RelationDef {
  table: TableKey;
  /** 子テーブル側で親の業務 ID を持つカラム */
  fk: string;
  label: string;
}

export interface TableDef {
  key: TableKey;
  label: string;
  emoji: string;
  description: string;
  /** 業務 ID のカラム（なければ id を使う） */
  businessIdKey: string | null;
  /** 一覧で名前として表示するカラム */
  nameKey: string;
  fields: readonly FieldDef[];
  relations?: readonly RelationDef[];
  /** サイドメニューの子項目に出す主要テーブル */
  primary?: boolean;
}

export interface DataRecord {
  id: number;
  values: Record<string, FieldValue>;
  createdAt: string | null;
  updatedAt: string | null;
  deletedAt: string | null;
}

export interface ListQuery {
  /** 検索対象の項目（API の searchable）への部分一致 */
  q?: string;
  /** deleted_at が入った行も含める */
  includeDeleted?: boolean;
  /** 項目の完全一致フィルタ（キー = API 上の項目名） */
  filters?: Record<string, string>;
  page?: number;
  pageSize?: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ---- ヘルス ----
export type HealthStatus = "ok" | "error" | "unknown";
export type HealthKey = "api" | "db" | "r2" | "k8s";

export interface HealthCheck {
  key: HealthKey;
  label: string;
  target: string;
  status: HealthStatus;
  /** 応答時間（ミリ秒）。取得できない項目は null */
  responseMs: number | null;
  checkedAt: string;
  summary: string;
  error?: string;
  /** 管理 API から取得した実データか。false は固定のモック値（未接続。Issue #16 で接続する） */
  live: boolean;
}

export interface HealthSample {
  at: string;
  status: HealthStatus;
  responseMs: number | null;
}

export interface PodInfo {
  name: string;
  workload: "api" | "mcp" | "agent";
  ready: string;
  phase: string;
  restarts: number;
  age: string;
  status: HealthStatus;
}

export interface DeploymentInfo {
  name: string;
  desired: number;
  ready: number;
  status: HealthStatus;
  note?: string;
}

export interface HealthDetail {
  checks: HealthCheck[];
  apiHistory: HealthSample[];
  history: (HealthSample & { key: HealthKey; label: string })[];
  deployments: DeploymentInfo[];
  pods: PodInfo[];
}

// ---- 抽出 ----
export type JobStatus = "uploaded" | "extracting" | "extracted" | "approved" | "registered" | "failed" | "rejected";
/** API のステージングの状態。承認は本番への反映までを 1 回で行う（pending → registered） */
export type StagingStatus = "pending" | "registered" | "rejected";

export interface ExtractionJob {
  id: string;
  sourceName: string;
  sourceKind: "image" | "video";
  sourceKey: string;
  targetTable: TableKey;
  status: JobStatus;
  model: string;
  createdAt: string;
  candidates: number;
  failureReason?: string;
}

export interface StagingItem {
  id: number;
  jobId: string;
  /** 抽出元の素材（media.id） */
  mediaId: number | null;
  /** データ種別（テーブル名）。未知の種別でも壊れないよう string */
  resource: string;
  operation: "create" | "update";
  targetId: number | null;
  extracted: Record<string, unknown>;
  corrected: Record<string, unknown> | null;
  /** 承認時に反映される値（corrected があればそれ、なければ extracted） */
  payload: Record<string, unknown>;
  validationErrors: FieldMessage[];
  status: StagingStatus;
  rejectReason: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  appliedId: number | null;
  createdAt: string;
}

// ---- 監査・ダッシュボード ----
export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  actorSub: string;
  /** 対象テーブル（API の値。未知の種別でも壊れないよう string） */
  table: string;
  primaryKey: string;
  operation: "create" | "update" | "delete";
  stagingId: number | null;
}

export interface DashboardData {
  checks: HealthCheck[];
  recentJobs: ExtractionJob[];
  pendingApprovals: number;
  failedJobs: number;
  recentAudit: AuditEntry[];
}

export type ValidationLevel = "ok" | "error";
