// CSV 取り込み画面のロジック（画面には置かない）。API は docs/api/openapi.yaml の POST /import/csv と POST /staging/approve-batch。

/** API の本文の上限（Go の internal/middleware の maxBody と同じ） */
export const MAX_BODY_BYTES = 1 << 20;

/** 失敗の一覧に残す最大件数（API の応答も先頭 50 件まで） */
export const MAX_FAILURES = 50;

export interface ImportResult {
  jobId: string;
  resource: string;
  total: number;
  submitted: number;
  /** submitted のうち、本番の既存の行を更新する候補 */
  updated?: number;
  skipped: number;
}

export interface BatchFailure {
  id: number;
  message: string;
}

export interface BatchResult {
  approved: number;
  failed: BatchFailure[];
  failedCount: number;
  lastId: number;
  hasMore: boolean;
}

export interface ApproveProgress {
  approved: number;
  failedCount: number;
  failures: BatchFailure[];
  done: boolean;
}

/** 送る本文（JSON）が API の上限を超えるか。送る前に確かめて、サーバーに 413 を返させない */
export function csvTooLarge(resource: string, csv: string): boolean {
  return new TextEncoder().encode(JSON.stringify({ resource, csv })).length > MAX_BODY_BYTES;
}

export function importSummary(r: ImportResult): string {
  if (r.submitted === 0 && r.skipped > 0) return `${r.total} 行はすべて本番に既に同じ内容があるため、登録しませんでした。`;
  const updated = r.updated ?? 0;
  const base = `${r.total} 行のうち ${r.submitted} 件を承認待ちに登録しました${updated > 0 ? `（うち ${updated} 件は既存の行の更新）` : ""}`;
  return r.skipped > 0 ? `${base}（${r.skipped} 件は本番に既に同じ内容があるため登録しませんでした）。` : `${base}。`;
}

/** 途中で失敗したときの、そこまでの結果を持つ例外 */
export class ApproveInterrupted extends Error {
  readonly partial: ApproveProgress;
  constructor(cause: unknown, partial: ApproveProgress) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.partial = partial;
  }
}

/**
 * ジョブの一括承認を、hasMore が偽になるまで繰り返す。lastId を次の afterId に渡すので、失敗した候補を繰り返し処理しない。
 * 途中で呼び出しが失敗したら、そこまでの結果を `partial` に持つ ApproveInterrupted を投げる（承認は 1 件ごとに確定済み）。
 */
export async function approveAll(call: (afterId: number) => Promise<BatchResult>, onProgress?: (p: ApproveProgress) => void): Promise<ApproveProgress> {
  const total: ApproveProgress = { approved: 0, failedCount: 0, failures: [], done: false };
  let afterId = 0;
  for (;;) {
    let r: BatchResult;
    try {
      r = await call(afterId);
    } catch (e) {
      throw new ApproveInterrupted(e, { ...total });
    }
    total.approved += r.approved;
    total.failedCount += r.failedCount;
    total.failures = [...total.failures, ...r.failed].slice(0, MAX_FAILURES);
    if (!r.hasMore) {
      total.done = true;
      onProgress?.({ ...total });
      return total;
    }
    onProgress?.({ ...total });
    if (r.lastId <= afterId) throw new ApproveInterrupted(new Error("一括承認が先へ進みません（サーバーの応答が不正です）"), { ...total });
    afterId = r.lastId;
  }
}
