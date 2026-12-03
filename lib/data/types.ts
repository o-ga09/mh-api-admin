// 管理画面が扱うデータの型。実装時は Go + GORM の API のレスポンスに合わせて差し替える。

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
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ListQuery {
  q?: string;
  /** deleted_at が入った行も含める */
  includeDeleted?: boolean;
  /** select 型カラムの完全一致フィルタ（キー = カラム名） */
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
export type StagingStatus = "pending" | "approved" | "rejected" | "registered";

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

export interface Validation {
  level: "ok" | "warning" | "error";
  messages: string[];
}

export interface StagingItem {
  id: string;
  jobId: string;
  table: TableKey;
  label: string;
  payload: Record<string, FieldValue>;
  validation: Validation;
  status: StagingStatus;
  createdAt: string;
}

// ---- 監査・ダッシュボード ----
export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  table: TableKey;
  primaryKey: string;
  operation: "create" | "update" | "delete";
}

export interface DashboardData {
  checks: HealthCheck[];
  recentJobs: ExtractionJob[];
  pendingApprovals: number;
  failedJobs: number;
  recentAudit: AuditEntry[];
}

/** 画面確認用のモック状態（?state=loading|empty|error）。実 API への差し替え時に削除する */
export type MockState = "loading" | "empty" | "error";
