"use client";

import { ScanSearch } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Form";
import { Notice } from "@/components/ui/States";
import { userErrorText } from "@/lib/api/errors";
import { putToR2 } from "@/lib/api/r2";
import { useCreateJob } from "@/lib/queries/jobs";
import { useIssueUploadUrl } from "@/lib/queries/media";
import { userError } from "@/lib/queries/error";

/**
 * 登録フォームの「素材から読み取る」。素材（画像・動画 1 件）を選ぶと、R2 へアップロードして抽出ジョブを作る。
 * 実行はサーバー内のワーカーで、進み具合は呼び出し側が SSE（useJobStream）で受けてフォームの欄へ反映する。
 */
export function ExtractSource({ resource, onStarted, locked }: { resource: string; onStarted: (jobId: number, file: File) => void; locked: boolean }) {
  const inputId = useId();
  const issueUrl = useIssueUploadUrl();
  const createJob = useCreateJob();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start(file: File) {
    setBusy(true);
    setError(null);
    try {
      const kind = file.type.startsWith("video/") ? "video" : "image";
      const issued = await issueUrl.mutateAsync({ kind, filename: file.name, contentType: file.type, size: file.size });
      const failure = await putToR2(file, issued.url, issued.headers);
      if (failure) return setError(failure);
      const job = await createJob.mutateAsync({ mediaId: issued.media.id, resource });
      onStarted(job.id, file);
    } catch (e) {
      setError(userErrorText(userError(e)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Field label="素材から読み取る" htmlFor={inputId} help="画像・動画を選ぶと、読み取った値が下のフォームの欄に順に入ります。入力した欄は上書きされません。">
        <input id={inputId} type="file" accept="image/*,video/*" disabled={busy || locked} onChange={(e) => { const f = e.target.files?.[0]; if (f) void start(f); e.target.value = ""; }} />
      </Field>
      {busy ? <Button variant="secondary" leadingIcon={<ScanSearch size={16} />} disabled>アップロードして抽出を開始中…</Button> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </>
  );
}
