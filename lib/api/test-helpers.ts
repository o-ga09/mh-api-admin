// テスト用: fetch のモックと、署名付き呼び出しの共通設定（本番コードからは使わない）
import { AdminApiClient } from "./client.ts";

export const ENV = { AUTH_SHARED_SECRET: "test-secret-0123456789-0123456789-ab", ADMIN_API_BASE_URL: "http://api.test/", ADMIN_API_TIMEOUT_MS: "5000" };
export const OPERATOR = { sub: "sub-owner", email: "owner@example.com" };
export const NOW = new Date("2026-12-04T03:00:00Z");

export type Call = { url: string; method: string; headers: Headers; body: string | undefined };

export const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json", ...(init.headers as Record<string, string> | undefined) }, ...init });

/** globalThis.fetch を差し替える。戻り値の restore() で元に戻す */
export function mockFetch(handler: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = { url: String(input), method: init?.method ?? "GET", headers: new Headers(init?.headers), body: typeof init?.body === "string" ? init.body : undefined };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

/** fetch のモック（mockFetch）に繋がる、絶対 URL のベースのクライアント */
export const testApi = () => new AdminApiClient({ baseUrl: "http://app.test/api/proxy" });

/** GET /health の応答（4 項目とも正常。k8s は Deployment 1 件） */
export function healthBody() {
  const ok = { status: "ok", responseMs: 3, checkedAt: "2026-12-04T00:00:00Z" };
  return { api: ok, db: ok, r2: ok, k8s: { ...ok, namespace: "mh-api", deployments: [{ name: "mh-api", desired: 1, ready: 1, status: "ok" }], pods: [] } };
}
