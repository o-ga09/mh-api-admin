import { redirect } from "next/navigation";
import { StagingTable } from "@/components/extract/StagingTable";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Stack } from "@/components/ui/Layout";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { attempt } from "@/lib/api/attempt";
import { listStaging, stagingView } from "@/lib/data";
import { first, pageParam, type SearchParams } from "@/lib/search-params";

export const metadata = { title: "承認待ち" };

const PAGE_SIZE = 20;
const FILTERS = [
  { key: "pending", label: "承認待ち" },
  { key: "registered", label: "反映済" },
  { key: "rejected", label: "却下" },
  { key: "all", label: "すべて" },
] as const;

export default async function StagingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === first(sp.status)) ?? FILTERS[0];
  const page = pageParam(sp.page);
  const hrefFor = (status: string, p = 1) => `/staging?${new URLSearchParams({ status, page: String(Math.max(1, p)) })}`;

  const listed = await attempt(() => listStaging({ status: filter.key === "all" ? undefined : filter.key, page, pageSize: PAGE_SIZE }));
  if (listed.ok && listed.data.items.length === 0 && listed.data.total > 0 && page > 1) redirect(hrefFor(filter.key, Math.ceil(listed.data.total / PAGE_SIZE)));

  return (
    <Stack gap="lg">
      <PageHeader eyebrow="STAGING" emoji="📥" title="承認待ち" description="抽出結果は、ここで承認するまで本番 DB に入りません。承認すると、検証を再実行して本番テーブルに反映します。検証エラーの候補は承認できません。" />
      <Card flush>
        {listed.ok ? (
          <>
            <StagingTable
              rows={listed.data.items.map(stagingView)}
              filterLabel={filter.label}
              filters={FILTERS.map((f) => (
                <ButtonLink key={f.key} variant={f.key === filter.key ? "primary" : "secondary"} size="sm" href={hrefFor(f.key)} aria-current={f.key === filter.key ? "page" : undefined}>{f.label}</ButtonLink>
              ))}
            />
            <Pagination page={listed.data.page} pageSize={listed.data.pageSize} total={listed.data.total} hrefFor={(p) => hrefFor(filter.key, p)} />
          </>
        ) : (
          <ApiErrorState error={listed.error} />
        )}
      </Card>
    </Stack>
  );
}
