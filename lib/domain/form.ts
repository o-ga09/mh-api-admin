import type { FieldDef, FieldValue } from "./types.ts";

// RecordForm の入力補助（クライアント側の検証と、API に送る値への変換）。最終的な検証は API が行う。

export const toText = (v: FieldValue | undefined): string => (v === null || v === undefined ? "" : String(v));

// Go 側は文字数を rune（コードポイント）で数える
const length = (s: string) => [...s].length;

export function validate(fields: readonly FieldDef[], values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const v = values[f.key] ?? "";
    if (f.required && v.trim() === "") errors[f.key] = `${f.label}は必須です`;
    else if (f.maxLength && length(v) > f.maxLength) errors[f.key] = `${f.maxLength} 文字以内で入力してください（現在 ${length(v)} 文字）`;
    else if (f.type === "number" && v !== "" && !/^-?\d+$/.test(v.trim())) errors[f.key] = "整数で入力してください";
    else if (f.type === "number" && v !== "" && f.min !== undefined && Number(v) < f.min) errors[f.key] = `${f.min} 以上で入力してください`;
    else if (f.digits && v !== "" && !/^\d+$/.test(v)) errors[f.key] = "数字のみで入力してください";
  }
  return errors;
}

/**
 * API に送る values を作る。作成は入力のある項目だけ、更新は変更した項目だけ（API は渡した項目だけを更新する）。
 * 整数項目は数値、文字列項目は文字列にし、更新で空にした任意項目は null（クリア）にする。
 */
export function toPayload(fields: readonly FieldDef[], values: Record<string, string>, baseline: Record<string, FieldValue>, mode: "create" | "edit"): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const f of fields) {
    const after = values[f.key] ?? "";
    if (mode === "create" ? after === "" : toText(baseline[f.key]) === after) continue;
    out[f.key] = after === "" ? null : f.type === "number" ? Number(after.trim()) : after;
  }
  return out;
}

// ---- 抽出候補の修正（承認前のレビュー） ----

/** 候補の値（payload。JSON の値）を、入力欄に出す文字列にする。null・未設定は空 */
export const payloadText = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v));

/** 入力欄の文字列を、API に送る値にする。空は null、整数の項目は整数（整数にできなければ文字列のまま送り、API の 422 に任せる） */
export function toFieldValue(field: Pick<FieldDef, "type">, text: string): FieldValue {
  if (text.trim() === "") return null;
  if (field.type !== "number") return text;
  const n = Number(text);
  return Number.isInteger(n) ? n : text;
}

/**
 * 修正後データ（corrected）を作る。反映される値（payload）をもとに、編集した項目だけを入れ替える。
 * payload にあって定義にない項目（モデルが余分に出したもの）はそのまま残す（API の検証が「未知の項目」として知らせる）。
 */
export function buildCorrected(fields: readonly FieldDef[], payload: Record<string, unknown>, edits: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...payload };
  for (const f of fields) {
    if (f.key in edits) out[f.key] = toFieldValue(f, edits[f.key]);
  }
  return out;
}

/** 編集のうち、反映される値（payload）から変わっている項目 */
export function changedKeys(fields: readonly FieldDef[], payload: Record<string, unknown>, edits: Record<string, string>): string[] {
  return fields.filter((f) => f.key in edits && payloadText(payload[f.key]) !== edits[f.key]).map((f) => f.key);
}
