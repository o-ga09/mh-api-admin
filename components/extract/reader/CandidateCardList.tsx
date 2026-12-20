"use client";

import { Sparkles, X } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { formatShortTime, summarizeCandidate, type FillCandidate } from "@/lib/domain/extract-fill";
import type { TableDef } from "@/lib/domain/types";
import type { ReaderPhase } from "./MediaScanPane";
import styles from "./ExtractReaderModal.module.css";

interface Props {
  phase: ReaderPhase;
  tableDef: TableDef | null;
  items: readonly { candidate: FillCandidate; index: number }[];
  thumbs: Readonly<Record<number, string>>;
  hoveredIndex: number | null;
  detailIndex: number | null;
  onHoverIndex: (index: number | null) => void;
  onOpenDetail: (index: number) => void;
  onExclude: (index: number) => void;
}

/**
 * 読み取りモーダルの右ペイン。
 * 検出された候補をコンパクトなカードとしてリアルタイムに追記表示し、
 * 固定高さの枠内だけをスクロールする。
 */
export function CandidateCardList({ phase, tableDef, items, thumbs, hoveredIndex, detailIndex, onHoverIndex, onOpenDetail, onExclude }: Props) {
  const headerText = phase === "classifying" || phase === "uploading" ? "種別を判定しています…" : `${items.length}件を読み取りました`;

  return (
    <div className={styles.rightPane}>
      <div className={styles.listHeader}>
        <span className={styles.listCount} role="status" aria-live="polite">
          {headerText}
        </span>
        {items.length > 0 ? <span className={styles.listHint}>行を選ぶと編集できます</span> : null}
      </div>

      <div className={styles.listBody}>
        {items.length === 0 ? (
          <div className={styles.emptyPane}>
            {phase === "classifying" || phase === "uploading" ? (
              <>
                <Sparkles size={24} aria-hidden="true" />
                <p>代表フレームからデータ種別（防具・武器・モンスター等）を自動判定しています…</p>
              </>
            ) : (
              <>
                <span aria-hidden="true" style={{ fontSize: "1.6rem" }}>
                  {tableDef?.emoji ?? "🔍"}
                </span>
                <p>見つけた{tableDef?.label ?? "候補"}がここに並びます</p>
              </>
            )}
          </div>
        ) : (
          tableDef &&
          items.map(({ candidate, index }) => {
            const summary = summarizeCandidate(candidate, tableDef);
            const hot = hoveredIndex === index || detailIndex === index;
            const thumb = thumbs[index] ?? null;

            return (
              <div
                key={index}
                role="button"
                tabIndex={0}
                className={styles.card}
                data-active={hot}
                aria-label={`${summary.title} を確認・編集`}
                onMouseEnter={() => onHoverIndex(index)}
                onMouseLeave={() => onHoverIndex(null)}
                onClick={() => onOpenDetail(index)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpenDetail(index);
                  }
                }}
              >
                <div className={styles.cardMain}>
                  <span className={styles.cardEmoji} aria-hidden="true">
                    {tableDef.emoji}
                  </span>
                  <div className={styles.cardInfo}>
                    <div className={styles.cardTitleRow}>
                      <span className={styles.cardTitle}>{summary.title}</span>
                      {candidate.sec !== null ? <span className={styles.cardSec}>{formatShortTime(candidate.sec)}</span> : null}
                      {summary.errorCount > 0 ? <Badge tone="warning">要入力 {summary.errorCount}</Badge> : null}
                      {summary.edited ? <Badge tone="success">編集済</Badge> : null}
                    </div>
                    {summary.chips.length > 0 ? (
                      <div className={styles.chips}>
                        {summary.chips.map((chip) => (
                          <span key={chip.key} className={styles.chip}>
                            <span className={styles.chipDot} aria-hidden="true" />
                            <span>
                              {chip.label} {chip.value}
                            </span>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className={styles.thumbWrap}>
                  {thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Canvas 切り出しの Blob URL サムネイル
                    <img src={thumb} alt="" className={styles.thumbImg} />
                  ) : (
                    <span className={styles.thumbPlaceholder}>{candidate.sec !== null ? formatShortTime(candidate.sec) : "—"}</span>
                  )}
                  <button
                    type="button"
                    className={styles.excludeBtn}
                    aria-label={`${summary.title} を除外`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onExclude(index);
                    }}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
