import { getOperator } from "@/lib/auth/session";
import { proxyToAdminApi } from "@/lib/api/proxy";

// 画面（ブラウザ）から管理 API（/api/admin/**。Go の route.go）を呼ぶための中継。TanStack Query のフックはここを呼ぶ。
// 署名シークレットはブラウザに渡さない: ここでセッションの操作者を検証し、署名を付けて Go へ渡す（lib/api/proxy.ts）。
// proxy.ts（認証の入口）の対象外にして、未ログインは HTML のリダイレクトではなく 401 の JSON で返す。

export const dynamic = "force-dynamic";

async function handle(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  return proxyToAdminApi({
    operator: await getOperator(),
    method: req.method,
    headers: req.headers,
    segments: path,
    search: new URL(req.url).search,
    body: req.method === "GET" || req.method === "HEAD" ? null : await req.arrayBuffer(),
  });
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
