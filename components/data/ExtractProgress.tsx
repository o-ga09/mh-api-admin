"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { formatTimecode } from "@/lib/domain/extract-fill";
import type { JobEvent } from "@/lib/api/schemas";
import type { StreamMode } from "@/lib/queries/job-stream";
import styles from "./ExtractSource.module.css";

/** 読み取り中の素材（ローカルのファイル）のプレビューと、読み取り位置・見つけた候補の数。動画は読み取り位置へ追従して見せる */
/** 親は jobId を key にして使う（動画の長さの state をジョブごとに作り直す） */
export function ExtractProgress({ file, url, event, mode, found }: { file: File; url: string; event: JobEvent | null; mode: StreamMode; found: number }) {
  const [duration, setDuration] = useState<number | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const isVideo = file.type.startsWith("video/");

  const sec = event?.progressSec ?? null;
  useEffect(() => {
    if (sec !== null && video.current && Number.isFinite(video.current.duration)) video.current.currentTime = Math.min(sec, video.current.duration);
  }, [sec]);

  const done = event?.status === "extracted";
  const failed = event?.status === "failed";
  const pct = done ? 100 : sec !== null && duration ? Math.min(100, (sec / duration) * 100) : 0;
  const label = failed ? "読み取りに失敗" : done ? "読み取り完了" : event?.status === "extracting" ? "解析中" : "順番待ち";

  return (
    <div className={styles.preview}>
      {(
        isVideo ? (
          <video ref={video} className={styles.media} src={url} muted playsInline preload="metadata" aria-label={`素材のプレビュー（${file.name}）`} onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- ブラウザ内のファイル（blob URL）のプレビュー
          <img className={styles.media} src={url} alt={`素材のプレビュー（${file.name}）`} />
        )
      )}
      <Badge className={styles.badge} tone={failed ? "danger" : done ? "success" : "primary"}>{label}</Badge>
      {isVideo ? (
        <>
          <div className={styles.bar} role="progressbar" aria-label="読み取り位置" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
            <div className={styles.barFill} style={{ width: `${pct}%` }} />
          </div>
          <div className={styles.readout}>
            <span className={styles.timecode}>{formatTimecode(done ? duration : sec, duration)}</span>
            <span className={styles.count}>見つけた候補 <b>{found}</b></span>
          </div>
          <p className={styles.note}>位置は、最後に読み取った候補の動画内の秒数です（実際の解析位置ではありません）。{mode === "polling" ? "リアルタイム接続が使えないため、完了後にまとめて反映します。" : ""}</p>
        </>
      ) : (
        <div className={styles.readout}><span className={styles.count}>見つけた候補 <b>{found}</b></span></div>
      )}
    </div>
  );
}
