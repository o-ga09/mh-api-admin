import { HealthCard } from "@/components/health/HealthCard";
import { Card, CardHeader } from "@/components/ui/Card";
import { LineChart } from "@/components/ui/LineChart";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge, StatusDot } from "@/components/ui/Status";
import { Notice } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { applyMockState, getHealthDetail } from "@/lib/data";
import { formatDateTime, formatMs } from "@/lib/format";
import { healthKind } from "@/lib/status";

export const metadata = { title: "ヘルス" };

export default async function HealthPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  await applyMockState((await searchParams).state);
  const { checks, apiHistory, history, deployments, pods } = await getHealthDetail();
  const failing = deployments.filter((d) => d.status === "error");
  const last = apiHistory[apiHistory.length - 1];
  const peak = Math.max(...apiHistory.map((s) => s.responseMs ?? 0));

  return (
    <div className="stack-lg">
      <PageHeader eyebrow="HEALTH" emoji="🩺" title="ヘルス" description="Vercel Cron が 5 分間隔で取得した結果です。異常は画面表示のみで、通知は行いません。判定は 正常 / 異常 の 2 段階です。" />

      {failing.length ? <Notice tone="danger" title="異常な Deployment があります">{failing.map((d) => `${d.name}: ${d.note ?? "Ready ではありません"}`).join(" / ")}</Notice> : null}

      <div className="grid-cards">
        {checks.map((c) => <HealthCard key={c.key} check={c} />)}
      </div>

      <Card>
        <CardHeader title="API の応答時間" description={`api.mh-api.com /v1/health ・ 直近 48 時間（2 時間ごと）。現在 ${formatMs(last.responseMs)}、最大 ${formatMs(peak)}`} />
        <LineChart samples={apiHistory} label={`API の応答時間の推移（ミリ秒）。現在 ${last.responseMs} ミリ秒、期間内の最大 ${peak} ミリ秒`} />
      </Card>

      <div className="grid-2">
        <Card flush>
          <CardHeader title="Deployment" description="namespace: mh-api" />
          <DataTable
            caption="Deployment の状態"
            compact
            rows={deployments}
            rowKey={(d) => d.name}
            columns={[
              { key: "n", header: "名前", cell: (d) => <span className="mono" style={{ whiteSpace: "nowrap" }}>{d.name}</span> },
              { key: "r", header: "Ready", cell: (d) => <span style={{ whiteSpace: "nowrap" }}>{d.ready} / {d.desired}</span> },
              { key: "s", header: "状態", cell: (d) => <StatusBadge status={healthKind(d.status)} /> },
              { key: "note", header: "備考", cell: (d) => d.note ?? <span className="muted">—</span> },
            ]}
          />
        </Card>
        <Card flush>
          <CardHeader title="Pod" description="API / MCP / agent" />
          <DataTable
            caption="Pod の状態"
            compact
            rows={pods}
            rowKey={(p) => p.name}
            columns={[
              { key: "n", header: "名前", cell: (p) => <span className="mono">{p.name}</span> },
              { key: "ph", header: "Phase", cell: (p) => p.phase },
              { key: "rd", header: "Ready", cell: (p) => p.ready },
              { key: "rs", header: "再起動", align: "right", numeric: true, cell: (p) => p.restarts },
              { key: "s", header: "状態", cell: (p) => <StatusDot status={p.status} /> },
            ]}
          />
        </Card>
      </div>

      <Card flush>
        <CardHeader title="取得履歴" description="直近の取得結果（新しい順）" />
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
    </div>
  );
}
