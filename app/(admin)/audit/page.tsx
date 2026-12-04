import { AuditView } from "@/components/views/AuditView";
import { first, pageParam, type SearchParams } from "@/lib/search-params";

export const metadata = { title: "監査ログ" };

const isOp = (v: string | undefined): v is "create" | "update" | "delete" => v === "create" || v === "update" || v === "delete";

export default async function AuditPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const operation = first(sp.operation);
  return <AuditView table={first(sp.table) ?? ""} operation={isOp(operation) ? operation : undefined} actor={first(sp.actor)?.trim().slice(0, 255) ?? ""} page={pageParam(sp.page)} />;
}
