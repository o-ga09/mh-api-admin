import { requireOperator } from "@/lib/auth/session";
import { signedRequest } from "./signed-request.ts";

export { ApiConfigError } from "./errors.ts";

/**
 * 管理 API（/api/admin/**。Go の route.go）を、ログイン中の操作者の署名付きで呼ぶ。サーバー側（Server Component / Server Action / Route Handler）専用。
 * 操作者は Auth.js のセッションから取り、未ログイン・許可リスト外なら呼ばずにログイン画面へ送る。
 * 署名には共有シークレット AUTH_SHARED_SECRET（Go 側と同じ値）を使い、操作者の sub / email は Go 側の監査ログに記録される。
 * path は "/api/admin/..."（クエリ込み）。署名シークレットはブラウザに渡さない（ここはサーバーでしか実行されない）。
 */
export async function signedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const operator = await requireOperator();
  return signedRequest(operator, path, init);
}
