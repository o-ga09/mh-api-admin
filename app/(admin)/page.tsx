import Link from "next/link";
import { HealthCard } from "@/components/health/HealthCard";
import { ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Grid, Stack, Text } from "@/components/ui/Layout";
import { SectionTitle } from "@/components/ui/PageHeader";
import { StatTile } from "@/components/ui/StatTile";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { applyMockState, getDashboard, getTableDef } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { JOB_STATUS } from "@/lib/status";

export const metadata = { title: "ダッシュボード" };

const OP = { create: "作成", update: "更新", delete: "削除" } as const;

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  const mock = await applyMockState(state);
  const data = await getDashboard();
  const abnormal = data.checks.filter((c) => c.status === "error");
  const jobs = mock === "empty" ? [] : data.recentJobs;

  return (
    <Stack gap="lg">
      <PageHeader eyebrow="DASHBOARD" emoji="📊" title="ダッシュボード" description="MH-API の稼働状態と、抽出・承認の進み具合をひと目で確認します。" actions={<ButtonLink variant="secondary" size="sm" href="/health">ヘルス詳細</ButtonLink>} />

      {abnormal.length ? (
        <Notice tone="danger" title={`異常を ${abnormal.length} 件検知しています`}>
          {abnormal.map((c) => `${c.label}: ${c.error ?? c.summary}`).join(" / ")}（通知は行いません。画面でご確認ください）
        </Notice>
      ) : (
        <Notice tone="success" title="すべての項目が正常です" />
      )}

      <Stack as="section" aria-labelledby="health-h">
        <SectionTitle id="health-h">ヘルス概要</SectionTitle>
        <Grid>
          {data.checks.map((c) => (
            <HealthCard key={c.key} check={c} />
          ))}
        </Grid>
      </Stack>

      <Grid variant="two">
        <Card flush>
          <CardHeader title="直近の抽出ジョブ" description="最新 5 件" actions={<ButtonLink variant="small" size="sm" href="/extract/jobs">すべて見る</ButtonLink>} />
          {jobs.length === 0 ? (
            <EmptyState emoji="📷" title="抽出ジョブはまだありません" actions={<ButtonLink variant="brand" size="sm" href="/extract/upload">素材をアップロード</ButtonLink>}>
              画像・動画をアップロードすると、ここに進行状況が出ます。
            </EmptyState>
          ) : (
            <DataTable
              caption="直近の抽出ジョブ"
              compact
              rows={jobs}
              rowKey={(j) => j.id}
              columns={[
                { key: "src", header: "素材", cell: (j) => <Link href={`/extract/jobs/${j.id}`}>{j.sourceName}</Link> },
                { key: "tbl", header: "対象", cell: (j) => getTableDef(j.targetTable)?.label },
                { key: "st", header: "状態", cell: (j) => <StatusBadge status={JOB_STATUS[j.status].kind} label={JOB_STATUS[j.status].label} /> },
              ]}
            />
          )}
        </Card>

        <Stack>
          <Grid variant="pair">
            <StatTile label="承認待ち" value={mock === "empty" ? 0 : data.pendingApprovals} unit="件" href="/staging" />
            <StatTile label="失敗したジョブ" value={mock === "empty" ? 0 : data.failedJobs} unit="件" href="/extract/jobs" />
          </Grid>
          <Card flush>
            <CardHeader title="最近の書き込み" description="監査ログの最新 4 件" actions={<ButtonLink variant="small" size="sm" href="/audit">監査ログ</ButtonLink>} />
            <DataTable
              caption="最近の書き込み"
              compact
              rows={data.recentAudit}
              rowKey={(a) => a.id}
              columns={[
                { key: "at", header: "日時", cell: (a) => formatDateTime(a.at) },
                { key: "op", header: "操作", cell: (a) => OP[a.operation] },
                { key: "tgt", header: "対象", cell: (a) => <Text mono>{getTableDef(a.table)?.label} / {a.primaryKey}</Text> },
              ]}
            />
          </Card>
        </Stack>
      </Grid>
    </Stack>
  );
}
