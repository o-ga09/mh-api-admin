import { notFound } from "next/navigation";
import { TableListView } from "@/components/views/TableListView";
import { getTableDef, isTableKey } from "@/lib/domain/schema";
import { first, pageParam, type SearchParams } from "@/lib/search-params";

type Params = { table: string };

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const def = getTableDef((await params).table);
  return { title: def?.label ?? "データ管理" };
}

export default async function TableListPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<SearchParams> }) {
  const { table } = await params;
  const sp = await searchParams;
  if (!isTableKey(table)) notFound();
  const def = getTableDef(table)!;
  const selectFields = def.fields.filter((f) => f.type === "select" && f.list);
  const search = Object.fromEntries(Object.entries(sp).flatMap(([k, raw]) => (first(raw) && k !== "page" ? [[k, first(raw)!]] : [])));
  return (
    <TableListView
      table={table}
      q={first(sp.q)?.slice(0, 200) ?? ""}
      includeDeleted={first(sp.deleted) === "1"}
      filters={Object.fromEntries(selectFields.map((f) => [f.key, first(sp[`f_${f.key}`]) ?? ""]))}
      page={pageParam(sp.page)}
      search={search}
    />
  );
}
