"use client";

import { HealthCard } from "@/components/health/HealthCard";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge, StatusDot } from "@/components/ui/Status";
import { Notice } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { LoadingState } from "@/components/ui/LoadingState";
import { useHealth } from "@/lib/queries/health";
import { formatDateTime } from "@/lib/format";
import { healthKind } from "@/lib/status";
import { Grid, Stack, Text } from "@/components/ui/Layout";

const DESCRIPTION = "API・データベース・ストレージ（R2）・実行基盤（k3s の Pod / Deployment）の状態を、画面を開いた時点で取得して表示します。30 秒以内の再表示は同じ結果を使います。履歴は保存せず、異常は画面表示のみで通知は行いません。";

export function HealthView() {
  const health = useHealth();
  if (!health.data) {
    return (
      <Stack gap="lg">
        <PageHeader eyebrow="HEALTH" emoji="🩺" title="ヘルス" description={DESCRIPTION} />
        <Card>{health.isError ? <ApiErrorState error={health.error} onRetry={() => health.refetch()} retrying={health.isFetching} /> : <LoadingState />}</Card>
      </Stack>
    );
  }
  const { checks, cluster } = health.data;
  const k8s = checks.find((c) => c.key === "k8s");
  const failing = cluster?.deployments.filter((d) => d.status === "error") ?? [];

  return (
    <Stack gap="lg">
      <PageHeader eyebrow="HEALTH" emoji="🩺" title="ヘルス" description={DESCRIPTION} />

      {failing.length ? <Notice tone="danger" title="異常な Deployment があります">{failing.map((d) => `${d.name}: ${d.note ?? "Ready ではありません"}`).join(" / ")}</Notice> : null}

      <Grid>
        {checks.map((c) => <HealthCard key={c.key} check={c} />)}
      </Grid>

      {cluster ? (
        <Grid variant="two">
          <Card flush>
            <CardHeader title="Deployment" description={`namespace: ${cluster.namespace}`} />
            <DataTable
              caption="Deployment の状態"
              compact
              rows={cluster.deployments}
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
            <CardHeader title="Pod" description={`namespace: ${cluster.namespace}`} />
            <DataTable
              caption="Pod の状態"
              compact
              rows={cluster.pods}
              rowKey={(p) => p.name}
              columns={[
                { key: "n", header: "名前", cell: (p) => <Text mono>{p.name}</Text> },
                { key: "ph", header: "Phase", cell: (p) => p.phase },
                { key: "rd", header: "Ready", cell: (p) => p.ready },
                { key: "rs", header: "再起動", align: "right", numeric: true, cell: (p) => p.restarts },
                { key: "st", header: "開始", cell: (p) => formatDateTime(p.startedAt) },
                { key: "s", header: "状態", cell: (p) => <StatusDot status={p.status} label={p.note ? `異常: ${p.note}` : undefined} /> },
              ]}
            />
          </Card>
        </Grid>
      ) : (
        <Notice tone="warning" title="Deployment / Pod の一覧を取得していません">{k8s?.error ?? k8s?.summary}</Notice>
      )}
    </Stack>
  );
}
