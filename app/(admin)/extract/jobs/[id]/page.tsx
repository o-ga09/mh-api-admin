import { notFound } from "next/navigation";
import { CandidateReview } from "@/components/extract/CandidateReview";
import { JobSource, ReviewLayout } from "@/components/extract/ReviewLayout";
import { Stack } from "@/components/ui/Layout";
import { RetryButton } from "@/components/extract/RetryButton";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { getJob, getTableDef, listStaging } from "@/lib/data";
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
    <Stack gap="lg">
      <PageHeader
        eyebrow="REVIEW"
        emoji="🔍"
        title={`抽出結果レビュー ${job.id}`}
        description="元の素材と抽出候補を並べて確認し、必要なら修正して承認・却下します。"
        breadcrumbs={[{ label: "抽出ジョブ", href: "/extract/jobs" }, { label: job.id }]}
        actions={<StatusBadge status={st.kind} label={st.label} />}
      />
      <ReviewLayout source={<JobSource job={job} tableLabel={def.label} />}>
        {job.status === "failed" ? (
          <Card>
            <Stack>
              <Notice tone="danger" title="抽出に失敗しました">{job.failureReason}</Notice>
              <div><RetryButton jobId={job.id} /></div>
            </Stack>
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
      </ReviewLayout>
    </Stack>
  );
}
