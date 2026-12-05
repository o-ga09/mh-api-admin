import { forwardToAdminApi } from "@/lib/api/proxy-route";

// POST /api/proxy/staging/[id]/reject → /api/admin/staging/[id]/reject（署名付きで中継。処理は lib/api/proxy-route.ts）。
// proxy.ts（認証の入口）の対象外。未ログインは HTML のリダイレクトではなく 401 の JSON で返す。

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return forwardToAdminApi(req, ["staging", id, "reject"]);
}
