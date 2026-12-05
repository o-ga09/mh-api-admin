"use client";

import { JobFilters } from "@/components/extract/JobFilters";
import { JobsTable } from "@/components/extract/JobsTable";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Stack } from "@/components/ui/Layout";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { EmptyState } from "@/components/ui/States";
import { jobFilter, type JobFilterKey } from "@/lib/job-filters";
import { useJobList } from "@/lib/queries/jobs";
import { useClampPage } from "@/lib/use-clamp-page";

const PAGE_SIZE = 20;

export function JobsView({ status, page }: { status: JobFilterKey; page: number }) {
  const filter = jobFilter(status);
  const hrefFor = (s: string, p = 1) => `/extract/jobs?${new URLSearchParams({ status: s, page: String(Math.max(1, p)) })}`;
  const listed = useJobList({ status: filter.key === "all" ? undefined : filter.key, page, pageSize: PAGE_SIZE });
  useClampPage(listed.data, page, (p) => hrefFor(filter.key, p));

  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow="EXTRACT"
        emoji="🧪"
        title="抽出ジョブ"
        description="待機中 → 抽出中 → レビュー待ち。承認・却下がすべて済むと、登録済または却下になります。失敗したジョブは理由を確認して再実行できます。"
        actions={<ButtonLink variant="brand" href="/extract/upload">素材をアップロード</ButtonLink>}
      />
      <Card flush>
        <JobFilters current={filter.key} hrefFor={(s) => hrefFor(s)} />
        {listed.isError ? (
          <ApiErrorState error={listed.error} onRetry={() => listed.refetch()} retrying={listed.isFetching} />
        ) : !listed.data ? (
          <LoadingState />
        ) : listed.data.items.length === 0 ? (
          <EmptyState emoji="📷" title={filter.key === "all" ? "抽出ジョブはまだありません" : `${filter.label}のジョブはありません`} actions={<ButtonLink variant="brand" size="sm" href="/extract/upload">素材をアップロード</ButtonLink>}>
            画像・動画をアップロードすると、ここにジョブが並びます。
          </EmptyState>
        ) : (
          <>
            <JobsTable jobs={listed.data.items} caption="抽出ジョブの一覧" />
            <Pagination page={listed.data.page} pageSize={listed.data.pageSize} total={listed.data.total} hrefFor={(p) => hrefFor(filter.key, p)} />
          </>
        )}
      </Card>
    </Stack>
  );
}
