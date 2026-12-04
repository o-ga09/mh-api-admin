import { JobReviewView } from "@/components/views/JobReviewView";

export const metadata = { title: "抽出結果レビュー" };

export default async function JobReviewPage({ params }: { params: Promise<{ id: string }> }) {
  return <JobReviewView jobId={(await params).id} />;
}
