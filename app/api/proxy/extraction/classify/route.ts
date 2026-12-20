import { forwardToAdminApi } from "@/lib/api/proxy-route";

// POST /api/proxy/extraction/classify → /api/admin/extraction/classify（署名付きで中継）。

export const dynamic = "force-dynamic";

export const POST = (req: Request) => forwardToAdminApi(req, ["extraction", "classify"]);
