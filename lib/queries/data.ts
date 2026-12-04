"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ListDataParams, Values } from "../api/client.ts";
import { TABLES } from "../domain/schema.ts";
import type { DataRecord, TableKey } from "../domain/types.ts";
import { adminApi } from "./client.ts";
import { keys } from "./keys.ts";

export const RELATED_LIMIT = 100;

export function useRecords(table: TableKey, params: ListDataParams) {
  return useQuery({ queryKey: keys.records(table, params), queryFn: () => adminApi.listData(table, params), placeholderData: keepPreviousData });
}

/** 論理削除済みも返す。無ければ 404（ApiError） */
export function useRecord(table: TableKey, id: number) {
  return useQuery({ queryKey: keys.record(table, id), queryFn: (): Promise<DataRecord> => adminApi.getData(table, id, true) });
}

/** 親の業務 ID に紐づく子テーブルの行（最大 RELATED_LIMIT 件。total は全件数） */
export function useRelated(table: TableKey, fk: string, parentId: string) {
  return useQuery({ queryKey: keys.related(table, fk, parentId), queryFn: () => adminApi.listData(table, { filters: { [fk]: parentId }, pageSize: RELATED_LIMIT }) });
}

/** 各テーブルの件数（論理削除済みを除く） */
export function useCounts() {
  return useQuery({
    queryKey: keys.counts,
    queryFn: async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t.key, (await adminApi.listData(t.key, { pageSize: 1 })).total] as const))) as Record<TableKey, number>,
  });
}

/** データを書き換えたら、その結果を表示している画面（一覧・詳細・件数・監査ログ）を取り直す */
export function useInvalidateData() {
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: keys.data }), qc.invalidateQueries({ queryKey: keys.counts }), qc.invalidateQueries({ queryKey: keys.audit })]);
}

export function useCreateRecord(table: TableKey) {
  const invalidate = useInvalidateData();
  return useMutation({ mutationFn: (values: Values) => adminApi.createData(table, values), onSuccess: invalidate });
}

export function useUpdateRecord(table: TableKey, id: number) {
  const invalidate = useInvalidateData();
  return useMutation({ mutationFn: (values: Values) => adminApi.updateData(table, id, values), onSuccess: invalidate });
}

export function useDeleteRecord(table: TableKey, id: number) {
  const invalidate = useInvalidateData();
  return useMutation({ mutationFn: () => adminApi.deleteData(table, id), onSuccess: invalidate });
}
