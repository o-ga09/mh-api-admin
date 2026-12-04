import { redirect } from "next/navigation";
import { AuditToolbar } from "@/components/audit/AuditToolbar";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { attempt } from "@/lib/api/attempt";
import { TABLES, getTableDef, listAudit } from "@/lib/data";
import { formatFullDateTime } from "@/lib/format";
import { first, pageParam, type SearchParams } from "@/lib/search-params";
import { Stack, Text } from "@/components/ui/Layout";

export const metadata = { title: "監査ログ" };

const PAGE_SIZE = 20;
const OP = { create: { label: "作成", tone: "success" }, update: { label: "更新", tone: "info" }, delete: { label: "削除", tone: "danger" } } as const;
const isOp = (v: string | undefined): v is keyof typeof OP => v === "create" || v === "update" || v === "delete";

export default async function AuditPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const table = first(sp.table) ?? "";
  const operationRaw = first(sp.operation);
  const operation = isOp(operationRaw) ? operationRaw : undefined;
  const actor = first(sp.actor)?.trim().slice(0, 255) ?? "";
  const page = pageParam(sp.page);
  const hasFilter = Boolean(table || operation || actor);

  const hrefFor = (p: number) => {
    const qs = new URLSearchParams();
    if (table) qs.set("table", table);
    if (operation) qs.set("operation", operation);
    if (actor) qs.set("actor", actor);
    qs.set("page", String(Math.max(1, p)));
    return `/audit?${qs}`;
  };

  const listed = await attempt(() => listAudit({ table: table || undefined, operation, actor: actor || undefined, page, pageSize: PAGE_SIZE }));
  if (listed.ok && listed.data.items.length === 0 && listed.data.total > 0 && page > 1) redirect(hrefFor(Math.ceil(listed.data.total / PAGE_SIZE)));

  return (
    <Stack gap="lg">
      <PageHeader eyebrow="AUDIT" emoji="📜" title="監査ログ" description="書き込み操作の記録（日時・操作者・対象テーブル・主キー・操作種別）。変更前後の値は記録しません。" />
      <Card flush>
        <AuditToolbar tables={TABLES} table={table} operation={operation ?? ""} actor={actor} hasFilter={hasFilter} />
        {!listed.ok ? (
          <ApiErrorState error={listed.error} />
        ) : listed.data.items.length === 0 ? (
          <EmptyState emoji={hasFilter ? "🔎" : "📜"} title={hasFilter ? "条件に一致する記録がありません" : "書き込みの記録はまだありません"} actions={hasFilter ? <ButtonLink variant="secondary" size="sm" href="/audit">条件をクリア</ButtonLink> : undefined} />
        ) : (
          <>
            <DataTable
              caption="監査ログ"
              rows={listed.data.items}
              rowKey={(a) => a.id}
              columns={[
                { key: "at", header: "日時", cell: (a) => formatFullDateTime(a.at) },
                { key: "actor", header: "操作者", cell: (a) => a.actor },
                { key: "tbl", header: "対象テーブル", cell: (a) => <>{getTableDef(a.table)?.label} <Text mono tone="muted">{a.table}</Text></> },
                { key: "pk", header: "主キー", cell: (a) => <Text mono>{a.primaryKey}</Text> },
                { key: "op", header: "操作", cell: (a) => <Badge tone={OP[a.operation].tone}>{OP[a.operation].label}</Badge> },
                { key: "via", header: "経路", cell: (a) => <Text tone="muted" small>{a.stagingId ? `承認 #${a.stagingId}` : "手入力"}</Text> },
              ]}
            />
            <Pagination page={listed.data.page} pageSize={listed.data.pageSize} total={listed.data.total} hrefFor={hrefFor} />
          </>
        )}
      </Card>
    </Stack>
  );
}
