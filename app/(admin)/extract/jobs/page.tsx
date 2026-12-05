import { JobsView } from "@/components/views/JobsView";
import { jobFilter } from "@/lib/job-filters";
import { first, pageParam, type SearchParams } from "@/lib/search-params";

export const metadata = { title: "抽出ジョブ" };

export default async function JobsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  return <JobsView status={jobFilter(first(sp.status)).key} page={pageParam(sp.page)} />;
}
