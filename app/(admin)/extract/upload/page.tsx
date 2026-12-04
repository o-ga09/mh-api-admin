import Link from "next/link";
import { UploadForm } from "@/components/extract/UploadForm";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { DataTable } from "@/components/ui/Table";
import { UnconnectedBadge } from "@/components/ui/Unconnected";
import { TABLES } from "@/lib/domain/schema";
import { listJobs } from "@/lib/placeholder/jobs";
import { formatDateTime } from "@/lib/format";
import { JOB_STATUS } from "@/lib/status";
import { Grid, Stack, Text } from "@/components/ui/Layout";

export const metadata = { title: "素材アップロード" };

export default function UploadPage() {
  const jobs = listJobs().slice(0, 4);
  return (
    <Stack gap="lg">
      <PageHeader eyebrow="EXTRACT" emoji="📷" title="素材アップロード" description="ゲームの画像・動画をアップロードし、Vertex AI でデータ候補を抽出します。結果は承認待ちに入り、承認するまで本番 DB には反映されません。" />
      <Grid variant="two">
        <Card>
          <CardHeader title="素材を選ぶ" />
          <UploadForm tables={TABLES.map((t) => ({ key: t.key, label: t.label }))} />
        </Card>
        <Card flush>
          <CardHeader title="最近のジョブ" description="抽出ジョブは未接続（モック値）" actions={<><UnconnectedBadge /><Link href="/extract/jobs">一覧へ</Link></>} />
          <DataTable
            caption="最近のジョブ"
            compact
            rows={jobs}
            rowKey={(j) => j.id}
            columns={[
              { key: "src", header: "素材", cell: (j) => <Link href={`/extract/jobs/${j.id}`}>{j.sourceName}</Link> },
              { key: "st", header: "状態", cell: (j) => <StatusBadge status={JOB_STATUS[j.status].kind} label={JOB_STATUS[j.status].label} /> },
              { key: "at", header: "作成", cell: (j) => <Text tone="muted">{formatDateTime(j.createdAt)}</Text> },
            ]}
          />
        </Card>
      </Grid>
    </Stack>
  );
}
