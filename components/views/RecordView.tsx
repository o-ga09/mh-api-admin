"use client";

import { useQueries } from "@tanstack/react-query";
import { notFound } from "next/navigation";
import { RecordForm } from "@/components/data/RecordForm";
import { RelatedTables } from "@/components/data/RelatedTables";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Badge } from "@/components/ui/Badge";
import { Card } from "@/components/ui/Card";
import { Stack, Text } from "@/components/ui/Layout";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { ApiError } from "@/lib/api/errors";
import { getTableDef } from "@/lib/domain/schema";
import type { TableKey } from "@/lib/domain/types";
import { formatFullDateTime } from "@/lib/format";
import { adminApi } from "@/lib/queries/client";
import { RELATED_LIMIT, useRecord } from "@/lib/queries/data";
import { keys } from "@/lib/queries/keys";

export function RecordView({ table, id }: { table: TableKey; id: number }) {
  const def = getTableDef(table)!;
  const loaded = useRecord(table, id);
  const record = loaded.data;

  const businessId = record ? (def.businessIdKey ? String(record.values[def.businessIdKey] ?? "") : String(record.id)) : "";
  const relations = def.relations ?? [];
  // 子テーブルごとに取得し、失敗した表だけをエラー表示にする
  const related = useQueries({
    queries: relations.map((rel) => ({
      queryKey: keys.related(rel.table, rel.fk, businessId),
      queryFn: () => adminApi.listData(rel.table, { filters: { [rel.fk]: businessId }, pageSize: RELATED_LIMIT }),
      enabled: Boolean(record),
    })),
  });

  if (loaded.error instanceof ApiError && loaded.error.status === 404) notFound();
  if (!record) {
    return (
      <Stack gap="lg">
        <PageHeader eyebrow={`${table.toUpperCase()} #${id}`} emoji={def.emoji} title="データ編集" breadcrumbs={[{ label: "データ管理", href: "/data" }, { label: def.label, href: `/data/${table}` }, { label: `#${id}` }]} />
        <Card>{loaded.isError ? <ApiErrorState error={loaded.error} onRetry={() => loaded.refetch()} retrying={loaded.isFetching} /> : <LoadingState rows={6} />}</Card>
      </Stack>
    );
  }

  const title = String(record.values[def.nameKey] ?? `#${record.id}`);
  const groups = relations.map((rel, i) => ({ rel, def: getTableDef(rel.table)!, query: related[i] }));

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
            { id: "basic", label: "基本情報", content: <RecordForm tableKey={table} fields={def.fields} initial={record.values} mode="edit" recordId={record.id} confirmKey={businessId} deleted={Boolean(record.deletedAt)} /> },
            ...(groups.length
              ? [{
                  id: "related",
                  label: "関連データ",
                  count: groups.reduce((n, g) => n + (g.query.data?.total ?? 0), 0),
                  content: <RelatedTables groups={groups} />,
                }]
              : []),
          ]}
        />
      </Card>
    </Stack>
  );
}
