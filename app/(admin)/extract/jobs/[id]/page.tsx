import { FileImage, FileVideo } from "lucide-react";
import { notFound } from "next/navigation";
import { CandidateReview } from "@/components/extract/CandidateReview";
import styles from "@/components/extract/CandidateReview.module.css";
import { RetryButton } from "@/components/extract/RetryButton";
import { Card, CardHeader } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { getJob, getTableDef, listStaging } from "@/lib/data";
import { formatFullDateTime } from "@/lib/format";
import { JOB_STATUS } from "@/lib/status";

export const metadata = { title: "抽出結果レビュー" };

export default async function JobReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const job = await getJob(id);
  if (!job) notFound();
  const def = getTableDef(job.targetTable)!;
  const items = await listStaging(job.id);
  const st = JOB_STATUS[job.status];

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow="REVIEW"
        emoji="🔍"
        title={`抽出結果レビュー ${job.id}`}
        description="元の素材と抽出候補を並べて確認し、必要なら修正して承認・却下します。"
        breadcrumbs={[{ label: "抽出ジョブ", href: "/extract/jobs" }, { label: job.id }]}
        actions={<StatusBadge status={st.kind} label={st.label} />}
      />
      <div className={styles.layout}>
        <Card className={styles.source}>
          <CardHeader title="元素材" />
          <div className={styles.preview}>
            {job.sourceKind === "video" ? <FileVideo size={36} aria-hidden="true" /> : <FileImage size={36} aria-hidden="true" />}
            <span>{job.sourceName}</span>
            <span>（プレビューは実装時に R2 の署名付き URL で表示）</span>
          </div>
          <dl className={styles.meta}>
            <dt>種類</dt><dd>{job.sourceKind === "video" ? "動画（フレーム切り出しなし）" : "画像"}</dd>
            <dt>対象</dt><dd>{def.label}（{job.targetTable}）</dd>
            <dt>R2 キー</dt><dd className="mono">{job.sourceKey}</dd>
            <dt>モデル</dt><dd className="mono">{job.model}</dd>
            <dt>作成</dt><dd>{formatFullDateTime(job.createdAt)}</dd>
          </dl>
        </Card>
        <div className={styles.cand}>
          {job.status === "failed" ? (
            <Card>
              <Notice tone="danger" title="抽出に失敗しました">{job.failureReason}</Notice>
              <div style={{ marginTop: "1rem" }}><RetryButton jobId={job.id} /></div>
            </Card>
          ) : items.length === 0 ? (
            <Card>
              <EmptyState emoji={job.status === "extracting" ? "⏳" : "📭"} title={job.status === "extracting" ? "抽出中です" : "抽出候補はまだありません"}>
                {job.status === "extracting" ? "完了すると、ここに候補が表示されます。" : "このジョブには候補がありません。"}
              </EmptyState>
            </Card>
          ) : (
            items.map((item) => <CandidateReview key={item.id} item={item} fields={def.fields} nameKey={def.nameKey} />)
          )}
        </div>
      </div>
    </div>
  );
}
