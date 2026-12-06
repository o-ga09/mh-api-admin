import { StagingPageView } from "@/components/views/StagingPageView";
import { first, pageParam, type SearchParams } from "@/lib/search-params";
import { STAGING_FILTERS } from "@/lib/staging-filters";

export const metadata = { title: "承認待ち" };

export default async function StagingPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const filter = STAGING_FILTERS.find((f) => f.key === first(sp.status)) ?? STAGING_FILTERS[0];
  return <StagingPageView status={filter.key} page={pageParam(sp.page)} jobId={first(sp.jobId) || undefined} />;
}
