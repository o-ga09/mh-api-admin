"use server";

import { invalidInput, runAction } from "@/lib/api/action";
import { requireOperator } from "@/lib/auth/session";
import { createRecord, dataSource, deleteRecord, isTableKey, updateRecord, type FieldValue } from "@/lib/data";
import { revalidateData } from "@/lib/data/revalidate";

// 書き込みの Server Action。入口で必ず操作者を検証する（ADR-0001）。API の検証エラー（422）は項目別に返す。
// 戻り値は値で返す（失敗も）。値の検証は API が行う（UI の検証は入力補助）。

type Values = Record<string, FieldValue>;

const isValues = (v: unknown): v is Values =>
  typeof v === "object" && v !== null && !Array.isArray(v) && Object.values(v).every((x) => x === null || typeof x === "string" || typeof x === "number");

export async function createRecordAction(table: string, values: Values) {
  await requireOperator();
  if (!isTableKey(table) || !isValues(values)) return invalidInput("リクエストの形式が正しくありません");
  return runAction(async () => {
    const record = await createRecord(table, values);
    revalidateData();
    return { id: record.id, mock: dataSource() === "mock" };
  });
}

export async function updateRecordAction(table: string, id: number, values: Values) {
  await requireOperator();
  if (!isTableKey(table) || !Number.isInteger(id) || id < 1 || !isValues(values)) return invalidInput("リクエストの形式が正しくありません");
  return runAction(async () => {
    await updateRecord(table, id, values);
    revalidateData();
    return { mock: dataSource() === "mock" };
  });
}

export async function deleteRecordAction(table: string, id: number) {
  await requireOperator();
  if (!isTableKey(table) || !Number.isInteger(id) || id < 1) return invalidInput("リクエストの形式が正しくありません");
  return runAction(async () => {
    await deleteRecord(table, id);
    revalidateData();
    return { mock: dataSource() === "mock" };
  });
}
