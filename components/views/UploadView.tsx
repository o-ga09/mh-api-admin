"use client";

import { ScanSearch } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { JobsTable } from "@/components/extract/JobsTable";
import { ExtractReaderModal } from "@/components/extract/reader/ExtractReaderModal";
import { UploadForm } from "@/components/extract/UploadForm";
import { ApiErrorState } from "@/components/ui/ApiErrorState";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Grid, Stack } from "@/components/ui/Layout";
import { LoadingState } from "@/components/ui/LoadingState";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/States";
import { TABLES } from "@/lib/domain/schema";
import { useJobList } from "@/lib/queries/jobs";

const RECENT = { pageSize: 4 };
const TABLE_OPTIONS = TABLES.map((t) => ({ key: t.key, label: t.label }));

export function UploadView() {
  const recent = useJobList(RECENT);
  const [readerOpen, setReaderOpen] = useState(false);
  return (
    <Stack gap="lg">
      <PageHeader
        eyebrow="EXTRACT"
        emoji="📷"
        title="素材アップロード"
        description="ゲームの画像・動画をアップロードし、Vertex AI でデータ候補を抽出します。結果は承認待ちに入り、承認するまで本番 DB には反映されません。"
        actions={
          <Button variant="brand" leadingIcon={<ScanSearch size={16} />} onClick={() => setReaderOpen(true)}>
            動画・画像から読み取る
          </Button>
        }
      />
      <ExtractReaderModal open={readerOpen} onClose={() => setReaderOpen(false)} />
      <Grid variant="two">
        <Card>
          <CardHeader title="素材を選ぶ" />
          <UploadForm tables={TABLE_OPTIONS} />
        </Card>
        <Card flush>
          <CardHeader title="最近のジョブ" description="最新 4 件。進行中のジョブは自動で更新されます" actions={<Link href="/extract/jobs">一覧へ</Link>} />
          {recent.isError ? (
            <ApiErrorState error={recent.error} onRetry={() => recent.refetch()} retrying={recent.isFetching} />
          ) : !recent.data ? (
            <LoadingState rows={3} />
          ) : recent.data.items.length === 0 ? (
            <EmptyState emoji="📷" title="抽出ジョブはまだありません">素材をアップロードして「抽出を開始」すると、ここに進行状況が出ます。</EmptyState>
          ) : (
            <JobsTable jobs={recent.data.items} caption="最近のジョブ" compact />
          )}
        </Card>
      </Grid>
    </Stack>
  );
}
