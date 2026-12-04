import { authHeaders, type Operator } from "./sign.ts";
import { ApiConfigError, ApiNetworkError } from "./errors.ts";

type Env = Record<string, string | undefined>;

const DEFAULT_TIMEOUT_MS = 15_000;

function need(env: Env, name: string): string {
  const v = env[name];
  if (!v) throw new ApiConfigError(`${name} が未設定です`);
  return v;
}

/**
 * 操作者を指定して、管理 API を署名付きで呼ぶ（Next.js 非依存の中核。テストはここに fetch のモックを差す）。
 * 署名する値と送る値は同じ path（クエリ込み）から作る。接続失敗・タイムアウトは ApiNetworkError にする。
 */
export async function signedRequest(operator: Operator, path: string, init: RequestInit = {}, env: Env = process.env, now: Date = new Date()): Promise<Response> {
  if (!path.startsWith("/api/admin/")) throw new Error("signedRequest: path must start with /api/admin/");
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(authHeaders(need(env, "AUTH_SHARED_SECRET"), operator, method, path, now))) headers.set(k, v);
  const base = need(env, "ADMIN_API_BASE_URL").replace(/\/+$/, "");
  const timeout = Number(env.ADMIN_API_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  try {
    return await fetch(base + path, { ...init, method, headers, cache: "no-store", signal: init.signal ?? AbortSignal.timeout(timeout) });
  } catch (e) {
    throw new ApiNetworkError(e instanceof Error ? e.message : String(e));
  }
}
