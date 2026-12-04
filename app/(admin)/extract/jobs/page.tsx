import { FileImage, FileVideo } from "lucide-react";
import Link from "next/link";
import { RetryButton } from "@/components/extract/RetryButton";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { UnconnectedBadge, UnconnectedNotice } from "@/components/ui/Unconnected";
import { getTableDef } from "@/lib/domain/schema";
import { listJobs } from "@/lib/placeholder/jobs";
import { formatDateTime } from "@/lib/format";
import { JOB_STATUS } from "@/lib/status";
import { Cluster, Stack, Text } from "@/components/ui/Layout";

export const metadata = { title: "抽出ジョブ" };

export default function JobsPage() {
  const jobs = listJobs(); // 抽出ジョブは未接続（仮表示）
  return (
    <Stack gap="lg">
      <PageHeader eyebrow="EXTRACT" emoji="🧪" title="抽出ジョブ" description="uploaded → extracting → extracted（レビュー待ち）→ approved → registered。失敗したジョブは理由を確認して再実行できます。" actions={<><UnconnectedBadge /><ButtonLink variant="brand" href="/extract/upload">素材をアップロード</ButtonLink></>} />
      <UnconnectedNotice title="抽出ジョブは未接続です">抽出ジョブ（Vertex AI での抽出）の API がまだ無いため、一覧は固定のモック値です。候補（承認待ち）と素材の URL は実データに接続しています。</UnconnectedNotice>
      <Card flush>
        {jobs.length === 0 ? (
          <EmptyState emoji="📷" title="抽出ジョブはまだありません" actions={<ButtonLink variant="brand" size="sm" href="/extract/upload">素材をアップロード</ButtonLink>}>
            画像・動画をアップロードすると、ここにジョブが並びます。
          </EmptyState>
        ) : (
          <DataTable
            caption="抽出ジョブの一覧"
            rows={jobs}
            rowKey={(j) => j.id}
            columns={[
              { key: "id", header: "ジョブ", cell: (j) => <Link href={`/extract/jobs/${j.id}`}><Text mono>{j.id}</Text></Link> },
              { key: "src", header: "素材", cell: (j) => <Cluster tight>{j.sourceKind === "video" ? <FileVideo size={16} aria-label="動画" /> : <FileImage size={16} aria-label="画像" />}{j.sourceName}</Cluster> },
              { key: "tbl", header: "対象", cell: (j) => getTableDef(j.targetTable)?.label },
              { key: "st", header: "状態", cell: (j) => <StatusBadge status={JOB_STATUS[j.status].kind} label={JOB_STATUS[j.status].label} /> },
              { key: "cand", header: "候補", align: "right", numeric: true, cell: (j) => j.candidates },
              { key: "at", header: "作成", cell: (j) => <Text tone="muted">{formatDateTime(j.createdAt)}</Text> },
              { key: "reason", header: "失敗理由", cell: (j) => (j.failureReason ? <Text tone="danger" small>{j.failureReason}</Text> : <Text tone="muted">—</Text>) },
              { key: "act", header: "", align: "right", cell: (j) => (j.status === "failed" ? <RetryButton jobId={j.id} /> : null) },
            ]}
          />
        )}
      </Card>
    </Stack>
  );
}
