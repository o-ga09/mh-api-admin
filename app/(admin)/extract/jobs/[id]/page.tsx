import { notFound } from "next/navigation";
import { CandidateReview } from "@/components/extract/CandidateReview";
import { JobSource, ReviewLayout, type MediaPreview } from "@/components/extract/ReviewLayout";
import { Stack } from "@/components/ui/Layout";
import { RetryButton } from "@/components/extract/RetryButton";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { UnconnectedBadge } from "@/components/ui/Unconnected";
import { attempt } from "@/lib/api/attempt";
import { getJob, getTableDef, issueViewUrl, listStaging, stagingView } from "@/lib/data";
import { JOB_STATUS } from "@/lib/status";

export const metadata = { title: "抽出結果レビュー" };

export default async function JobReviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const jobId = id;
  // 抽出ジョブ（Vertex AI）は未接続でモック。候補（ステージング）と素材の URL は管理 API の実データ
  const job = await getJob(jobId);
  const staged = await attempt(() => listStaging({ jobId, pageSize: 100 }));
  const items = staged.ok ? staged.data.items : [];
  if (!job && staged.ok && items.length === 0) notFound();

  const def = getTableDef(job?.targetTable ?? items[0]?.resource ?? "");
  const mediaId = items.find((i) => i.mediaId !== null)?.mediaId ?? null;
  const media = mediaId === null ? null : await attempt(() => issueViewUrl(mediaId));
  const preview: MediaPreview | null = media?.ok ? { url: media.data.url, kind: media.data.media.kind, filename: media.data.media.filename, contentType: media.data.media.contentType, size: media.data.media.size } : null;
  const st = job ? JOB_STATUS[job.status] : null;

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow="REVIEW"
        emoji="🔍"
        title={`抽出結果レビュー ${jobId}`}
        description="元の素材と抽出候補を並べて確認し、承認・却下します。"
        breadcrumbs={[{ label: "抽出ジョブ", href: "/extract/jobs" }, { label: jobId }]}
        actions={st ? <><UnconnectedBadge label="ジョブは未接続" /><StatusBadge status={st.kind} label={st.label} /></> : <UnconnectedBadge label="ジョブは未接続" />}
      />
      <ReviewLayout source={<JobSource job={job} tableLabel={def?.label ?? "—"} media={preview} mediaError={media && !media.ok ? media.error : null} />}>
        {!staged.ok ? (
          <Card><ApiErrorState error={staged.error} /></Card>
        ) : job?.status === "failed" && items.length === 0 ? (
          <Card>
            <Stack>
              <Notice tone="danger" title="抽出に失敗しました（モック）">{job.failureReason}</Notice>
              <div><RetryButton jobId={job.id} /></div>
            </Stack>
          </Card>
        ) : items.length === 0 ? (
          <Card>
            <EmptyState emoji={job?.status === "extracting" ? "⏳" : "📭"} title={job?.status === "extracting" ? "抽出中です" : "抽出候補はまだありません"}>
              {job?.status === "extracting" ? "完了すると、ここに候補が表示されます。" : "このジョブには候補がありません。"}
            </EmptyState>
          </Card>
        ) : (
          items.map((item) => {
            const itemDef = getTableDef(item.resource);
            return itemDef ? <CandidateReview key={item.id} view={stagingView(item)} fields={itemDef.fields} /> : <Card key={item.id}><Notice tone="warning" title={`未知のデータ種別です（${item.resource}）`}>この画面では表示できません。</Notice></Card>;
          })
        )}
      </ReviewLayout>
    </Stack>
  );
}
