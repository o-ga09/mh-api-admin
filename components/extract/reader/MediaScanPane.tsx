"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { JobEvent } from "@/lib/api/schemas";
import { overlayStyle, type BBox } from "@/lib/domain/bbox";
import { formatPreciseTimecode, formatShortTime } from "@/lib/domain/extract-fill";
import type { StreamMode } from "@/lib/queries/job-stream";
import styles from "./ExtractReaderModal.module.css";

export type ReaderPhase = "idle" | "classifying" | "uploading" | "queued" | "extracting" | "extracted" | "failed" | "cancelled" | "saved";

export interface ActiveCandidateMarker {
  index: number;
  title: string;
  sec: number | null;
  bbox: BBox | null;
  thumbUrl: string | null;
}

interface Props {
  phase: ReaderPhase;
  file: File;
  previewUrl: string;
  event: JobEvent | null;
  mode: StreamMode;
  markers: readonly ActiveCandidateMarker[];
  hoveredIndex: number | null;
  detailIndex: number | null;
  cancelling: boolean;
  onHoverIndex: (index: number | null) => void;
  onSelectIndex: (index: number) => void;
  onCancel: () => void;
}

const STACK_STYLE = [
  { left: "0px", transform: "rotate(-8deg)", zIndex: 1 },
  { left: "6px", transform: "rotate(0deg)", zIndex: 2 },
  { left: "12px", transform: "rotate(7deg)", zIndex: 3 },
] as const;

/**
 * 読み取りモーダルの左ペイン。
 * 動画・画像プレビュー、ライブ状態バッジ、検出位置ドットマーカー付きプログレスバー、
 * 精密タイムコード、直近 3 件のサムネイルスタックを表示する。
 */
export function MediaScanPane({ phase, file, previewUrl, event, mode, markers, hoveredIndex, detailIndex, cancelling, onHoverIndex, onSelectIndex, onCancel }: Props) {
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [mediaSize, setMediaSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [displaySec, setDisplaySec] = useState(0);
  const isVideo = file.type.startsWith("video/");

  // ステージの実際の描画サイズを監視して object-fit: contain の黒帯を正確に補正する
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setStageSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hovered = hoveredIndex !== null ? markers.find((m) => m.index === hoveredIndex) ?? null : null;
  const activeMarker = hovered ?? markers.at(-1) ?? null;
  const activeBBox = activeMarker?.bbox ?? null;
  const targetSec = hovered?.sec ?? (phase === "extracted" ? duration ?? event?.progressSec ?? 0 : event?.progressSec ?? null);

  // 動画プレビューを該当秒数へシーク追従する
  useEffect(() => {
    const el = videoRef.current;
    if (!isVideo || !el || targetSec === null || !Number.isFinite(el.duration)) return;
    el.currentTime = Math.min(Math.max(0, targetSec), el.duration);
  }, [isVideo, targetSec]);

  // 解析中のタイムコードを滑らかに追従させる（ホバー中はその位置をそのまま表示）
  useEffect(() => {
    if (!isVideo || phase !== "extracting" || hovered !== null) return;
    let raf = 0;
    let last = 0;
    const goal = event?.progressSec ?? 0;
    const step = (now: number) => {
      if (!last) last = now;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setDisplaySec((prev) => {
        const diff = goal - prev;
        if (Math.abs(diff) > 0.01) return prev + diff * Math.min(1, dt * 7);
        const cap = duration ? Math.max(0, duration - 0.1) : goal;
        return goal > 0 ? Math.min(cap, prev + dt * 0.25) : prev;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isVideo, phase, hovered, event?.progressSec, duration]);

  const shownSec = hovered?.sec ?? (phase === "extracted" ? duration ?? event?.progressSec ?? displaySec : phase === "extracting" ? displaySec : event?.progressSec ?? 0);
  const done = phase === "extracted";
  const failed = phase === "failed";
  const cancelled = phase === "cancelled";
  const classifying = phase === "classifying" || phase === "uploading";
  const active = phase === "queued" || phase === "extracting";
  const canCancel = classifying || active;

  const pct = done ? 100 : duration && shownSec > 0 ? Math.min(100, (shownSec / duration) * 100) : 0;
  const showIndeterminate = classifying || (active && pct === 0);

  const badgeText = cancelled
    ? "解析を中止しました"
    : failed
      ? "読み取りに失敗"
      : done
        ? "解析が終わりました"
        : phase === "classifying"
          ? "種別を自動判定中…"
          : phase === "uploading"
            ? "アップロード中…"
            : phase === "queued"
              ? "順番待ち…"
              : "動画を解析中";

  const dotClass = cancelled ? styles.dotCancelled : failed ? styles.dotError : done ? styles.dotDone : classifying ? styles.dotClassify : styles.dotLive;
  const recentThumbs = markers.filter((m): m is ActiveCandidateMarker & { thumbUrl: string } => Boolean(m.thumbUrl)).slice(-3);
  const roiStyle = activeBBox ? overlayStyle(activeBBox, stageSize.w, stageSize.h, mediaSize.w, mediaSize.h) : null;

  return (
    <div className={styles.leftPane}>
      <div className={styles.playerCard}>
        <div ref={stageRef} className={styles.mediaStage}>
          {isVideo ? (
            <video
              ref={videoRef}
              className={styles.media}
              src={previewUrl}
              muted
              playsInline
              preload="metadata"
              aria-label={`素材のプレビュー（${file.name}）`}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
                if (el.videoWidth > 0 && el.videoHeight > 0) setMediaSize({ w: el.videoWidth, h: el.videoHeight });
              }}
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- ブラウザ内 Blob URL のプレビュー
            <img
              className={styles.media}
              src={previewUrl}
              alt={`素材のプレビュー（${file.name}）`}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth > 0 && el.naturalHeight > 0) setMediaSize({ w: el.naturalWidth, h: el.naturalHeight });
              }}
            />
          )}
          <div className={styles.liveBadge} role="status" aria-live="polite">
            <span className={`${styles.dot} ${dotClass}`} aria-hidden="true" />
            <span>{badgeText}</span>
          </div>
          {roiStyle && !cancelled ? (
            <div className={styles.roiBox} style={roiStyle} data-testid="roi-overlay" aria-hidden="true">
              {active || classifying ? <div className={styles.roiScanline} /> : null}
            </div>
          ) : null}
        </div>

        <div className={styles.progressWrap}>
          <div className={styles.bar} role="progressbar" aria-label="読み取り位置" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
            <div className={styles.barFill} style={{ width: `${pct}%` }} />
            {showIndeterminate ? <div className={styles.barIndeterminate} aria-hidden="true" /> : null}
          </div>
          {isVideo && duration ? (
            <div className={styles.markerTrack} aria-label="検出された位置">
              {markers.map((m) => {
                if (m.sec === null) return null;
                const left = Math.min(98, Math.max(2, (m.sec / duration) * 100));
                const hot = hoveredIndex === m.index || detailIndex === m.index;
                return (
                  <button
                    key={m.index}
                    type="button"
                    className={styles.marker}
                    data-active={hot}
                    style={{ left: `${left}%` }}
                    title={`${m.title}（${formatShortTime(m.sec)}）`}
                    aria-label={`${m.title}（${formatShortTime(m.sec)}）を確認`}
                    onMouseEnter={() => onHoverIndex(m.index)}
                    onMouseLeave={() => onHoverIndex(null)}
                    onClick={() => onSelectIndex(m.index)}
                  />
                );
              })}
            </div>
          ) : null}
        </div>

        <div className={styles.metrics}>
          {isVideo ? (
            <div className={styles.timecodeWrap}>
              <span className={styles.timecodeNow}>{formatPreciseTimecode(shownSec)}</span>
              {duration ? <span className={styles.timecodeTotal}>/ {formatPreciseTimecode(duration)}</span> : null}
            </div>
          ) : (
            <div className={styles.timecodeWrap}>
              <span className={styles.timecodeTotal}>画像素材</span>
            </div>
          )}

          <div className={styles.counterGroup}>
            {recentThumbs.length > 0 ? (
              <div className={styles.thumbStack} aria-hidden="true">
                {recentThumbs.map((t, i) => (
                  // eslint-disable-next-line @next/next/no-img-element -- Canvas 切り出しの Blob URL サムネイル
                  <img key={t.index} src={t.thumbUrl} alt="" className={styles.stackImg} style={STACK_STYLE[i]} />
                ))}
              </div>
            ) : null}
            <div className={styles.counter}>
              <span className={styles.counterLabel}>見つけた候補</span>
              <span className={styles.counterValue}>{markers.length}</span>
            </div>
          </div>
        </div>

        <div className={styles.fileRow}>
          <span className={styles.fileName} title={file.name}>
            {file.name}
          </span>
          {canCancel ? (
            <Button variant="secondary" size="sm" disabled={cancelling} onClick={onCancel}>
              {cancelling ? "中止中…" : "中止"}
            </Button>
          ) : null}
        </div>
      </div>

      <div className={styles.hintBox}>
        行を選ぶと解析を止めずに確認・修正できます。カードにカーソルを合わせると動画の位置が同期します。
        {mode === "polling" ? "（リアルタイム接続が使えないため、完了後にまとめて反映します）" : ""}
      </div>
    </div>
  );
}
