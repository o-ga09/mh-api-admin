"use client";

import { CircleCheck, FileUp, ListChecks, TriangleAlert } from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Field, Input, Select } from "@/components/ui/Form";
import { Cluster, Stack, Text } from "@/components/ui/Layout";
import { PageHeader } from "@/components/ui/PageHeader";
import { Notice } from "@/components/ui/States";
import { userErrorText } from "@/lib/api/errors";
import { ApproveInterrupted, csvTooLarge, importSummary, type ApproveProgress } from "@/lib/domain/csv-import";
import { TABLES, getTableDef } from "@/lib/domain/schema";
import { useApproveJob, useImportCsv } from "@/lib/queries/import";
import { userError } from "@/lib/queries/error";

interface Picked {
  name: string;
  text: string;
}

export function CsvImportView() {
  const [resource, setResource] = useState<string>("skill");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [progress, setProgress] = useState<ApproveProgress | null>(null);
  const [approveError, setApproveError] = useState<string | null>(null);
  const importCsv = useImportCsv();
  const approve = useApproveJob();
  const result = importCsv.data;

  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setPicked(null);
    setFileError(null);
    importCsv.reset();
    resetApprove();
    if (!file) return;
    const text = await file.text();
    if (csvTooLarge(resource, text)) return setFileError("ファイルが大きすぎます（1 MiB まで）。データ種別ごとに分けてください。");
    setPicked({ name: file.name, text });
  }

  function resetApprove() {
    approve.reset();
    setProgress(null);
    setApproveError(null);
  }

  function changeResource(next: string) {
    setResource(next);
    setPicked(null);
    setFileError(null);
    importCsv.reset();
    resetApprove();
  }

  async function runApprove() {
    if (!result) return;
    setConfirming(false);
    setApproveError(null);
    try {
      setProgress(await approve.mutateAsync({ jobId: result.jobId, onProgress: setProgress }));
    } catch (e) {
      if (e instanceof ApproveInterrupted) setProgress(e.partial);
      setApproveError(userErrorText(userError(e instanceof ApproveInterrupted ? e.cause : e)));
    }
  }

  const label = getTableDef(resource)?.label ?? resource;

  return (
    <Stack gap="lg">
      <PageHeader eyebrow="DATA" emoji="📥" title="CSV 取り込み" description="CSV の行を承認待ちに登録します。承認するまで本番 DB には反映されません。" />

      <Card>
        <CardHeader title="CSV を選ぶ" description="データ種別ごとに 1 ファイル。参照される側（スキル → スキルレベル → … ）から取り込み、承認してください。" />
        <Stack>
          <Field label="データ種別" htmlFor="csv-resource">
            <Select id="csv-resource" value={resource} onChange={(e) => changeResource(e.target.value)}>
              {TABLES.map((t) => <option key={t.key} value={t.key}>{t.label}（{t.key}）</option>)}
            </Select>
          </Field>
          <Field label="CSV ファイル" htmlFor="csv-file" help="UTF-8。1 行目は項目名（API 名）のヘッダ、空のセルは値なし。1 回で 5,000 行・1 MiB まで。" error={fileError ?? undefined}>
            <Input id="csv-file" type="file" accept=".csv,text/csv" onChange={pick} invalid={fileError !== null} />
          </Field>
          <Cluster>
            <Button
              variant="brand"
              leadingIcon={<FileUp size={16} />}
              disabled={!picked || importCsv.isPending}
              onClick={() => picked && importCsv.mutate({ resource, csv: picked.text })}
            >
              {importCsv.isPending ? "登録中…" : "承認待ちに登録"}
            </Button>
            <Text tone="muted" small>{picked ? `${picked.name} を選択中（${label}）` : "ファイルを選ぶと登録できます"}</Text>
          </Cluster>
          {importCsv.isError ? <Notice tone="danger" title="登録できませんでした（1 件も登録していません）">{userErrorText(userError(importCsv.error))}</Notice> : null}
        </Stack>
      </Card>

      {result ? (
        <Card>
          <CardHeader title="登録結果" description={`ジョブ ${result.jobId}`} />
          <Stack>
            <Notice tone={result.submitted > 0 ? "success" : "info"}>{importSummary(result)}</Notice>
            <Cluster>
              <ButtonLink variant="secondary" href="/staging" leadingIcon={<ListChecks size={16} />}>承認待ちを見る</ButtonLink>
              <Button variant="brand" disabled={result.submitted === 0 || approve.isPending || progress?.done === true} onClick={() => setConfirming(true)}>
                {approve.isPending ? "承認中…" : "このジョブをすべて承認"}
              </Button>
            </Cluster>
            {progress ? <ApproveResult progress={progress} running={approve.isPending} /> : null}
            {approveError ? <Notice tone="danger" title="一括承認が途中で止まりました（承認済みの分は反映済みです）">{approveError}</Notice> : null}
          </Stack>
        </Card>
      ) : null}

      <ConfirmDialog
        open={confirming}
        onCancel={() => setConfirming(false)}
        onConfirm={runApprove}
        title="本番へ反映します"
        description={result ? `${label}の承認待ち ${result.submitted} 件を本番テーブルへ反映します。1 件ずつ検証し、通らない候補は承認待ちのまま残します。反映した分は監査ログに記録されます。` : undefined}
        confirmLabel="すべて承認"
        busy={approve.isPending}
      />
    </Stack>
  );
}

function ApproveResult({ progress, running }: { progress: ApproveProgress; running: boolean }) {
  return (
    <Stack gap="sm">
      <Notice tone={progress.failedCount > 0 ? "warning" : "success"}>
        {running ? "承認中… " : ""}承認 {progress.approved} 件{progress.failedCount > 0 ? `、承認できなかった候補 ${progress.failedCount} 件` : ""}。
      </Notice>
      {progress.failures.length > 0 ? (
        <>
          <Text small tone="muted">承認できなかった候補は承認待ちに残っています。参照先を先に承認するか、承認待ちで修正・却下してください（先頭 {progress.failures.length} 件を表示）。</Text>
          <ul aria-label="承認できなかった候補">
            {progress.failures.map((f) => (
              <li key={f.id}>
                <TriangleAlert size={14} aria-hidden="true" /> 候補 #{f.id}: {f.message}
              </li>
            ))}
          </ul>
        </>
      ) : progress.done && !running ? (
        <Text small tone="muted"><CircleCheck size={14} aria-hidden="true" /> すべて承認しました。</Text>
      ) : null}
    </Stack>
  );
}
