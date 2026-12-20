"use client";

import { ChevronLeft, ChevronRight, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Select, Textarea } from "@/components/ui/Form";
import { formatShortTime, type FillCandidate } from "@/lib/domain/extract-fill";
import { validate } from "@/lib/domain/form";
import type { TableDef } from "@/lib/domain/types";
import styles from "./ExtractReaderModal.module.css";

interface Props {
  tableDef: TableDef;
  candidate: FillCandidate;
  position: number;
  total: number;
  reading: boolean;
  filename: string;
  thumbUrl: string | null;
  fullUrl: string | null;
  onChange: (key: string, value: string) => void;
  onExclude: () => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

/**
 * 子モーダル「内容の確認」（固定サイズ）。
 * 親の解析（SSE）を止めずに割り込んで確認・修正でき、裏で新候補が増えても入力フォーカスを維持したまま分母が増える。
 */
export function CandidateDetailDialog({ tableDef, candidate, position, total, reading, filename, thumbUrl, fullUrl, onChange, onExclude, onPrev, onNext, onClose }: Props) {
  const [showFull, setShowFull] = useState(false);
  const errors = validate(tableDef.fields, candidate.values);
  const canToggleFull = Boolean(thumbUrl && fullUrl && thumbUrl !== fullUrl);
  const displayUrl = showFull && fullUrl ? fullUrl : thumbUrl ?? fullUrl;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowLeft" && position > 0) onPrev();
      if (e.key === "ArrowRight" && position < total - 1) onNext();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, onPrev, onNext, position, total]);

  return (
    <div
      className={styles.detailBackdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="candidate-detail-title" className={styles.detailModal}>
        <div className={styles.header}>
          <div className={styles.headerMain}>
            <h3 id="candidate-detail-title" className={styles.title}>
              内容の確認
            </h3>
            {reading ? <Badge tone="primary">裏で解析中</Badge> : null}
          </div>
          <Button variant="ghost" size="sm" iconOnly aria-label="閉じる" onClick={onClose}>
            <X size={18} />
          </Button>
        </div>

        <div className={styles.detailBody}>
          <div className={styles.detailPreview}>
            <div className={styles.detailImgBox}>
              {displayUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- Canvas 切り出しの Blob URL
                <img src={displayUrl} alt="候補の切り出し画像" className={styles.detailImg} />
              ) : (
                <span className={styles.thumbPlaceholder}>プレビューなし</span>
              )}
              {canToggleFull ? (
                <button type="button" className={styles.cropToggleBtn} onClick={() => setShowFull((v) => !v)}>
                  {showFull ? "切り出しに戻す" : "全体を見る"}
                </button>
              ) : null}
            </div>
            <div className={styles.detailMeta}>
              {filename}
              {candidate.sec !== null ? ` ${formatShortTime(candidate.sec)}` : ""}
            </div>
          </div>

          <div className={styles.detailForm}>
            {tableDef.fields.map((f) => {
              const val = candidate.values[f.key] ?? "";
              const err = errors[f.key];
              const inputId = `reader-detail-${f.key}`;
              const usePills = f.type === "select" && f.options && f.options.length <= 8;

              return (
                <Field key={f.key} label={f.label} htmlFor={inputId} required={f.required} help={f.help} error={err}>
                  {usePills ? (
                    <div id={inputId} className={styles.pillGroup} role="group" aria-label={f.label}>
                      {f.options!.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className={styles.pillBtn}
                          aria-pressed={val === opt}
                          onClick={() => onChange(f.key, val === opt ? "" : opt)}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  ) : f.type === "select" ? (
                    <Select id={inputId} value={val} invalid={Boolean(err)} onChange={(e) => onChange(f.key, e.target.value)}>
                      <option value="">未設定</option>
                      {f.options?.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </Select>
                  ) : f.type === "textarea" ? (
                    <Textarea id={inputId} rows={3} value={val} invalid={Boolean(err)} maxLength={f.maxLength} onChange={(e) => onChange(f.key, e.target.value)} />
                  ) : (
                    <Input
                      id={inputId}
                      type={f.type === "number" ? "number" : "text"}
                      inputMode={f.digits ? "numeric" : undefined}
                      value={val}
                      invalid={Boolean(err)}
                      maxLength={f.maxLength}
                      onChange={(e) => onChange(f.key, e.target.value)}
                    />
                  )}
                </Field>
              );
            })}
          </div>
        </div>

        <div className={styles.detailFooter}>
          <Button variant="secondary" size="sm" iconOnly aria-label="この候補を除外" onClick={onExclude}>
            <Trash2 size={16} />
          </Button>
          <div className={styles.pager}>
            <Button variant="secondary" size="sm" leadingIcon={<ChevronLeft size={16} />} disabled={position <= 0} onClick={onPrev}>
              前へ
            </Button>
            <span className={styles.pagerText}>
              {position + 1} / {total}
            </span>
            <Button variant="secondary" size="sm" disabled={position >= total - 1} onClick={onNext}>
              次へ
              <ChevronRight size={16} />
            </Button>
          </div>
          <Button variant="brand" size="sm" onClick={onClose}>
            閉じる
          </Button>
        </div>
      </div>
    </div>
  );
}
