import { Plus } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { attempt } from "@/lib/api/attempt";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { RecordToolbar } from "@/components/data/RecordToolbar";
import { Stack, Text } from "@/components/ui/Layout";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState } from "@/components/ui/States";
import { DataTable, type Column } from "@/components/ui/Table";
import { getTableDef, isTableKey, listRecords, type DataRecord } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { first, pageParam, type SearchParams } from "@/lib/search-params";

type Params = { table: string };
type Search = SearchParams;

const PAGE_SIZE = 20;

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const def = getTableDef((await params).table);
  return { title: def?.label ?? "データ管理" };
}

export default async function TableListPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  const { table } = await params;
  const sp = await searchParams;
  if (!isTableKey(table)) notFound();
  const def = getTableDef(table)!;

  const q = first(sp.q)?.slice(0, 200) ?? "";
  const selectFields = def.fields.filter((f) => f.type === "select" && f.list);
  const filters = Object.fromEntries(selectFields.map((f) => [f.key, first(sp[`f_${f.key}`]) ?? ""]).filter(([, v]) => v));
  const page = pageParam(sp.page);
  const includeDeleted = first(sp.deleted) === "1";
  const listed = await attempt(() => listRecords(table, { q, includeDeleted, filters, page, pageSize: PAGE_SIZE }));
  const hasFilter = Boolean(q || includeDeleted || Object.keys(filters).length);

  const hrefFor = (p: number) => {
    const qs = new URLSearchParams();
    for (const [k, raw] of Object.entries(sp)) {
      const v = first(raw);
      if (v && k !== "page") qs.set(k, v);
    }
    qs.set("page", String(Math.max(1, p)));
    return `/data/${table}?${qs}`;
  };

  // 最後のページより先を指定されたら、最後のページへ（総件数があるのに空表示にならないように）
  if (listed.ok && listed.data.items.length === 0 && listed.data.total > 0 && page > 1) redirect(hrefFor(Math.ceil(listed.data.total / PAGE_SIZE)));

  const listColumns = def.fields.filter((f) => f.list);
  const columns: Column<DataRecord>[] = [
    ...listColumns.map<Column<DataRecord>>((f, i) => ({
      key: f.key,
      header: f.label,
      numeric: f.type === "number",
      align: f.type === "number" ? "right" : "left",
      cell: (r) => {
        const v = r.values[f.key];
        const text = v === null || v === undefined || v === "" ? <Text tone="muted">—</Text> : String(v);
        return i === 0 ? <Link href={`/data/${table}/${r.id}`}><Text bold>{text}</Text></Link> : text;
      },
    })),
    { key: "status", header: "状態", cell: (r) => (r.deletedAt ? <Badge tone="neutral">削除済</Badge> : <Text tone="muted">—</Text>) },
    { key: "updated", header: "更新", cell: (r) => <Text tone="muted">{formatDateTime(r.updatedAt)}</Text> },
  ];

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={table.toUpperCase()}
        emoji={def.emoji}
        title={def.label}
        description={def.description}
        breadcrumbs={[{ label: "データ管理", href: "/data" }, { label: def.label }]}
        actions={<ButtonLink variant="brand" href={`/data/${table}/new`} leadingIcon={<Plus size={16} />}>新規作成</ButtonLink>}
      />
      <Card flush>
        <RecordToolbar label={def.label} clearHref={`/data/${table}`} q={q} includeDeleted={includeDeleted} selectFields={selectFields} selected={Object.fromEntries(selectFields.map((f) => [f.key, first(sp[`f_${f.key}`]) ?? ""]))} hasFilter={hasFilter} />
        {!listed.ok ? (
          <ApiErrorState error={listed.error} />
        ) : listed.data.items.length === 0 ? (
          <EmptyState emoji={hasFilter ? "🔎" : "🗂️"} title={hasFilter ? "条件に一致するデータがありません" : `${def.label}のデータはまだありません`} actions={hasFilter ? <ButtonLink variant="secondary" size="sm" href={`/data/${table}`}>条件をクリア</ButtonLink> : <ButtonLink variant="brand" size="sm" href={`/data/${table}/new`}>最初の 1 件を作成</ButtonLink>}>
            {hasFilter ? "検索語やフィルタを変えてみてください。" : "新規作成するか、素材から抽出して登録できます。"}
          </EmptyState>
        ) : (
          <>
            <DataTable caption={`${def.label}の一覧`} rows={listed.data.items} rowKey={(r) => r.id} columns={columns} isDim={(r) => Boolean(r.deletedAt)} />
            <Pagination page={listed.data.page} pageSize={listed.data.pageSize} total={listed.data.total} hrefFor={hrefFor} />
          </>
        )}
      </Card>
    </Stack>
  );
}
