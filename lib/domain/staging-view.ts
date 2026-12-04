import { getTableDef } from "./schema.ts";
import type { FieldMessage, StagingItem } from "./types.ts";

/** ステージング 1 件の表示用の情報（API には表示名・検証レベルが無いので、種別の定義と検証エラーから作る） */
export interface StagingView {
  item: StagingItem;
  tableLabel: string;
  /** 候補の表示名（種別の名前項目。無ければ #id） */
  label: string;
  /** 検証エラー（承認時に再検証して、誤りがあれば承認できない） */
  errors: FieldMessage[];
}

export function stagingView(item: StagingItem): StagingView {
  const def = getTableDef(item.resource);
  const raw = def ? item.payload[def.nameKey] : undefined;
  const label = typeof raw === "string" && raw.trim() ? raw : `（名称なし）#${item.id}`;
  return { item, tableLabel: def?.label ?? item.resource, label, errors: item.validationErrors };
}
