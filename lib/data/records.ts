import { getTableDef } from "./schema";
import { getTableRows } from "./mock-db";
import type { DataRecord, ListQuery, Page, TableKey } from "./types";

// ここから下の関数が「MH-API の DB（Go + GORM の API）」との境界。実装時は fetch に差し替える。

export async function listRecords(table: TableKey, query: ListQuery = {}): Promise<Page<DataRecord>> {
  const def = getTableDef(table);
  if (!def) throw new Error(`unknown table: ${table}`);
  const { q = "", includeDeleted = false, filters = {}, page = 1, pageSize = 10 } = query;
  const needle = q.trim().toLowerCase();
  const matched = getTableRows(table).filter((r) => {
    if (!includeDeleted && r.deletedAt) return false;
    if (Object.entries(filters).some(([k, v]) => v && String(r.values[k]) !== v)) return false;
    if (!needle) return true;
    return Object.values(r.values).some((v) => v !== null && String(v).toLowerCase().includes(needle));
  });
  const start = (page - 1) * pageSize;
  return { items: matched.slice(start, start + pageSize), total: matched.length, page, pageSize };
}

export async function getRecord(table: TableKey, id: number): Promise<DataRecord | null> {
  return getTableRows(table).find((r) => r.id === id) ?? null;
}

/** 親レコードに紐づく子テーブルの行を取得する */
export async function listRelated(table: TableKey, fk: string, parentBusinessId: string): Promise<DataRecord[]> {
  return getTableRows(table).filter((r) => !r.deletedAt && r.values[fk] === parentBusinessId);
}

export async function countRecords(): Promise<Record<TableKey, number>> {
  const out = {} as Record<TableKey, number>;
  for (const key of Object.keys({ monster: 0, item: 0, field: 0, product: 0, part: 0, music: 0, tribe: 0, weakness: 0, ranking: 0, weapon: 0, skill: 0, skill_level: 0, armor: 0, armor_skill: 0, armor_required_item: 0 }) as TableKey[]) {
    out[key] = getTableRows(key).filter((r) => !r.deletedAt).length;
  }
  return out;
}
