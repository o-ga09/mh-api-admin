import { ApiConfigError, ApiNetworkError, PROXY_ERROR } from "./errors.ts";
import type { Operator } from "./sign.ts";
import { signedRequest } from "./signed-request.ts";

// ブラウザから管理 API を呼ぶための中継（app/api/proxy/**/route.ts が lib/api/proxy-route.ts 経由で呼ぶ中身。Next.js 非依存にしてテストできるようにしている）。
// ブラウザは署名シークレットを持たないので、/api/proxy/** へ普通に fetch する → ここでログイン中の操作者を検証し、署名を付けて Go の /api/admin/** へ渡す。

const FORWARDED_RESPONSE_HEADERS = ["Content-Type", "X-Request-Id", "X-Accel-Buffering"];
/** SSE（…/events）の中継の最長。Go は 10 分で閉じるので、それより少し長く待つ（短いタイムアウトで途中で切らない） */
export const STREAM_TIMEOUT_MS = 11 * 60_000;
const SAFE_METHODS = new Set(["GET", "HEAD"]);

/** Go の統一エラー形式（{ error: { code, message } }）で返す。画面側のクライアントはこの形を ApiError にする */
export function errorResponse(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * 書き込み系は同一オリジンからのリクエストだけ受ける（CSRF 対策。セッション Cookie が自動で付くため）。
 * Sec-Fetch-Site があればそれを、なければ Origin と Host を比べる。どちらも無いもの（curl など）は、Cookie 自体が付かないので認証で弾かれる。
 */
export function isSameOrigin(method: string, headers: Headers): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  const site = headers.get("Sec-Fetch-Site");
  if (site) return site === "same-origin";
  const origin = headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === headers.get("Host");
  } catch {
    return false;
  }
}

/** /api/proxy/{segments} → /api/admin/{segments}（"." ".." や空のセグメントは拒否する） */
export function upstreamPath(segments: string[], search: string): string | null {
  if (segments.length === 0 || segments.some((s) => s === "" || s === "." || s === ".." || s.includes("/") || s.includes("\\"))) return null;
  return `/api/admin/${segments.map(encodeURIComponent).join("/")}${search}`;
}

export interface ProxyInput {
  /** ログイン中の操作者。未ログイン・許可リスト外は null */
  operator: Operator | null;
  method: string;
  headers: Headers;
  segments: string[];
  search: string;
  body: BodyInit | null;
  /** ブラウザが切断したら上流も止める（SSE の中継で、閉じた接続を Go に残さない） */
  signal?: AbortSignal;
}

/** 長く開いたままの SSE か（/api/admin/extraction/jobs/{id}/events） */
export const isStreamPath = (path: string): boolean => path.split("?")[0]!.endsWith("/events");

export async function proxyToAdminApi(input: ProxyInput, env: Record<string, string | undefined> = process.env, now: Date = new Date()): Promise<Response> {
  const method = input.method.toUpperCase();
  if (!input.operator) return errorResponse(401, PROXY_ERROR.sessionExpired, "ログインが必要です");
  if (!isSameOrigin(method, input.headers)) return errorResponse(403, "forbidden", "同一オリジンからのリクエストのみ受け付けます");
  const path = upstreamPath(input.segments, input.search);
  if (!path) return errorResponse(404, "not_found", "not found");

  const headers = new Headers();
  const contentType = input.headers.get("Content-Type");
  if (contentType) headers.set("Content-Type", contentType);
  try {
    const init: RequestInit = { method, headers, body: SAFE_METHODS.has(method) ? undefined : input.body };
    if (isStreamPath(path)) init.signal = AbortSignal.any([AbortSignal.timeout(STREAM_TIMEOUT_MS), ...(input.signal ? [input.signal] : [])]);
    const upstream = await signedRequest(input.operator, path, init, env, now);
    const out = new Headers({ "Cache-Control": "no-store" });
    for (const h of FORWARDED_RESPONSE_HEADERS) {
      const v = upstream.headers.get(h);
      if (v) out.set(h, v);
    }
    return new Response(upstream.status === 204 ? null : upstream.body, { status: upstream.status, headers: out });
  } catch (e) {
    if (e instanceof ApiConfigError) return errorResponse(500, PROXY_ERROR.notConfigured, e.message);
    if (e instanceof ApiNetworkError) return errorResponse(502, PROXY_ERROR.upstreamUnreachable, e.message);
    throw e;
  }
}
