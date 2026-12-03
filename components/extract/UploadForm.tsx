"use client";

import { ScanSearch } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { FileDropzone } from "@/components/ui/FileDropzone";
import { Field, Select } from "@/components/ui/Form";
import { Notice } from "@/components/ui/States";
import { Cluster, Stack, Text } from "@/components/ui/Layout";

export function UploadForm({ tables }: { tables: { key: string; label: string }[] }) {
  const [files, setFiles] = useState<File[]>([]);
  const [table, setTable] = useState("monster");
  const [started, setStarted] = useState(false);

  return (
    <Stack>
      <FileDropzone onChange={(f) => { setFiles(f); setStarted(false); }} />
      <Field label="抽出する種別" htmlFor="target-table" help="素材ごとの出力スキーマは、選んだテーブルの定義から決まります。">
        <Select id="target-table" value={table} onChange={(e) => setTable(e.target.value)}>
          {tables.map((t) => <option key={t.key} value={t.key}>{t.label}（{t.key}）</option>)}
        </Select>
      </Field>
      {started ? <Notice tone="success" title={`${files.length} 件の素材で抽出ジョブを作成しました（モック）`}>実際のアップロード・抽出は行っていません。</Notice> : null}
      <Cluster>
        <Button variant="brand" leadingIcon={<ScanSearch size={16} />} disabled={files.length === 0} onClick={() => setStarted(true)}>
          抽出を開始
        </Button>
        <Text tone="muted" small>{files.length === 0 ? "素材を選ぶと開始できます" : `${files.length} 件を選択中`}</Text>
      </Cluster>
    </Stack>
  );
}
