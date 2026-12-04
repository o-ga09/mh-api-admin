import { requireOperator } from "@/lib/auth/session";
import { authHeaders } from "./sign";

export class ApiConfigError extends Error {}

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new ApiConfigError(`${name} is not set`);
  return v;
}

/**
 * 管理 API（/api/admin/**。Go の route.go）を、ログイン中の操作者の署名付きで呼ぶ。サーバー側（Server Component / Server Action / Route Handler）専用。
 * 操作者は Auth.js のセッションから取り、未ログイン・許可リスト外なら呼ばずにログイン画面へ送る。
 * 署名には共有シークレット AUTH_SHARED_SECRET（Go 側と同じ値）を使い、操作者の sub / email は Go 側の監査ログに記録される。
 * path は "/api/admin/..."（クエリ込み）。署名する値と送る値は同じ文字列から作る。
 */
export async function signedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  if (!path.startsWith("/api/admin/")) throw new Error("signedFetch: path must start with /api/admin/");
  const operator = await requireOperator();
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(authHeaders(env("AUTH_SHARED_SECRET"), operator, method, path))) headers.set(k, v);
  const base = env("ADMIN_API_BASE_URL").replace(/\/+$/, "");
  return fetch(base + path, { ...init, method, headers, cache: "no-store" });
}
