import { FileImage, FileVideo } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Text } from "@/components/ui/Layout";
import { UnconnectedBadge } from "@/components/ui/Unconnected";
import type { UserError } from "@/lib/api/errors";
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
  /** 抽出ジョブ（未接続のモック）。API にジョブが無いので、手動登録の候補では null */
  job: ExtractionJob | null;
  tableLabel: string;
  media: MediaPreview | null;
  /** 素材の取得に失敗したとき（R2 未設定など） */
  mediaError?: UserError | null;
}

const formatSize = (b: number) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export function JobSource({ job, tableLabel, media, mediaError }: Props) {
  const kind = media?.kind ?? job?.sourceKind ?? "image";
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
            <span>{job?.sourceName ?? "素材なし"}</span>
            <span>{mediaError ? `プレビューを表示できません: ${mediaError.title}` : job ? "（モックのジョブ。実際の素材はありません）" : "この候補には素材が紐づいていません"}</span>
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
            <dt>ジョブ</dt><dd><UnconnectedBadge label="未接続（モック）" /></dd>
            <dt>R2 キー</dt><dd><Text mono>{job.sourceKey}</Text></dd>
            <dt>モデル</dt><dd><Text mono>{job.model}</Text></dd>
            <dt>作成</dt><dd>{formatFullDateTime(job.createdAt)}</dd>
          </>
        ) : null}
      </dl>
    </Card>
  );
}
