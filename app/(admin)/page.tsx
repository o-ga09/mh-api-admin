import Link from "next/link";
import { HealthCard } from "@/components/health/HealthCard";
import { ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Cluster, Grid, Stack, Text } from "@/components/ui/Layout";
import { SectionTitle } from "@/components/ui/PageHeader";
import { StatTile } from "@/components/ui/StatTile";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { UnconnectedBadge } from "@/components/ui/Unconnected";
import { attempt } from "@/lib/api/attempt";
import { getHealthChecks, getTableDef, listAudit, listJobs, listStaging } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { JOB_STATUS } from "@/lib/status";

export const metadata = { title: "ダッシュボード" };

const OP = { create: "作成", update: "更新", delete: "削除" } as const;

export default async function DashboardPage() {
  // 区画ごとに取得し、API が使えない区画だけをエラー表示にする（ダッシュボード全体は開けるようにする）
  const [checks, pending, audit, jobs] = await Promise.all([
    attempt(getHealthChecks),
    attempt(() => listStaging({ status: "pending", pageSize: 1 })),
    attempt(() => listAudit({ pageSize: 4 })),
    listJobs(), // 抽出ジョブは未接続（モック）
  ]);
  const recentJobs = jobs.slice(0, 5);
  const failedJobs = jobs.filter((j) => j.status === "failed").length;
  // 未接続（モック値）の項目の「異常」は実際の異常ではないので、検知の対象は実データだけ
  const abnormal = checks.ok ? checks.data.filter((c) => c.live && c.status === "error") : [];
  // 管理 API から取得できなかった実データの項目（異常とは断定できない）
  const unknown = checks.ok ? checks.data.filter((c) => c.live && c.status === "unknown") : [];

  return (
    <Stack gap="lg">
      <PageHeader eyebrow="DASHBOARD" emoji="📊" title="ダッシュボード" description="MH-API の稼働状態と、抽出・承認の進み具合をひと目で確認します。" actions={<ButtonLink variant="secondary" size="sm" href="/health">ヘルス詳細</ButtonLink>} />

      {abnormal.length ? (
        <Notice tone="danger" title={`異常を ${abnormal.length} 件検知しています`}>
          {abnormal.map((c) => `${c.label}: ${c.error ?? c.summary}`).join(" / ")}（通知は行いません。画面でご確認ください）
        </Notice>
      ) : unknown.length ? (
        <Notice tone="warning" title="接続済みの項目を取得できませんでした">
          {unknown.map((c) => `${c.label}: ${c.error ?? c.summary}`).join(" / ")}
        </Notice>
      ) : checks.ok && checks.data.some((c) => c.live) ? (
        <Notice tone="success" title="接続済みの項目はすべて正常です">未接続の項目（モック値）は判定の対象外です。</Notice>
      ) : null}

      <Stack as="section" aria-labelledby="health-h">
        <SectionTitle id="health-h">ヘルス概要</SectionTitle>
        {checks.ok ? (
          <Grid>
            {checks.data.map((c) => (
              <HealthCard key={c.key} check={c} />
            ))}
          </Grid>
        ) : (
          <Card><ApiErrorState error={checks.error} /></Card>
        )}
      </Stack>

      <Grid variant="two">
        <Card flush>
          <CardHeader title="直近の抽出ジョブ" description="最新 5 件（抽出ジョブ API は未接続）" actions={<Cluster tight><UnconnectedBadge /><ButtonLink variant="small" size="sm" href="/extract/jobs">すべて見る</ButtonLink></Cluster>} />
          {recentJobs.length === 0 ? (
            <EmptyState emoji="📷" title="抽出ジョブはまだありません" actions={<ButtonLink variant="brand" size="sm" href="/extract/upload">素材をアップロード</ButtonLink>}>
              画像・動画をアップロードすると、ここに進行状況が出ます。
            </EmptyState>
          ) : (
            <DataTable
              caption="直近の抽出ジョブ"
              compact
              rows={recentJobs}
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
            {pending.ok ? <StatTile label="承認待ち" value={pending.data.total} unit="件" href="/staging" /> : <StatTile label="承認待ち" value="—" href="/staging" />}
            <StatTile label="失敗したジョブ（未接続・モック値）" value={failedJobs} unit="件" href="/extract/jobs" />
          </Grid>
          {pending.ok ? null : <Card><ApiErrorState error={pending.error} /></Card>}
          <Card flush>
            <CardHeader title="最近の書き込み" description="監査ログの最新 4 件" actions={<ButtonLink variant="small" size="sm" href="/audit">監査ログ</ButtonLink>} />
            {!audit.ok ? (
              <ApiErrorState error={audit.error} />
            ) : audit.data.items.length === 0 ? (
              <EmptyState emoji="📜" title="書き込みの記録はまだありません" />
            ) : (
              <DataTable
                caption="最近の書き込み"
                compact
                rows={audit.data.items}
                rowKey={(a) => a.id}
                columns={[
                  { key: "at", header: "日時", cell: (a) => formatDateTime(a.at) },
                  { key: "op", header: "操作", cell: (a) => OP[a.operation] },
                  { key: "tgt", header: "対象", cell: (a) => <Text mono>{getTableDef(a.table)?.label ?? a.table} / {a.primaryKey}</Text> },
                ]}
              />
            )}
          </Card>
        </Stack>
      </Grid>
    </Stack>
  );
}
