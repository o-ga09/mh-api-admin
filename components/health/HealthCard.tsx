import { Card } from "@/components/ui/Card";
import { IconContainer } from "@/components/ui/IconContainer";
import { StatusBadge } from "@/components/ui/Status";
import { cx } from "@/lib/cx";
import type { HealthCheck } from "@/lib/data";
import { formatDateTime } from "@/lib/format";
import { healthKind } from "@/lib/status";
import styles from "./HealthCard.module.css";

const ICON = { api: "🌐", db: "🗄️", r2: "☁️", k8s: "☸️" } as const;
const FILL = { ok: "success", error: "danger", unknown: "neutral" } as const;

export function HealthCard({ check }: { check: HealthCheck }) {
  return (
    <Card className={cx(styles.card, check.status === "error" && styles.bad)}>
      <div className={styles.top}>
        <IconContainer fill={FILL[check.status]} size="md" emoji={ICON[check.key]} />
        <div>
          <p className={styles.name}>{check.label}</p>
          <p className={styles.target}>{check.target}</p>
        </div>
        <span className={styles.badge}>
          <StatusBadge status={healthKind(check.status)} />
        </span>
      </div>
      <div className={styles.metric}>
        <span className={styles.value}>{check.responseMs === null ? "—" : check.responseMs}</span>
        <span className={styles.unit}>{check.responseMs === null ? "稼働状態のみ" : "ms 応答"}</span>
      </div>
      <p className={styles.summary}>{check.summary}</p>
      {check.error ? <p className={styles.err}>{check.error}</p> : null}
      <p className={styles.target}>最終取得 {formatDateTime(check.checkedAt)}</p>
    </Card>
  );
}
