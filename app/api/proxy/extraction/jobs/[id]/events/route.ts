import { forwardToAdminApi } from "@/lib/api/proxy-route";

// GET /api/proxy/extraction/jobs/[id]/events → /api/admin/extraction/jobs/[id]/events（SSE。署名付きで中継し、本文はバッファせずそのまま流す）。
// proxy.ts（認証の入口）の対象外。未ログインは HTML のリダイレクトではなく 401 の JSON で返す。

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return forwardToAdminApi(req, ["extraction", "jobs", id, "events"]);
}
