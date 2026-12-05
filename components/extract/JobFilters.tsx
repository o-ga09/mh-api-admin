import { ButtonLink } from "@/components/ui/Button";
import { JOB_FILTERS, type JobFilterKey } from "@/lib/job-filters";
import styles from "./JobFilters.module.css";

/** 抽出ジョブ一覧の状態フィルタ（リンク。状態は URL に持つ） */
export function JobFilters({ current, hrefFor }: { current: JobFilterKey; hrefFor: (status: string) => string }) {
  return (
    <div className={styles.bar}>
      <nav className={styles.filters} aria-label="状態で絞り込む">
        {JOB_FILTERS.map((f) => (
          <ButtonLink key={f.key} variant={f.key === current ? "primary" : "secondary"} size="sm" href={hrefFor(f.key)} aria-current={f.key === current ? "page" : undefined}>{f.label}</ButtonLink>
        ))}
      </nav>
    </div>
  );
}
