"use client";

import { CircleCheck, ScanSearch, TriangleAlert, Upload } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FileDropzone } from "@/components/ui/FileDropzone";
import { Field, Select, Textarea } from "@/components/ui/Form";
import { Notice } from "@/components/ui/States";
import { UnconnectedBadge } from "@/components/ui/Unconnected";
import { userErrorText } from "@/lib/api/errors";
import { userError } from "@/lib/queries/error";
import { useIssueUploadUrl } from "@/lib/queries/media";
import { useCreateStaging } from "@/lib/queries/staging";
import { Cluster, Stack, Text } from "@/components/ui/Layout";

type Uploaded = { name: string; ok: true; mediaId: number; key: string } | { name: string; ok: false; message: string };

/** ファイル本体はブラウザから R2 の署名付き URL へ直接 PUT する（サーバーが発行した URL とヘッダーをそのまま使う） */
async function putToR2(file: File, url: string, headers: Record<string, string>): Promise<string | null> {
  try {
    const res = await fetch(url, { method: "PUT", headers, body: file });
    return res.ok ? null : `R2 が ${res.status} を返しました`;
  } catch {
    return "R2 に接続できませんでした（ネットワーク、または R2 の CORS 設定を確認してください）";
  }
}

export function UploadForm({ tables }: { tables: { key: string; label: string }[] }) {
  const [files, setFiles] = useState<File[]>([]);
  const [table, setTable] = useState("monster");
  const issueUrl = useIssueUploadUrl();
  const createStaging = useCreateStaging();
  const [uploading, setUploading] = useState(false);
  const busy = uploading || createStaging.isPending;
  const [uploaded, setUploaded] = useState<Uploaded[]>([]);
  const [started, setStarted] = useState(false);
  const [json, setJson] = useState("");
  const [staging, setStaging] = useState<null | { tone: "success" | "danger"; text: string; jobId?: string }>(null);

  async function upload() {
    setUploading(true);
    setStarted(false);
    const out: Uploaded[] = [];
    for (const file of files) {
      const kind = file.type.startsWith("video/") ? "video" : "image";
      let issued;
      try {
        issued = await issueUrl.mutateAsync({ kind, filename: file.name, contentType: file.type, size: file.size });
      } catch (e) {
        out.push({ name: file.name, ok: false, message: userErrorText(userError(e)) });
        continue;
      }
      const err = await putToR2(file, issued.url, issued.headers);
      out.push(err ? { name: file.name, ok: false, message: err } : { name: file.name, ok: true, mediaId: issued.media.id, key: issued.media.key });
    }
    setUploaded(out);
    setUploading(false);
  }

  async function register() {
    setStaging(null);
    let extracted: unknown;
    try {
      extracted = JSON.parse(json);
    } catch {
      return setStaging({ tone: "danger", text: "JSON として読み取れません。" });
    }
    if (typeof extracted !== "object" || extracted === null || Array.isArray(extracted)) {
      return setStaging({ tone: "danger", text: "JSON オブジェクト（項目名 → 値）を指定してください。" });
    }
    const media = uploaded.find((u): u is Extract<Uploaded, { ok: true }> => u.ok);
    // 抽出ジョブ（Vertex AI）はまだ無いので、手動登録の候補は「manual-日時-乱数」のジョブ ID でまとめる
    const jobId = `manual-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${crypto.randomUUID().slice(0, 8)}`;
    try {
      const item = await createStaging.mutateAsync({ jobId, resource: table, mediaId: media?.mediaId ?? null, extracted: extracted as Record<string, unknown> });
      setStaging({ tone: "success", text: `承認待ちに登録しました（候補 #${item.id}）。`, jobId: item.jobId });
      setJson("");
    } catch (e) {
      setStaging({ tone: "danger", text: userErrorText(userError(e)) });
    }
  }

  return (
    <Stack>
      <FileDropzone onChange={(f) => { setFiles(f); setUploaded([]); setStarted(false); }} />
      <Field label="抽出する種別" htmlFor="target-table" help="素材ごとの出力スキーマは、選んだテーブルの定義から決まります。">
        <Select id="target-table" value={table} onChange={(e) => setTable(e.target.value)}>
          {tables.map((t) => <option key={t.key} value={t.key}>{t.label}（{t.key}）</option>)}
        </Select>
      </Field>

      <Cluster>
        <Button variant="secondary" leadingIcon={<Upload size={16} />} disabled={files.length === 0 || busy} onClick={upload}>
          {busy ? "アップロード中…" : "R2 にアップロード"}
        </Button>
        <Text tone="muted" small>{files.length === 0 ? "素材を選ぶとアップロードできます" : `${files.length} 件を選択中`}</Text>
      </Cluster>
      {uploaded.length ? (
        <ul aria-label="アップロード結果">
          {uploaded.map((u, i) => (
            <li key={`${u.name}-${i}`}>
              {u.ok ? <CircleCheck size={14} aria-hidden="true" /> : <TriangleAlert size={14} aria-hidden="true" />}{" "}
              {u.name}: {u.ok ? <>アップロードしました（素材 #{u.mediaId} ・ <Text mono>{u.key}</Text>）</> : <Text tone="danger">{u.message}</Text>}
            </li>
          ))}
        </ul>
      ) : null}

      <Cluster>
        <Button variant="brand" leadingIcon={<ScanSearch size={16} />} disabled={files.length === 0} onClick={() => setStarted(true)}>
          抽出を開始
        </Button>
        <UnconnectedBadge label="未接続（Vertex AI）" />
      </Cluster>
      {started ? <Notice tone="warning" title="抽出ジョブは未接続です">Vertex AI での抽出の API がまだ無いため、抽出は開始しません。下の「候補を手動で登録」で、抽出済みの JSON を承認待ちに登録できます。</Notice> : null}

      <Field label="候補を手動で登録（抽出ジョブの代わり）" htmlFor="staging-json" help={`抽出済みの JSON（項目名 → 値）を、選んだ種別の「承認待ち」に登録します。アップロード済みの素材があれば紐づけます。承認するまで本番 DB には入りません。例: {"monster_id":"m1","name":"リオレウス"}`}>
        <Textarea id="staging-json" rows={5} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} />
      </Field>
      <Cluster>
        <Button variant="secondary" disabled={json.trim() === "" || busy} onClick={register}>承認待ちに登録</Button>
        {staging?.jobId ? <Link href={`/extract/jobs/${staging.jobId}`}>候補を確認する</Link> : null}
      </Cluster>
      {staging ? <Notice tone={staging.tone}>{staging.text}</Notice> : null}
    </Stack>
  );
}
