import { Card } from "@/components/ui/Card";
import { IconContainer } from "@/components/ui/IconContainer";
import { StatusBadge } from "@/components/ui/Status";
import { UnconnectedBadge } from "@/components/ui/Unconnected";
import { cx } from "@/lib/cx";
import type { HealthCheck } from "@/lib/domain/types";
import { formatDateTime } from "@/lib/format";
import { healthKind } from "@/lib/status";
import styles from "./HealthCard.module.css";

const ICON = { api: "🌐", db: "🗄️", r2: "☁️", k8s: "☸️" } as const;
const FILL = { ok: "success", error: "danger", unknown: "neutral" } as const;

/** 管理 API に未接続（live: false）の項目は、モック値であることが分かるようにする（Issue #16 で接続予定） */

export function HealthCard({ check }: { check: HealthCheck }) {
  return (
    <Card className={cx(styles.card, check.live ? check.status === "error" && styles.bad : styles.mock)}>
      <div className={styles.top}>
        <IconContainer fill={check.live ? FILL[check.status] : "neutral"} size="md" emoji={ICON[check.key]} />
        <div>
          <p className={styles.name}>{check.label}</p>
          <p className={styles.target}>{check.target}</p>
        </div>
        <span className={styles.badge}>
          {check.live ? <StatusBadge status={healthKind(check.status)} /> : <UnconnectedBadge />}
        </span>
      </div>
      <div className={styles.metric}>
        <span className={styles.value}>{check.responseMs === null ? "—" : check.responseMs}</span>
        <span className={styles.unit}>{check.responseMs === null ? "稼働状態のみ" : "ms 応答"}</span>
      </div>
      <p className={styles.summary}>{check.live ? check.summary : `モック値: ${check.summary}`}</p>
      {check.live && check.error ? <p className={styles.err}>{check.error}</p> : null}
      <p className={styles.target}>{check.live ? `最終取得 ${formatDateTime(check.checkedAt)}` : "Issue #16 で接続予定"}</p>
    </Card>
  );
}
