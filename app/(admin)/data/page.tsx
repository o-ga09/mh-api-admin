import Link from "next/link";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { DataTable } from "@/components/ui/Table";
import { attempt } from "@/lib/api/attempt";
import { TABLES, countRecords } from "@/lib/data";
import { Stack, Text } from "@/components/ui/Layout";

export const metadata = { title: "データ管理" };

export default async function DataIndexPage() {
  const counts = await attempt(countRecords);
  return (
    <Stack gap="lg">
      <PageHeader eyebrow="DATA" emoji="🗃️" title="データ管理" description="MH-API の各テーブルを一覧・検索し、作成・更新・削除します。書き込みの前には必ず差分を確認します。" />
      <Card flush>
        {counts.ok ? (
          <DataTable
            caption="データ種別の一覧"
            rows={[...TABLES]}
            rowKey={(t) => t.key}
            columns={[
              { key: "name", header: "種別", cell: (t) => <Link href={`/data/${t.key}`}><span aria-hidden="true">{t.emoji} </span>{t.label}</Link> },
              { key: "table", header: "テーブル", cell: (t) => <Text mono tone="muted">{t.key}</Text> },
              { key: "desc", header: "内容", cell: (t) => t.description },
              { key: "count", header: "件数", align: "right", numeric: true, cell: (t) => counts.data[t.key] },
            ]}
          />
        ) : (
          <ApiErrorState error={counts.error} />
        )}
      </Card>
    </Stack>
  );
}
