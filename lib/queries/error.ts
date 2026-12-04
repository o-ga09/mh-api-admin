import { toUserError, type UserError } from "../api/errors.ts";

/** query / mutation の error を画面に出す形にする。API 関連でない想定外の例外も、画面が落ちないよう汎用の文言にする */
export function userError(e: unknown): UserError {
  return toUserError(e) ?? { title: "予期しないエラーが発生しました", detail: e instanceof Error ? e.message : undefined };
}
