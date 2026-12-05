"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CandidateTabs } from "@/components/data/CandidateTabs";
import { ExtractProgress } from "@/components/data/ExtractProgress";
import { ExtractSource } from "@/components/data/ExtractSource";
import { RecordForm, type FillBinding } from "@/components/data/RecordForm";
import styles from "@/components/data/ExtractSource.module.css";
import { Card, CardHeader } from "@/components/ui/Card";
import { Stack } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/States";
import { bindStaging, editField, emptyFill, foldEvent } from "@/lib/domain/extract-fill";
import { getTableDef } from "@/lib/domain/schema";
import type { TableKey } from "@/lib/domain/types";
import { useJobStream } from "@/lib/queries/job-stream";
import { useSaveCorrected, useStagingList } from "@/lib/queries/staging";

/**
 * 新規登録。素材（画像・動画）から読み取ると、抽出の進行に合わせてフォームの欄が埋まっていく（SSE。docs/05-extract-streaming-form.md）。
 * 候補が複数あれば「候補 1/N」のタブで切り替える。保存は直接の作成ではなく、承認待ち（ステージング）の修正後データとして保存する。
 */
export function NewRecordView({ tableKey }: { tableKey: TableKey }) {
  const def = getTableDef(tableKey)!;
  const [started, setStarted] = useState<{ jobId: number; file: File; previewUrl: string } | null>(null);
  const { event, mode } = useJobStream(started?.jobId ?? null);
  const [fill, setFill] = useState(emptyFill);
  const [picked, setPicked] = useState<number | null>(null);
  const saveCorrected = useSaveCorrected();

  // 新しいイベントが届いたら、描画の中で状態へ畳み込む（effect で setState しない）
  const [seen, setSeen] = useState<typeof event>(null);
  if (event !== seen) {
    setSeen(event);
    if (event) setFill((s) => foldEvent(s, event, def.fields));
  }

  const done = event?.status === "extracted";
  const failed = event?.status === "failed";
  const staged = useStagingList({ jobId: String(started?.jobId ?? ""), pageSize: 100 }, { enabled: done && started !== null });
  const stagedIds = useMemo(() => (staged.data?.items ?? []).map((i) => i.id).sort((a, b) => a - b), [staged.data]);
  const [boundIds, setBoundIds] = useState<number[]>([]);
  if (stagedIds !== boundIds && stagedIds.length > 0) {
    setBoundIds(stagedIds);
    setFill((s) => bindStaging(s, stagedIds));
  }

  const count = Math.max(fill.candidates.length, done ? event.total : 0);
  const active = Math.min(picked ?? Math.max(fill.candidates.length - 1, 0), Math.max(count - 1, 0));
  const current = fill.candidates[active];
  const reading = started !== null && !done && !failed;
  const status = failed ? "読み取りに失敗しました" : done ? `${count} 件の候補を読み取りました` : reading ? `候補 ${Math.max(fill.candidates.length, 1)} を読み取り中…` : "";

  const binding: FillBinding | undefined = started
    ? {
        values: current?.values ?? {},
        onValueChange: (key, value) => {
          setPicked(active); // 入力を始めたら、新しい候補への自動の切り替えをやめる（入力中に画面が動かないように）
          setFill((s) => editField(s, active, key, value));
        },
        liveKey: active === fill.candidates.length - 1 ? fill.liveKey : null,
        reading,
        onSave: async (payload) => {
          const id = current?.stagingId;
          if (!id) throw new Error("この候補はまだ承認待ちに登録されていません。読み取りの完了を待ってください");
          await saveCorrected.mutateAsync({ id, corrected: payload });
        },
      }
    : undefined;

  return (
    <Stack gap="lg">
      <Card>
        <CardHeader title="素材から読み取る" description="読み取った候補は承認待ちに登録されます。承認するまで本番 DB には反映されません。" />
        <div className={styles.panel}>
          {started ? <ExtractProgress key={started.jobId} file={started.file} url={started.previewUrl} event={event} mode={mode} found={fill.candidates.length} /> : null}
          <div className={styles.controls}>
            <ExtractSource resource={tableKey} locked={reading} onStarted={(jobId, file) => {
              if (started) URL.revokeObjectURL(started.previewUrl);
              setFill(emptyFill());
              setPicked(null);
              setStarted({ jobId, file, previewUrl: URL.createObjectURL(file) });
            }} />
            {failed ? <Notice tone="danger" title="読み取りに失敗しました">{event.failureReason}</Notice> : null}
            {started ? <Link href={`/extract/jobs/${started.jobId}`}>ジョブ #{started.jobId} の詳細</Link> : null}
          </div>
        </div>
      </Card>
      <Card>
        <Stack>
        {started && count > 0 ? <CandidateTabs candidates={Array.from({ length: count }, (_, i) => fill.candidates[i] ?? { values: {}, touched: {}, closed: false, sec: null, stagingId: null })} active={active} onSelect={setPicked} status={status} /> : started ? <p className={styles.status} role="status" aria-live="polite">{status}</p> : null}
        <RecordForm key={`${started?.jobId ?? "manual"}-${active}`} tableKey={tableKey} fields={def.fields} initial={{}} mode="create" confirmKey="" deleted={false} fill={binding} />
        </Stack>
      </Card>
    </Stack>
  );
}
