"use client";

import { notFound } from "next/navigation";
import { CandidateReview } from "@/components/extract/CandidateReview";
import { RetryButton } from "@/components/extract/RetryButton";
import { JobSource, ReviewLayout, type MediaPreview } from "@/components/extract/ReviewLayout";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Card } from "@/components/ui/Card";
import { Stack } from "@/components/ui/Layout";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/Status";
import { EmptyState, Notice } from "@/components/ui/States";
import { ApiError } from "@/lib/api/errors";
import { isActiveJob, jobTableLabel, JOB_POLL_MS, parseJobId } from "@/lib/domain/job-view";
import { getTableDef } from "@/lib/domain/schema";
import { stagingView } from "@/lib/domain/staging-view";
import { useJob, useRefreshStagingOnJobChange } from "@/lib/queries/jobs";
import { userError } from "@/lib/queries/error";
import { useViewUrl } from "@/lib/queries/media";
import { useStagingList } from "@/lib/queries/staging";
import { JOB_STATUS } from "@/lib/status";

/**
 * `[id]` は抽出ジョブの id（数値）。手動登録の候補（`manual-…`）にはジョブが無いので、候補だけを表示する。
 * 進行中（待機・抽出中）のジョブは数秒ごとに取り直し、完了すると候補が並ぶ。
 */
export function JobReviewView({ jobId }: { jobId: string }) {
  const numericId = parseJobId(jobId);
  const jobQ = useJob(numericId);
  const job = jobQ.data ?? null;
  const active = job ? isActiveJob(job.status) : false;
  useRefreshStagingOnJobChange(job?.status);
  const staged = useStagingList({ jobId, pageSize: 100 }, { pollMs: active ? JOB_POLL_MS : false });
  const items = staged.data?.items ?? [];
  const jobNotFound = jobQ.error instanceof ApiError && jobQ.error.status === 404;
  if (jobNotFound || (numericId === null && staged.data && items.length === 0)) notFound();

  const def = getTableDef(job?.resource ?? items[0]?.resource ?? "");
  const mediaId = job?.mediaId ?? items.find((i) => i.mediaId !== null)?.mediaId ?? null;
  const media = useViewUrl(mediaId);
  const preview: MediaPreview | null = media.data ? { url: media.data.url, kind: media.data.media.kind, filename: media.data.media.filename, contentType: media.data.media.contentType, size: media.data.media.size } : null;
  const st = job ? JOB_STATUS[job.status] : null;
  const title = numericId !== null ? `ジョブ #${numericId}` : jobId;

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow="REVIEW"
        emoji="🔍"
        title={`抽出結果レビュー ${title}`}
        description="元の素材と抽出候補を並べて確認し、必要なら値を直して、承認・却下します。"
        breadcrumbs={[{ label: "抽出ジョブ", href: "/extract/jobs" }, { label: title }]}
        actions={st ? <StatusBadge status={st.kind} label={st.label} /> : undefined}
      />
      {jobQ.isError && !jobNotFound ? (
        <Card><ApiErrorState error={jobQ.error} onRetry={() => jobQ.refetch()} retrying={jobQ.isFetching} /></Card>
      ) : (
        <ReviewLayout source={<JobSource job={job} tableLabel={job ? jobTableLabel(job) : (def?.label ?? "—")} media={preview} mediaError={media.isError ? userError(media.error) : null} />}>
          {staged.isError ? (
            <Card><ApiErrorState error={staged.error} onRetry={() => staged.refetch()} retrying={staged.isFetching} /></Card>
          ) : !staged.data || (numericId !== null && !job) ? (
            <Card><LoadingState rows={4} /></Card>
          ) : job?.status === "failed" && items.length === 0 ? (
            <Card>
              <Stack>
                <Notice tone="danger" title="抽出に失敗しました">{job.failureReason}</Notice>
                <div><RetryButton jobId={job.id} /></div>
              </Stack>
            </Card>
          ) : items.length === 0 ? (
            <Card>
              <EmptyState emoji={active ? "⏳" : "📭"} title={job?.status === "extracting" ? "抽出中です" : job?.status === "uploaded" ? "抽出の順番を待っています" : "抽出候補はまだありません"}>
                {active ? "完了すると、ここに候補が表示されます（自動で更新します）。" : "このジョブには候補がありません。"}
              </EmptyState>
            </Card>
          ) : (
            items.map((item) => {
              const itemDef = getTableDef(item.resource);
              return itemDef ? <CandidateReview key={item.id} view={stagingView(item)} fields={itemDef.fields} /> : <Card key={item.id}><Notice tone="warning" title={`未知のデータ種別です（${item.resource}）`}>この画面では表示できません。</Notice></Card>;
            })
          )}
        </ReviewLayout>
      )}
    </Stack>
  );
}
