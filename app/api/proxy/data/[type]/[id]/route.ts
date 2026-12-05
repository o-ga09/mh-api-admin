import { forwardToAdminApi } from "@/lib/api/proxy-route";

// GET / PUT / DELETE /api/proxy/data/[type]/[id] → /api/admin/data/[type]/[id]（署名付きで中継。処理は lib/api/proxy-route.ts）。
// proxy.ts（認証の入口）の対象外。未ログインは HTML のリダイレクトではなく 401 の JSON で返す。

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  return forwardToAdminApi(req, ["data", type, id]);
}

export async function PUT(req: Request, { params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  return forwardToAdminApi(req, ["data", type, id]);
}

export async function DELETE(req: Request, { params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params;
  return forwardToAdminApi(req, ["data", type, id]);
}
