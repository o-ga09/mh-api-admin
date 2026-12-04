"use client";

import { HealthCard } from "@/components/health/HealthCard";
import { Card, CardHeader } from "@/components/ui/Card";
import { LineChart } from "@/components/ui/LineChart";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge, StatusDot } from "@/components/ui/Status";
import { Notice } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { UnconnectedBadge, UnconnectedNotice } from "@/components/ui/Unconnected";
import { LoadingState } from "@/components/ui/LoadingState";
import { useHealth } from "@/lib/queries/health";
import { formatDateTime, formatMs } from "@/lib/format";
import { healthKind } from "@/lib/status";
import { Grid, Stack, Text } from "@/components/ui/Layout";

export function HealthView() {
  const health = useHealth();
  if (!health.data) {
    return (
      <Stack gap="lg">
        <PageHeader eyebrow="HEALTH" emoji="🩺" title="ヘルス" description="MH-API の稼働状態です。" />
        <Card>{health.isError ? <ApiErrorState error={health.error} onRetry={() => health.refetch()} retrying={health.isFetching} /> : <LoadingState />}</Card>
      </Stack>
    );
  }
  const { checks, apiHistory, history, deployments, pods } = health.data;
  // 管理 API に繋がっているのはデータベースの死活だけ。ほかはモック値なので、異常の検知・通知の対象にしない（Issue #16 で接続する）
  const failing = deployments.filter((d) => d.status === "error");
  const last = apiHistory[apiHistory.length - 1];
  const peak = Math.max(...apiHistory.map((s) => s.responseMs ?? 0));

  return (
    <Stack gap="lg">
      <PageHeader eyebrow="HEALTH" emoji="🩺" title="ヘルス" description="データベースの接続可否だけを、開いた時点の管理 API の応答で表示します。Vercel Cron による 5 分間隔の取得・履歴・Deployment / Pod は未接続です。異常は画面表示のみで、通知は行いません。" />

      <UnconnectedNotice title="データベース以外の項目は未接続です（Issue #16 で対応）">API の死活・ストレージ（R2）・実行基盤、応答時間の推移、Deployment / Pod、取得履歴は固定のモック値です。</UnconnectedNotice>

      {failing.length ? <Notice tone="warning" title="（モック値）異常な Deployment があります">{failing.map((d) => `${d.name}: ${d.note ?? "Ready ではありません"}`).join(" / ")}</Notice> : null}

      <Grid>
        {checks.map((c) => <HealthCard key={c.key} check={c} />)}
      </Grid>

      <Card>
        <CardHeader title="API の応答時間" actions={<UnconnectedBadge />} description={`api.mh-api.com /v1/health ・ 直近 48 時間（2 時間ごと）。現在 ${formatMs(last.responseMs)}、最大 ${formatMs(peak)}`} />
        <LineChart samples={apiHistory} label={`API の応答時間の推移（ミリ秒）。現在 ${last.responseMs} ミリ秒、期間内の最大 ${peak} ミリ秒`} />
      </Card>

      <Grid variant="two">
        <Card flush>
          <CardHeader title="Deployment" description="namespace: mh-api" actions={<UnconnectedBadge />} />
          <DataTable
            caption="Deployment の状態"
            compact
            rows={deployments}
            rowKey={(d) => d.name}
            columns={[
              { key: "n", header: "名前", cell: (d) => <Text mono nowrap>{d.name}</Text> },
              { key: "r", header: "Ready", cell: (d) => <Text nowrap>{d.ready} / {d.desired}</Text> },
              { key: "s", header: "状態", cell: (d) => <StatusBadge status={healthKind(d.status)} /> },
              { key: "note", header: "備考", cell: (d) => d.note ?? <Text tone="muted">—</Text> },
            ]}
          />
        </Card>
        <Card flush>
          <CardHeader title="Pod" description="API / MCP / agent" actions={<UnconnectedBadge />} />
          <DataTable
            caption="Pod の状態"
            compact
            rows={pods}
            rowKey={(p) => p.name}
            columns={[
              { key: "n", header: "名前", cell: (p) => <Text mono>{p.name}</Text> },
              { key: "ph", header: "Phase", cell: (p) => p.phase },
              { key: "rd", header: "Ready", cell: (p) => p.ready },
              { key: "rs", header: "再起動", align: "right", numeric: true, cell: (p) => p.restarts },
              { key: "s", header: "状態", cell: (p) => <StatusDot status={p.status} /> },
            ]}
          />
        </Card>
      </Grid>

      <Card flush>
        <CardHeader title="取得履歴" description="直近の取得結果（新しい順）" actions={<UnconnectedBadge />} />
        <DataTable
          caption="取得履歴"
          compact
          rows={history}
          rowKey={(h) => `${h.key}-${h.at}`}
          columns={[
            { key: "at", header: "取得日時", cell: (h) => formatDateTime(h.at) },
            { key: "k", header: "項目", cell: (h) => h.label },
            { key: "s", header: "状態", cell: (h) => <StatusBadge status={healthKind(h.status)} /> },
            { key: "ms", header: "応答時間", align: "right", numeric: true, cell: (h) => formatMs(h.responseMs) },
          ]}
        />
      </Card>
    </Stack>
  );
}
