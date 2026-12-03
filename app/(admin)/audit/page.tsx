import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { applyMockState, getTableDef, listAudit } from "@/lib/data";
import { formatFullDateTime } from "@/lib/format";
import { Stack, Text } from "@/components/ui/Layout";

export const metadata = { title: "監査ログ" };

const OP = { create: { label: "作成", tone: "success" }, update: { label: "更新", tone: "info" }, delete: { label: "削除", tone: "danger" } } as const;

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const mock = await applyMockState((await searchParams).state);
  const rows = mock === "empty" ? [] : await listAudit();
  return (
    <Stack gap="lg">
      <PageHeader eyebrow="AUDIT" emoji="📜" title="監査ログ" description="書き込み操作の記録（日時・操作者・対象テーブル・主キー・操作種別）。変更前後の値は記録しません。" />
      <Card flush>
        {rows.length === 0 ? (
          <EmptyState emoji="📜" title="書き込みの記録はまだありません" />
        ) : (
          <DataTable
            caption="監査ログ"
            rows={rows}
            rowKey={(a) => a.id}
            columns={[
              { key: "at", header: "日時", cell: (a) => formatFullDateTime(a.at) },
              { key: "actor", header: "操作者", cell: (a) => a.actor },
              { key: "tbl", header: "対象テーブル", cell: (a) => <>{getTableDef(a.table)?.label} <Text mono tone="muted">{a.table}</Text></> },
              { key: "pk", header: "主キー", cell: (a) => <Text mono>{a.primaryKey}</Text> },
              { key: "op", header: "操作", cell: (a) => <Badge tone={OP[a.operation].tone}>{OP[a.operation].label}</Badge> },
            ]}
          />
        )}
      </Card>
    </Stack>
  );
}
