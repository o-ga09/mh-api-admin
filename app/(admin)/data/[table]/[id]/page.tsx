import { notFound } from "next/navigation";
import { RecordForm } from "@/components/data/RecordForm";
import { RelatedTables } from "@/components/data/RelatedTables";
import { Stack, Text } from "@/components/ui/Layout";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { attempt } from "@/lib/api/attempt";
import { getRecord, getTableDef, isTableKey, listRelated } from "@/lib/data";
import { formatFullDateTime } from "@/lib/format";

export const metadata = { title: "データ編集" };

export default async function RecordPage({ params }: { params: Promise<{ table: string; id: string }> }) {
  const { table, id } = await params;
  if (!isTableKey(table)) notFound();
  const def = getTableDef(table)!;
  const rowId = Number(id);
  if (!Number.isInteger(rowId) || rowId < 1) notFound();

  const loaded = await attempt(() => getRecord(table, rowId));
  if (!loaded.ok) {
    return (
      <Stack gap="lg">
        <PageHeader eyebrow={`${table.toUpperCase()} #${rowId}`} emoji={def.emoji} title="データ編集" breadcrumbs={[{ label: "データ管理", href: "/data" }, { label: def.label, href: `/data/${table}` }, { label: `#${rowId}` }]} />
        <Card><ApiErrorState error={loaded.error} /></Card>
      </Stack>
    );
  }
  const record = loaded.data;
  if (!record) notFound();

  const title = String(record.values[def.nameKey] ?? `#${record.id}`);
  const businessId = def.businessIdKey ? String(record.values[def.businessIdKey] ?? "") : String(record.id);

  const related = await Promise.all(
    (def.relations ?? []).map(async (rel) => ({ rel, def: getTableDef(rel.table)!, result: await attempt(() => listRelated(rel.table, rel.fk, businessId)) })),
  );

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow={`${table.toUpperCase()} #${record.id}`}
        emoji={def.emoji}
        title={title}
        description={<>業務 ID: <Text mono>{businessId}</Text> ・ 作成 {formatFullDateTime(record.createdAt)} ・ 更新 {formatFullDateTime(record.updatedAt)}</>}
        breadcrumbs={[{ label: "データ管理", href: "/data" }, { label: def.label, href: `/data/${table}` }, { label: title }]}
        actions={record.deletedAt ? <Badge tone="neutral">削除済 {formatFullDateTime(record.deletedAt)}</Badge> : undefined}
      />
      <Card>
        <Tabs
          items={[
            { id: "basic", label: "基本情報", content: <RecordForm tableKey={table} tableLabel={def.label} fields={def.fields} initial={record.values} mode="edit" recordId={record.id} confirmKey={businessId} deleted={Boolean(record.deletedAt)} /> },
            ...(related.length
              ? [{
                  id: "related",
                  label: "関連データ",
                  count: related.reduce((n, r) => n + (r.result.ok ? r.result.data.total : 0), 0),
                  content: <RelatedTables groups={related} />,
                }]
              : []),
          ]}
        />
      </Card>
    </Stack>
  );
}
