import { FileImage, FileVideo } from "lucide-react";
import Link from "next/link";
import { RetryButton } from "@/components/extract/RetryButton";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState } from "@/components/ui/States";
import { DataTable } from "@/components/ui/Table";
import { applyMockState, getTableDef, listJobs } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { JOB_STATUS } from "@/lib/status";

export const metadata = { title: "抽出ジョブ" };

export default async function JobsPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const mock = await applyMockState((await searchParams).state);
  const jobs = mock === "empty" ? [] : await listJobs();
  return (
    <div className="stack-lg">
      <PageHeader eyebrow="EXTRACT" emoji="🧪" title="抽出ジョブ" description="uploaded → extracting → extracted（レビュー待ち）→ approved → registered。失敗したジョブは理由を確認して再実行できます。" actions={<ButtonLink variant="brand" href="/extract/upload">素材をアップロード</ButtonLink>} />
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
              { key: "id", header: "ジョブ", cell: (j) => <Link href={`/extract/jobs/${j.id}`} className="mono">{j.id}</Link> },
              { key: "src", header: "素材", cell: (j) => <span className="row" style={{ gap: "0.4rem", flexWrap: "nowrap" }}>{j.sourceKind === "video" ? <FileVideo size={16} aria-label="動画" /> : <FileImage size={16} aria-label="画像" />}{j.sourceName}</span> },
              { key: "tbl", header: "対象", cell: (j) => getTableDef(j.targetTable)?.label },
              { key: "st", header: "状態", cell: (j) => <StatusBadge status={JOB_STATUS[j.status].kind} label={JOB_STATUS[j.status].label} /> },
              { key: "cand", header: "候補", align: "right", numeric: true, cell: (j) => j.candidates },
              { key: "at", header: "作成", cell: (j) => <span className="muted">{formatDateTime(j.createdAt)}</span> },
              { key: "reason", header: "失敗理由", cell: (j) => (j.failureReason ? <span style={{ color: "var(--color-danger-text)", fontSize: "var(--text-4xs)" }}>{j.failureReason}</span> : <span className="muted">—</span>) },
              { key: "act", header: "", align: "right", cell: (j) => (j.status === "failed" ? <RetryButton jobId={j.id} /> : null) },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
