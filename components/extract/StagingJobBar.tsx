"use client";

import { Check, FilterX } from "lucide-react";
import { useState } from "react";
import { ApproveResult } from "@/components/extract/ApproveResult";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Cluster, Stack, Text } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/States";
import { userErrorText } from "@/lib/api/errors";
import { ApproveInterrupted, type ApproveProgress } from "@/lib/domain/csv-import";
import { userError } from "@/lib/queries/error";
import { useApproveJob } from "@/lib/queries/import";
import styles from "./StagingJobBar.module.css";

interface Props {
  jobId: string;
  /** 絞り込みを解除したときの遷移先 */
  clearHref: string;
  /** このジョブの承認待ちの件数（一覧の total。状態が承認待ちのとき） */
  pendingTotal: number | null;
}

/** ジョブ（CSV 取り込み 1 回分）で絞り込んでいる間の、まとめて承認する操作 */
export function StagingJobBar({ jobId, clearHref, pendingTotal }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<ApproveProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const approve = useApproveJob();

  async function run() {
    setConfirming(false);
    setError(null);
    try {
      setProgress(await approve.mutateAsync({ jobId, onProgress: setProgress }));
    } catch (e) {
      if (e instanceof ApproveInterrupted) setProgress(e.partial);
      setError(userErrorText(userError(e instanceof ApproveInterrupted ? e.cause : e)));
    }
  }

  return (
    <div className={styles.bar}>
      <Stack gap="sm">
        <Cluster>
          <Text>ジョブ <Text mono bold>{jobId}</Text> で絞り込み中</Text>
          <Button variant="brand" size="sm" leadingIcon={<Check size={14} />} disabled={approve.isPending || pendingTotal === 0} onClick={() => setConfirming(true)}>
            {approve.isPending ? "承認中…" : "このジョブをすべて承認"}
          </Button>
          <ButtonLink variant="secondary" size="sm" href={clearHref} leadingIcon={<FilterX size={14} />}>絞り込みを解除</ButtonLink>
        </Cluster>
        {progress ? <ApproveResult progress={progress} running={approve.isPending} /> : null}
        {error ? <Notice tone="danger" title="一括承認が途中で止まりました（承認済みの分は反映済みです）">{error}</Notice> : null}
      </Stack>
      <ConfirmDialog
        open={confirming}
        onCancel={() => setConfirming(false)}
        onConfirm={run}
        title="本番へ反映します"
        description={`ジョブ ${jobId} の承認待ち${pendingTotal === null ? "" : ` ${pendingTotal} 件`}を本番テーブルへ反映します。1 件ずつ検証し、通らない候補は承認待ちのまま残します。反映した分は監査ログに記録されます。`}
        confirmLabel="すべて承認"
        busy={approve.isPending}
      />
    </div>
  );
}
