import { getOperator } from "@/lib/auth/session";
import { proxyToAdminApi } from "./proxy.ts";

/**
 * /api/proxy/** の各 Route Handler（app/api/proxy/<エンドポイント>/route.ts）の共通処理。
 * 受けたリクエストを、セッションの操作者の署名を付けて /api/admin/<segments> へ中継する（lib/api/proxy.ts）。
 * segments は URL のパス（動的セグメントは [type] / [id] の値）。エンドポイントごとに Route Handler を置くので、各ファイルが固定の値を渡す。
 */
export async function forwardToAdminApi(req: Request, segments: string[]): Promise<Response> {
  return proxyToAdminApi({
    operator: await getOperator(),
    method: req.method,
    headers: req.headers,
    segments,
    search: new URL(req.url).search,
    signal: req.signal,
    body: req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer(),
  });
}
