import { FileImage, FileVideo } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Text } from "@/components/ui/Layout";
import type { UserError } from "@/lib/api/errors";
import { jobSourceName } from "@/lib/domain/job-view";
import type { ExtractionJob } from "@/lib/domain/types";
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

export interface MediaPreview {
  /** 閲覧用（GET）の署名付き URL。有効期限は短い（既定 5 分）ので、期限が切れたら再読み込みする */
  url: string;
  kind: "image" | "video";
  filename: string;
  contentType: string;
  size: number;
}

interface Props {
  /** 抽出ジョブ。手動登録の候補（ジョブを通らない）では null */
  job: ExtractionJob | null;
  tableLabel: string;
  media: MediaPreview | null;
  /** 素材の取得に失敗したとき（R2 未設定など） */
  mediaError?: UserError | null;
}

const formatSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function JobSource({ job, tableLabel, media, mediaError }: Props) {
  const kind = media?.kind ?? job?.media?.kind ?? "image";
  return (
    <Card className={styles.source}>
      <CardHeader title="元素材" />
      <div className={styles.preview}>
        {media ? (
          media.kind === "video" ? (
            <video className={styles.previewMedia} src={media.url} controls preload="metadata" aria-label={media.filename} />
          ) : (
            // 非公開バケットの署名付き URL（期限付き）をそのまま表示する。next/image の最適化は通さない
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.previewMedia} src={media.url} alt={media.filename} />
          )
        ) : (
          <>
            {kind === "video" ? <FileVideo size={36} aria-hidden="true" /> : <FileImage size={36} aria-hidden="true" />}
            <span>{job ? jobSourceName(job) : "素材なし"}</span>
            <span>{mediaError ? `プレビューを表示できません: ${mediaError.title}` : "この候補には素材が紐づいていません"}</span>
          </>
        )}
      </div>
      <dl className={styles.meta}>
        {media ? (
          <>
            <dt>ファイル</dt><dd>{media.filename}（{formatSize(media.size)}）</dd>
            <dt>種類</dt><dd>{media.kind === "video" ? "動画（フレーム切り出しなし）" : "画像"} ・ <Text mono>{media.contentType}</Text></dd>
          </>
        ) : null}
        <dt>対象</dt><dd>{tableLabel}</dd>
        {job ? (
          <>
            <dt>ジョブ</dt><dd>#{job.id}（実行 {job.attempts} 回）</dd>
            {job.media ? <><dt>R2 キー</dt><dd><Text mono>{job.media.key}</Text></dd></> : null}
            <dt>モデル</dt><dd><Text mono>{job.model}</Text></dd>
            {job.note ? <><dt>ヒント</dt><dd>{job.note}</dd></> : null}
            {job.inputTokens !== null ? <><dt>トークン</dt><dd>入力 {job.inputTokens} ・ 出力 {job.outputTokens ?? "—"}</dd></> : null}
            <dt>作成</dt><dd>{formatFullDateTime(job.createdAt)}（{job.createdBy}）</dd>
          </>
        ) : null}
      </dl>
    </Card>
  );
}
