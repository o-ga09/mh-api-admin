"use server";

import { invalidInput, runAction } from "@/lib/api/action";
import { attempt } from "@/lib/api/attempt";
import type { UserError } from "@/lib/api/errors";
import { requireOperator } from "@/lib/auth/session";
import { approveStaging, dataSource, rejectStaging } from "@/lib/data";
import { revalidateStaging } from "@/lib/data/revalidate";

export type DecisionResult = { id: number; ok: true } | { id: number; ok: false; error: UserError };

/**
 * ステージングの承認（= 本番テーブルへの反映）または却下。複数件は 1 件ずつ順に処理し、件ごとの結果を返す
 * （途中で失敗しても、済んだ分はそのまま。API は 1 件ごとにトランザクション）。
 */
export async function decideStagingAction(action: "approve" | "reject", ids: number[], reason?: string) {
  await requireOperator();
  if ((action !== "approve" && action !== "reject") || !Array.isArray(ids) || ids.length === 0 || ids.length > 50 || !ids.every((i) => Number.isInteger(i) && i > 0)) {
    return invalidInput("リクエストの形式が正しくありません");
  }
  return runAction(async () => {
    const results: DecisionResult[] = [];
    try {
      for (const id of ids) {
        const r = await attempt(() => (action === "approve" ? approveStaging(id) : rejectStaging(id, reason?.trim() || undefined)));
        results.push(r.ok ? { id, ok: true } : { id, ok: false, error: r.error });
      }
    } finally {
      revalidateStaging();
    }
    return { results, mock: dataSource() === "mock" };
  });
}
