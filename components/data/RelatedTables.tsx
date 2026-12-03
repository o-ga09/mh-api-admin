import Link from "next/link";
import { EmptyState } from "@/components/ui/States";
import { Stack } from "@/components/ui/Layout";
import { SectionTitle } from "@/components/ui/PageHeader";
import { DataTable, type Column } from "@/components/ui/Table";
import type { DataRecord, RelationDef, TableDef } from "@/lib/data";

export interface RelatedGroup {
  rel: RelationDef;
  def: TableDef;
  rows: DataRecord[];
}

/** 親レコードに紐づく子テーブルの一覧 */
export function RelatedTables({ groups }: { groups: RelatedGroup[] }) {
  return (
    <Stack gap="lg">
      {groups.map(({ rel, def, rows }) => (
        <Stack key={rel.table} as="section" gap="sm">
          <SectionTitle level={3} hint={rel.table}>{rel.label}</SectionTitle>
          {rows.length === 0 ? (
            <EmptyState emoji="🔗" title={`${rel.label}はありません`} />
          ) : (
            <DataTable
              caption={rel.label}
              compact
              rows={rows}
              rowKey={(r) => r.id}
              columns={def.fields.filter((f) => f.list && f.key !== rel.fk).map<Column<DataRecord>>((f, i) => ({
                key: f.key,
                header: f.label,
                cell: (r) => (i === 0 ? <Link href={`/data/${rel.table}/${r.id}`}>{String(r.values[f.key] ?? "—")}</Link> : String(r.values[f.key] ?? "—")),
              }))}
            />
          )}
        </Stack>
      ))}
    </Stack>
  );
}
