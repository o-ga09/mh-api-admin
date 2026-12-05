"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CreateStagingInput, ListStagingParams } from "../api/client.ts";
import type { UserError } from "../api/errors.ts";
import { toUserError } from "../api/errors.ts";
import { adminApi } from "./client.ts";
import { keys } from "./keys.ts";

/** pollMs を渡すと、その間隔で取り直す（抽出中のジョブの候補が登録されるのを待つとき） */
export function useStagingList(params: ListStagingParams, options: { enabled?: boolean; pollMs?: number | false } = {}) {
  return useQuery({ queryKey: keys.stagingList(params), queryFn: () => adminApi.listStaging(params), placeholderData: keepPreviousData, enabled: options.enabled, refetchInterval: options.pollMs ?? false });
}

/** サイドメニューのバッジ用。取得できなくても画面は使えるので、呼び出し側は data が無ければバッジを出さない */
export function usePendingCount() {
  return useQuery({ queryKey: keys.stagingList({ status: "pending", pageSize: 1 }), queryFn: () => adminApi.listStaging({ status: "pending", pageSize: 1 }), select: (p) => p.total, retry: false });
}

export type DecisionResult = { id: number; ok: true } | { id: number; ok: false; error: UserError };

/** 承認は本番テーブルを書き換える（件数・一覧・監査ログに効く）ので、ステージングだけでなく関連するクエリも取り直す */
function useInvalidateStaging() {
  const qc = useQueryClient();
  return () => Promise.all([keys.staging, keys.data, keys.counts, keys.audit].map((queryKey) => qc.invalidateQueries({ queryKey })));
}

/**
 * ステージングの承認（= 本番テーブルへの反映）または却下。複数件は 1 件ずつ順に処理し、件ごとの結果を返す
 * （途中で失敗しても、済んだ分はそのまま。API は 1 件ごとにトランザクション）。
 */
export function useDecideStaging() {
  const invalidate = useInvalidateStaging();
  return useMutation({
    mutationFn: async ({ action, ids, reason }: { action: "approve" | "reject"; ids: number[]; reason?: string }): Promise<DecisionResult[]> => {
      const results: DecisionResult[] = [];
      for (const id of ids) {
        try {
          if (action === "approve") await adminApi.approveStaging(id);
          else await adminApi.rejectStaging(id, reason?.trim() || undefined);
          results.push({ id, ok: true });
        } catch (e) {
          const error = toUserError(e);
          if (!error) throw e;
          results.push({ id, ok: false, error });
        }
      }
      return results;
    },
    onSettled: invalidate,
  });
}

export function useCreateStaging() {
  const invalidate = useInvalidateStaging();
  return useMutation({ mutationFn: (input: CreateStagingInput) => adminApi.createStaging(input), onSuccess: invalidate });
}

/** 修正後データの保存（null で修正を取り消す）。検証は API が修正後の値でやり直すので、一覧も取り直す */
export function useSaveCorrected() {
  const invalidate = useInvalidateStaging();
  return useMutation({ mutationFn: ({ id, corrected }: { id: number; corrected: Record<string, unknown> | null }) => adminApi.saveCorrected(id, corrected), onSuccess: invalidate });
}
