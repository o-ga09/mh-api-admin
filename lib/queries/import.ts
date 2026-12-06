"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { approveAll, type ApproveProgress } from "../domain/csv-import.ts";
import { adminApi } from "./client.ts";
import { keys } from "./keys.ts";

/** CSV の行をステージングへ登録する。本番は変わらないが、承認待ちの件数（サイドメニューのバッジ）は変わる */
export function useImportCsv() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ resource, csv }: { resource: string; csv: string }) => adminApi.importCsv(resource, csv),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.staging }),
  });
}

/**
 * ジョブの承認待ちを、すべて承認する（= 本番テーブルへの反映）。サーバーは 1 回に最大 500 件で、hasMore が偽になるまで繰り返す。
 * 承認は 1 件ごとに確定するので、途中で失敗しても済んだ分はそのまま。本番・件数・監査ログも変わるので、終わったら取り直す。
 */
export function useApproveJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ jobId, onProgress }: { jobId: string; onProgress?: (p: ApproveProgress) => void }) => approveAll((afterId) => adminApi.approveStagingBatch({ jobId, afterId }), onProgress),
    onSettled: () => Promise.all([keys.staging, keys.data, keys.counts, keys.audit].map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
}
