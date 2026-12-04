"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import Link from "next/link";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Stack, Text } from "@/components/ui/Layout";
import { LoadingState } from "@/components/ui/LoadingState";
import { SectionTitle } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import { DataTable, type Column } from "@/components/ui/Table";
import type { DataRecord, Page, RelationDef, TableDef } from "@/lib/domain/types";

export interface RelatedGroup {
  rel: RelationDef;
  def: TableDef;
  query: UseQueryResult<Page<DataRecord>>;
}

const show = (v: unknown) => (v === null || v === undefined || v === "" ? "—" : String(v));

/** 親レコードに紐づく子テーブルの一覧（子テーブルごとに取得し、失敗した表だけをエラー表示にする） */
export function RelatedTables({ groups }: { groups: RelatedGroup[] }) {
  return (
    <Stack gap="lg">
      {groups.map(({ rel, def, query }) => (
        <Stack key={rel.table} as="section" gap="sm">
          <SectionTitle level={3} hint={rel.table}>{rel.label}</SectionTitle>
          {query.isError ? (
            <ApiErrorState error={query.error} onRetry={() => query.refetch()} retrying={query.isFetching} />
          ) : !query.data ? (
            <LoadingState rows={2} />
          ) : query.data.items.length === 0 ? (
            <EmptyState emoji="🔗" title={`${rel.label}はありません`} />
          ) : (
            <>
              <DataTable
                caption={rel.label}
                compact
                rows={query.data.items}
                rowKey={(r) => r.id}
                columns={def.fields.filter((f) => f.list && f.key !== rel.fk).map<Column<DataRecord>>((f, i) => ({
                  key: f.key,
                  header: f.label,
                  cell: (r) => (i === 0 ? <Link href={`/data/${rel.table}/${r.id}`}>{show(r.values[f.key])}</Link> : show(r.values[f.key])),
                }))}
              />
              {query.data.total > query.data.items.length ? <Text tone="muted" small>全 {query.data.total} 件のうち先頭 {query.data.items.length} 件を表示しています。</Text> : null}
            </>
          )}
        </Stack>
      ))}
    </Stack>
  );
}
