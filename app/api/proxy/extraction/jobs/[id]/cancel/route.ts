import { forwardToAdminApi } from "@/lib/api/proxy-route";

// POST /api/proxy/extraction/jobs/[id]/cancel → /api/admin/extraction/jobs/[id]/cancel（署名付きで中継）。

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return forwardToAdminApi(req, ["extraction", "jobs", id, "cancel"]);
}
