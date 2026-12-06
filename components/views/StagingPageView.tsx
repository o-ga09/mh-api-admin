"use client";

import { StagingJobBar } from "@/components/extract/StagingJobBar";
import { StagingTable } from "@/components/extract/StagingTable";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Stack } from "@/components/ui/Layout";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { stagingView } from "@/lib/domain/staging-view";
import { STAGING_FILTERS, type StagingFilterKey } from "@/lib/staging-filters";
import { useStagingList } from "@/lib/queries/staging";
import { useClampPage } from "@/lib/use-clamp-page";

const PAGE_SIZE = 20;
export function StagingPageView({ status, page, jobId }: { status: StagingFilterKey; page: number; jobId?: string }) {
  const filter = STAGING_FILTERS.find((f) => f.key === status) ?? STAGING_FILTERS[0];
  const hrefFor = (s: string, p = 1, job = jobId) => `/staging?${new URLSearchParams({ status: s, page: String(Math.max(1, p)), ...(job ? { jobId: job } : {}) })}`;
  const clearHref = `/staging?${new URLSearchParams({ status: filter.key })}`;

  const listed = useStagingList({ status: filter.key === "all" ? undefined : filter.key, page, pageSize: PAGE_SIZE, jobId });
  useClampPage(listed.data, page, (p) => hrefFor(filter.key, p));

  return (
    <Stack gap="lg">
      <PageHeader eyebrow="STAGING" emoji="📥" title="承認待ち" description="抽出結果は、ここで承認するまで本番 DB に入りません。承認すると、検証を再実行して本番テーブルに反映します。検証エラーの候補は承認できません。" />
      <Card flush>
        {jobId ? <StagingJobBar jobId={jobId} clearHref={clearHref} pendingTotal={filter.key === "pending" ? (listed.data?.total ?? null) : null} /> : null}
        {listed.isError ? (
          <ApiErrorState error={listed.error} onRetry={() => listed.refetch()} retrying={listed.isFetching} />
        ) : !listed.data ? (
          <LoadingState />
        ) : (
          <>
            <StagingTable
              jobHref={(job) => hrefFor("pending", 1, job)}
              rows={listed.data.items.map(stagingView)}
              filterLabel={filter.label}
              filters={STAGING_FILTERS.map((f) => (
                <ButtonLink key={f.key} variant={f.key === filter.key ? "primary" : "secondary"} size="sm" href={hrefFor(f.key)} aria-current={f.key === filter.key ? "page" : undefined}>{f.label}</ButtonLink>
              ))}
            />
            <Pagination page={listed.data.page} pageSize={listed.data.pageSize} total={listed.data.total} hrefFor={(p) => hrefFor(filter.key, p)} />
          </>
        )}
      </Card>
    </Stack>
  );
}
