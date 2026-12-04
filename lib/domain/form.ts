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
