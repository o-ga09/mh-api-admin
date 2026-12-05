import { FileImage, FileVideo } from "lucide-react";
import Link from "next/link";
import { RetryButton } from "@/components/extract/RetryButton";
import { Cluster, Text } from "@/components/ui/Layout";
import { StatusBadge } from "@/components/ui/Status";
import { DataTable } from "@/components/ui/Table";
import { canRetry, jobCandidatesText, jobSourceName, jobTableLabel } from "@/lib/domain/job-view";
import type { ExtractionJob } from "@/lib/domain/types";
import { formatDateTime } from "@/lib/format";
import { JOB_STATUS } from "@/lib/status";

/** 抽出ジョブの一覧表。compact は「最近のジョブ」などの小さい表示（素材・状態・作成だけ） */
export function JobsTable({ jobs, caption, compact }: { jobs: ExtractionJob[]; caption: string; compact?: boolean }) {
  const source = (j: ExtractionJob) => (
    <Link href={`/extract/jobs/${j.id}`}>
      <Cluster tight>{j.media?.kind === "video" ? <FileVideo size={16} aria-label="動画" /> : <FileImage size={16} aria-label="画像" />}{jobSourceName(j)}</Cluster>
    </Link>
  );
  const status = (j: ExtractionJob) => <StatusBadge status={JOB_STATUS[j.status].kind} label={JOB_STATUS[j.status].label} />;
  const createdAt = (j: ExtractionJob) => <Text tone="muted">{formatDateTime(j.createdAt)}</Text>;
  if (compact) {
    return (
      <DataTable
        caption={caption}
        compact
        rows={jobs}
        rowKey={(j) => j.id}
        columns={[
          { key: "src", header: "素材", cell: source },
          { key: "st", header: "状態", cell: status },
          { key: "at", header: "作成", cell: createdAt },
        ]}
      />
    );
  }
  return (
    <DataTable
      caption={caption}
      rows={jobs}
      rowKey={(j) => j.id}
      columns={[
        { key: "id", header: "ジョブ", cell: (j) => <Text mono>#{j.id}</Text> },
        { key: "src", header: "素材", cell: source },
        { key: "tbl", header: "対象", cell: jobTableLabel },
        { key: "st", header: "状態", cell: status },
        { key: "cand", header: "候補", align: "right", numeric: true, cell: jobCandidatesText },
        { key: "at", header: "作成", cell: createdAt },
        { key: "reason", header: "失敗理由", cell: (j) => (j.failureReason ? <Text tone="danger" small>{j.failureReason}</Text> : <Text tone="muted">—</Text>) },
        { key: "act", header: "", align: "right", cell: (j) => (canRetry(j) ? <RetryButton jobId={j.id} /> : null) },
      ]}
    />
  );
}
