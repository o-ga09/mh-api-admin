import { Filter, Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Checkbox, Select, SearchInput } from "@/components/ui/Form";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState } from "@/components/ui/States";
import { DataTable, type Column } from "@/components/ui/Table";
import { applyMockState, getTableDef, isTableKey, listRecords, type DataRecord } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import toolbar from "./toolbar.module.css";

type Params = { table: string };
type Search = { q?: string; deleted?: string; page?: string; state?: string; [k: string]: string | undefined };

export async function generateMetadata({ params }: { params: Promise<Params> }) {
  const def = getTableDef((await params).table);
  return { title: def?.label ?? "データ管理" };
}

export default async function TableListPage({ params, searchParams }: { params: Promise<Params>; searchParams: Promise<Search> }) {
  const { table } = await params;
  const sp = await searchParams;
  if (!isTableKey(table)) notFound();
  const def = getTableDef(table)!;
  const mock = await applyMockState(sp.state);

  const selectFields = def.fields.filter((f) => f.type === "select" && f.list);
  const filters = Object.fromEntries(selectFields.map((f) => [f.key, sp[`f_${f.key}`] ?? ""]).filter(([, v]) => v));
  const page = Math.max(1, Number(sp.page) || 1);
  const includeDeleted = sp.deleted === "1";
  const result = mock === "empty" ? { items: [], total: 0, page: 1, pageSize: 10 } : await listRecords(table, { q: sp.q, includeDeleted, filters, page });
  const hasFilter = Boolean(sp.q || includeDeleted || Object.keys(filters).length);

  const hrefFor = (p: number) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(sp)) if (v && k !== "page") qs.set(k, v);
    qs.set("page", String(Math.max(1, p)));
    return `/data/${table}?${qs}`;
  };

  const listed = def.fields.filter((f) => f.list);
  const columns: Column<DataRecord>[] = [
    ...listed.map<Column<DataRecord>>((f, i) => ({
      key: f.key,
      header: f.label,
      numeric: f.type === "number",
      align: f.type === "number" ? "right" : "left",
      cell: (r) => {
        const v = r.values[f.key];
        const text = v === null || v === undefined || v === "" ? <span className="muted">—</span> : String(v);
        return i === 0 ? <Link href={`/data/${table}/${r.id}`} style={{ fontWeight: 700 }}>{text}</Link> : text;
      },
    })),
    { key: "status", header: "状態", cell: (r) => (r.deletedAt ? <Badge tone="neutral">削除済</Badge> : <span className="muted">—</span>) },
    { key: "updated", header: "更新", cell: (r) => <span className="muted">{formatDateTime(r.updatedAt)}</span> },
  ];

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow={table.toUpperCase()}
        emoji={def.emoji}
        title={def.label}
        description={def.description}
        breadcrumbs={[{ label: "データ管理", href: "/data" }, { label: def.label }]}
        actions={<ButtonLink variant="brand" href={`/data/${table}/new`} leadingIcon={<Plus size={16} />}>新規作成</ButtonLink>}
      />
      <Card flush>
        <form method="get" className={toolbar.bar} role="search" aria-label={`${def.label}を絞り込む`}>
          <SearchInput name="q" defaultValue={sp.q ?? ""} placeholder={`${def.label}を検索`} />
          {selectFields.map((f) => (
            <label key={f.key} className={toolbar.filter}>
              <span className={toolbar.filterLabel}>{f.label}</span>
              <Select name={`f_${f.key}`} defaultValue={sp[`f_${f.key}`] ?? ""}>
                <option value="">すべて</option>
                {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
              </Select>
            </label>
          ))}
          <label className={toolbar.check}>
            <Checkbox name="deleted" value="1" defaultChecked={includeDeleted} />
            削除済みを含める
          </label>
          <Button type="submit" variant="small" leadingIcon={<Filter size={14} />}>絞り込む</Button>
          {hasFilter ? <ButtonLink variant="ghost" size="sm" href={`/data/${table}`}>クリア</ButtonLink> : null}
        </form>
        {result.items.length === 0 ? (
          <EmptyState emoji={hasFilter ? "🔎" : "🗂️"} title={hasFilter ? "条件に一致するデータがありません" : `${def.label}のデータはまだありません`} actions={hasFilter ? <ButtonLink variant="secondary" size="sm" href={`/data/${table}`}>条件をクリア</ButtonLink> : <ButtonLink variant="brand" size="sm" href={`/data/${table}/new`}>最初の 1 件を作成</ButtonLink>}>
            {hasFilter ? "検索語やフィルタを変えてみてください。" : "新規作成するか、素材から抽出して登録できます。"}
          </EmptyState>
        ) : (
          <>
            <DataTable caption={`${def.label}の一覧`} rows={result.items} rowKey={(r) => r.id} columns={columns} isDim={(r) => Boolean(r.deletedAt)} />
            <Pagination page={result.page} pageSize={result.pageSize} total={result.total} hrefFor={hrefFor} />
          </>
        )}
      </Card>
    </div>
  );
}
