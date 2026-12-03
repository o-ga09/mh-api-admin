import Link from "next/link";
import { notFound } from "next/navigation";
import { RecordForm } from "@/components/data/RecordForm";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import { DataTable, type Column } from "@/components/ui/Table";
import { Tabs } from "@/components/ui/Tabs";
import { getRecord, getTableDef, isTableKey, listRelated, type DataRecord } from "@/lib/data";
import { formatFullDateTime } from "@/lib/format";

export const metadata = { title: "データ編集" };

export default async function RecordPage({ params }: { params: Promise<{ table: string; id: string }> }) {
  const { table, id } = await params;
  if (!isTableKey(table)) notFound();
  const def = getTableDef(table)!;
  const record = await getRecord(table, Number(id));
  if (!record) notFound();

  const title = String(record.values[def.nameKey] ?? `#${record.id}`);
  const businessId = def.businessIdKey ? String(record.values[def.businessIdKey] ?? "") : String(record.id);

  const related = await Promise.all(
    (def.relations ?? []).map(async (rel) => ({ rel, def: getTableDef(rel.table)!, rows: await listRelated(rel.table, rel.fk, businessId) })),
  );

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow={`${table.toUpperCase()} #${record.id}`}
        emoji={def.emoji}
        title={title}
        description={<>業務 ID: <span className="mono">{businessId}</span> ・ 作成 {formatFullDateTime(record.createdAt)} ・ 更新 {formatFullDateTime(record.updatedAt)}</>}
        breadcrumbs={[{ label: "データ管理", href: "/data" }, { label: def.label, href: `/data/${table}` }, { label: title }]}
        actions={record.deletedAt ? <Badge tone="neutral">削除済 {formatFullDateTime(record.deletedAt)}</Badge> : undefined}
      />
      <Card>
        <Tabs
          items={[
            { id: "basic", label: "基本情報", content: <RecordForm tableKey={table} tableLabel={def.label} fields={def.fields} initial={record.values} mode="edit" confirmKey={businessId} deleted={Boolean(record.deletedAt)} /> },
            ...(related.length
              ? [{
                  id: "related",
                  label: "関連データ",
                  count: related.reduce((n, r) => n + r.rows.length, 0),
                  content: (
                    <div className="stack-lg">
                      {related.map(({ rel, def: childDef, rows }) => (
                        <section key={rel.table} className="stack" style={{ gap: "0.5rem" }}>
                          <h3 style={{ fontSize: "var(--text-sm)" }}>{rel.label}<span className="muted mono" style={{ fontWeight: 400 }}> {rel.table}</span></h3>
                          {rows.length === 0 ? (
                            <EmptyState emoji="🔗" title={`${rel.label}はありません`} />
                          ) : (
                            <DataTable
                              caption={rel.label}
                              compact
                              rows={rows}
                              rowKey={(r) => r.id}
                              columns={childDef.fields.filter((f) => f.list && f.key !== rel.fk).map<Column<DataRecord>>((f, i) => ({
                                key: f.key,
                                header: f.label,
                                cell: (r) => (i === 0 ? <Link href={`/data/${rel.table}/${r.id}`}>{String(r.values[f.key] ?? "—")}</Link> : String(r.values[f.key] ?? "—")),
                              }))}
                            />
                          )}
                        </section>
                      ))}
                    </div>
                  ),
                }]
              : []),
          ]}
        />
      </Card>
    </div>
  );
}
