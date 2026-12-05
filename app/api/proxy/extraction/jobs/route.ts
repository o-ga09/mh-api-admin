import { forwardToAdminApi } from "@/lib/api/proxy-route";

// GET / POST /api/proxy/extraction/jobs → /api/admin/extraction/jobs（署名付きで中継。処理は lib/api/proxy-route.ts）。
// proxy.ts（認証の入口）の対象外。未ログインは HTML のリダイレクトではなく 401 の JSON で返す。

export const dynamic = "force-dynamic";

export const GET = (req: Request) => forwardToAdminApi(req, ["extraction", "jobs"]);

export const POST = (req: Request) => forwardToAdminApi(req, ["extraction", "jobs"]);
