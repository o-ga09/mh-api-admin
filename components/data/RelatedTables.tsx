import Link from "next/link";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { EmptyState } from "@/components/ui/States";
import { Stack, Text } from "@/components/ui/Layout";
import { SectionTitle } from "@/components/ui/PageHeader";
import { DataTable, type Column } from "@/components/ui/Table";
import type { Result } from "@/lib/api/attempt";
import type { DataRecord, Page, RelationDef, TableDef } from "@/lib/data";

export interface RelatedGroup {
  rel: RelationDef;
  def: TableDef;
  result: Result<Page<DataRecord>>;
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

/** 親レコードに紐づく子テーブルの一覧（子テーブルごとに取得し、失敗した表だけをエラー表示にする） */
export function RelatedTables({ groups }: { groups: RelatedGroup[] }) {
  return (
    <Stack gap="lg">
      {groups.map(({ rel, def, result }) => (
        <Stack key={rel.table} as="section" gap="sm">
          <SectionTitle level={3} hint={rel.table}>{rel.label}</SectionTitle>
          {!result.ok ? (
            <ApiErrorState error={result.error} />
          ) : result.data.items.length === 0 ? (
            <EmptyState emoji="🔗" title={`${rel.label}はありません`} />
          ) : (
            <>
              <DataTable
                caption={rel.label}
                compact
                rows={result.data.items}
                rowKey={(r) => r.id}
                columns={def.fields.filter((f) => f.list && f.key !== rel.fk).map<Column<DataRecord>>((f, i) => ({
                  key: f.key,
                  header: f.label,
                  cell: (r) => (i === 0 ? <Link href={`/data/${rel.table}/${r.id}`}>{show(r.values[f.key])}</Link> : show(r.values[f.key])),
                }))}
              />
              {result.data.total > result.data.items.length ? <Text tone="muted" small>全 {result.data.total} 件のうち先頭 {result.data.items.length} 件を表示しています。</Text> : null}
            </>
          )}
        </Stack>
      ))}
    </Stack>
  );
}
