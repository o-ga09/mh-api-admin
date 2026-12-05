import type { FillCandidate } from "@/lib/domain/extract-fill";
import styles from "./ExtractSource.module.css";

/** 候補の切り替え（「候補 1/N」）。読み取り中は、最後の候補が増えるたびにタブが増える */
export function CandidateTabs({ candidates, active, onSelect, status }: { candidates: readonly FillCandidate[]; active: number; onSelect: (i: number) => void; status: string }) {
  return (
    <div className={styles.tabs} role="tablist" aria-label="候補">
      {candidates.map((_, i) => (
        <button key={i} type="button" role="tab" aria-selected={i === active} className={styles.tab} onClick={() => onSelect(i)}>
          候補 {i + 1}/{candidates.length}
        </button>
      ))}
      <span className={styles.status} role="status" aria-live="polite">{status}</span>
    </div>
  );
}
