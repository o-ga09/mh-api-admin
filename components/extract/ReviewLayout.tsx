import { FileImage, FileVideo } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Text } from "@/components/ui/Layout";
import type { ExtractionJob } from "@/lib/data";
import { formatFullDateTime } from "@/lib/format";
import styles from "./CandidateReview.module.css";

/** 左に元素材、右に抽出候補を並べる（タブレット幅では縦積み） */
export function ReviewLayout({ source, children }: { source: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.layout}>
      {source}
      <div className={styles.cand}>{children}</div>
    </div>
  );
}

export function JobSource({ job, tableLabel }: { job: ExtractionJob; tableLabel: string }) {
  return (
    <Card className={styles.source}>
      <CardHeader title="元素材" />
      <div className={styles.preview}>
        {job.sourceKind === "video" ? <FileVideo size={36} aria-hidden="true" /> : <FileImage size={36} aria-hidden="true" />}
        <span>{job.sourceName}</span>
        <span>（プレビューは実装時に R2 の署名付き URL で表示）</span>
      </div>
      <dl className={styles.meta}>
        <dt>種類</dt><dd>{job.sourceKind === "video" ? "動画（フレーム切り出しなし）" : "画像"}</dd>
        <dt>対象</dt><dd>{tableLabel}（{job.targetTable}）</dd>
        <dt>R2 キー</dt><dd><Text mono>{job.sourceKey}</Text></dd>
        <dt>モデル</dt><dd><Text mono>{job.model}</Text></dd>
        <dt>作成</dt><dd>{formatFullDateTime(job.createdAt)}</dd>
      </dl>
    </Card>
  );
}
