"use client";

import Link from "next/link";
import { HealthCard } from "@/components/health/HealthCard";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Cluster, Grid, Stack, Text } from "@/components/ui/Layout";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader, SectionTitle } from "@/components/ui/PageHeader";
import { StatTile } from "@/components/ui/StatTile";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { UnconnectedBadge } from "@/components/ui/Unconnected";
import { getTableDef } from "@/lib/domain/schema";
import { formatDateTime } from "@/lib/format";
import { listJobs } from "@/lib/placeholder/jobs";
import { useAuditList } from "@/lib/queries/audit";
import { useHealth } from "@/lib/queries/health";
import { useStagingList } from "@/lib/queries/staging";
import { JOB_STATUS } from "@/lib/status";

const OP = { create: "作成", update: "更新", delete: "削除" } as const;

const PENDING = { status: "pending", pageSize: 1 } as const;
const RECENT_AUDIT = { pageSize: 4 };

export function DashboardView() {
  // 区画ごとに取得し、API が使えない区画だけをエラー表示にする（ダッシュボード全体は開けるようにする）
  const health = useHealth();
  const pending = useStagingList(PENDING);
  const audit = useAuditList(RECENT_AUDIT);
  const jobs = listJobs(); // 抽出ジョブは未接続（仮表示）
  const recentJobs = jobs.slice(0, 5);
  const failedJobs = jobs.filter((j) => j.status === "failed").length;
  const checks = health.data?.checks;
  // 未接続（仮表示の値）の項目の「異常」は実際の異常ではないので、検知の対象は実データだけ
  const abnormal = checks?.filter((c) => c.live && c.status === "error") ?? [];
  // 管理 API から取得できなかった実データの項目（異常とは断定できない）
  const unknown = checks?.filter((c) => c.live && c.status === "unknown") ?? [];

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
      ) : checks?.some((c) => c.live) ? (
        <Notice tone="success" title="接続済みの項目はすべて正常です">未接続の項目（仮表示の値）は判定の対象外です。</Notice>
      ) : null}

      <Stack as="section" aria-labelledby="health-h">
        <SectionTitle id="health-h">ヘルス概要</SectionTitle>
        {checks ? (
          <Grid>
            {checks.map((c) => (
              <HealthCard key={c.key} check={c} />
            ))}
          </Grid>
        ) : (
          <Card>{health.isError ? <ApiErrorState error={health.error} onRetry={() => health.refetch()} retrying={health.isFetching} /> : <LoadingState rows={3} />}</Card>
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
            <StatTile label="承認待ち" value={pending.data ? pending.data.total : "—"} unit={pending.data ? "件" : undefined} href="/staging" />
            <StatTile label="失敗したジョブ（未接続・仮表示の値）" value={failedJobs} unit="件" href="/extract/jobs" />
          </Grid>
          {pending.isError ? <Card><ApiErrorState error={pending.error} onRetry={() => pending.refetch()} retrying={pending.isFetching} /></Card> : null}
          <Card flush>
            <CardHeader title="最近の書き込み" description="監査ログの最新 4 件" actions={<ButtonLink variant="small" size="sm" href="/audit">監査ログ</ButtonLink>} />
            {audit.isError ? (
              <ApiErrorState error={audit.error} onRetry={() => audit.refetch()} retrying={audit.isFetching} />
            ) : !audit.data ? (
              <LoadingState rows={4} />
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
