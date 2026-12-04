import { toUserError, type UserError } from "./errors.ts";

export type Result<T> = { ok: true; data: T } | { ok: false; error: UserError };

/**
 * API 呼び出しの失敗を、画面に出せる値にする。API 関連の失敗（設定・接続・HTTP エラー・応答形式）だけを捕まえ、
 * それ以外（redirect() / notFound() の内部例外、バグ）は再 throw する。
 * 本番の Next.js は Server Component の例外メッセージをクライアントに送らないので、エラー表示はページ内で行う。
 */
export async function attempt<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    const error = toUserError(e);
    if (!error) throw e;
    return { ok: false, error };
  }
}
