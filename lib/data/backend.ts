import type { CreateStagingInput, ListAuditParams, ListStagingParams, UploadUrlInput } from "../api/client.ts";
import type { MediaDto } from "../api/schemas.ts";
import type { AuditEntry, DataRecord, FieldValue, HealthCheck, HealthDetail, ListQuery, Page, StagingItem, TableKey } from "./types";

export type Values = Record<string, FieldValue>;

export interface UploadUrl {
  media: MediaDto;
  url: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface ViewUrl {
  media: MediaDto;
  url: string;
  expiresAt: string;
}

/** 画面が使うデータ取得・書き込みの境界。実装は管理 API（api-backend.ts）とモック（mock/backend.ts） */
export interface DataBackend {
  listRecords(table: TableKey, query?: ListQuery): Promise<Page<DataRecord>>;
  /** 論理削除済みも返す。無ければ null */
  getRecord(table: TableKey, id: number): Promise<DataRecord | null>;
  /** 親の業務 ID に紐づく子テーブルの行（最大 100 件。total は全件数） */
  listRelated(table: TableKey, fk: string, parentBusinessId: string): Promise<Page<DataRecord>>;
  countRecords(): Promise<Record<TableKey, number>>;
  createRecord(table: TableKey, values: Values): Promise<DataRecord>;
  /** 渡した項目だけを更新する */
  updateRecord(table: TableKey, id: number, values: Values): Promise<DataRecord>;
  /** 論理削除 */
  deleteRecord(table: TableKey, id: number): Promise<void>;

  getHealthChecks(): Promise<HealthCheck[]>;
  getHealthDetail(): Promise<HealthDetail>;

  listStaging(query?: ListStagingParams): Promise<Page<StagingItem>>;
  createStaging(input: CreateStagingInput): Promise<StagingItem>;
  /** 承認 = 本番テーブルへの反映（pending → registered） */
  approveStaging(id: number): Promise<StagingItem>;
  rejectStaging(id: number, reason?: string): Promise<StagingItem>;

  listAudit(query?: ListAuditParams): Promise<Page<AuditEntry>>;

  issueUploadUrl(input: UploadUrlInput): Promise<UploadUrl>;
  issueViewUrl(id: number): Promise<ViewUrl>;
}
