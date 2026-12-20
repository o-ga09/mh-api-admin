"use client";

import { Plus, ScanSearch } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { RecordToolbar } from "@/components/data/RecordToolbar";
import { ExtractReaderModal } from "@/components/extract/reader/ExtractReaderModal";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Badge } from "@/components/ui/Badge";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Cluster, Stack, Text } from "@/components/ui/Layout";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState } from "@/components/ui/States";
import { DataTable, type Column } from "@/components/ui/Table";
import { getTableDef } from "@/lib/domain/schema";
import type { DataRecord, TableKey } from "@/lib/domain/types";
import { formatDateTime } from "@/lib/format";
import { useRecords } from "@/lib/queries/data";
import { useClampPage } from "@/lib/use-clamp-page";

const PAGE_SIZE = 20;

interface Props {
  table: TableKey;
  q: string;
  includeDeleted: boolean;
  /** select フィルタの現在値（キー = API 上の項目名。空は指定なし） */
  filters: Record<string, string>;
  page: number;
  /** ページ送りのリンクに引き継ぐ、現在のクエリ文字列の値（page 以外） */
  search: Record<string, string>;
}

export function TableListView({ table, q, includeDeleted, filters, page, search }: Props) {
  const def = getTableDef(table)!;
  const [readerOpen, setReaderOpen] = useState(false);
  const selectFields = def.fields.filter((f) => f.type === "select" && f.list);
  const active = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
  const hasFilter = Boolean(q || includeDeleted || Object.keys(active).length);

  const hrefFor = (p: number) => {
    const qs = new URLSearchParams(search);
    qs.set("page", String(Math.max(1, p)));
    return `/data/${table}?${qs}`;
  };

  const listed = useRecords(table, { q, includeDeleted, filters: active, page, pageSize: PAGE_SIZE });
  useClampPage(listed.data, page, hrefFor);

  const columns: Column<DataRecord>[] = [
    ...def.fields.filter((f) => f.list).map<Column<DataRecord>>((f, i) => ({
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
        actions={
          <Cluster>
            <Button variant="secondary" leadingIcon={<ScanSearch size={16} />} onClick={() => setReaderOpen(true)}>
              素材から読み取る
            </Button>
            <ButtonLink variant="brand" href={`/data/${table}/new`} leadingIcon={<Plus size={16} />}>
              新規作成
            </ButtonLink>
          </Cluster>
        }
      />
      <ExtractReaderModal open={readerOpen} onClose={() => setReaderOpen(false)} fallbackResource={table} />
      <Card flush>
        <RecordToolbar label={def.label} clearHref={`/data/${table}`} q={q} includeDeleted={includeDeleted} selectFields={selectFields} selected={filters} hasFilter={hasFilter} />
        {listed.isError ? (
          <ApiErrorState error={listed.error} onRetry={() => listed.refetch()} retrying={listed.isFetching} />
        ) : !listed.data ? (
          <LoadingState />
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
