"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Notice } from "@/components/ui/States";
import { userErrorText } from "@/lib/api/errors";
import { userError } from "@/lib/queries/error";
import { useRetryJob } from "@/lib/queries/jobs";

/** 失敗したジョブを待機に戻して、ワーカーに再実行させる（API: POST /extraction/jobs/{id}/retry） */
export function RetryButton({ jobId }: { jobId: number }) {
  const retry = useRetryJob();
  return (
    <>
      <Button variant="small" size="sm" leadingIcon={<RefreshCw size={14} />} aria-label={`ジョブ #${jobId} を再実行`} disabled={retry.isPending} onClick={() => retry.mutate(jobId)}>
        {retry.isPending ? "受け付け中…" : "再実行"}
      </Button>
      {retry.isError ? <Notice tone="danger">{userErrorText(userError(retry.error))}</Notice> : null}
    </>
  );
}
