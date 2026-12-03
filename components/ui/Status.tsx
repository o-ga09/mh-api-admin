import { Ban, CheckCheck, CircleCheck, CircleHelp, CircleX, Clock, Eye, LoaderCircle, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { Badge, type BadgeTone } from "./Badge";
import styles from "./Badge.module.css";

export type StatusKind = "ok" | "error" | "warning" | "pending" | "running" | "review" | "done" | "rejected" | "unknown";

const SIZE = 14;
const KINDS: Record<StatusKind, { tone: BadgeTone; label: string; icon: ReactNode }> = {
  ok: { tone: "success", label: "正常", icon: <CircleCheck size={SIZE} /> },
  error: { tone: "danger", label: "異常", icon: <CircleX size={SIZE} /> },
  warning: { tone: "warning", label: "警告", icon: <TriangleAlert size={SIZE} /> },
  pending: { tone: "neutral", label: "待機", icon: <Clock size={SIZE} /> },
  running: { tone: "info", label: "処理中", icon: <LoaderCircle size={SIZE} className={styles.spin} /> },
  review: { tone: "accent", label: "レビュー待ち", icon: <Eye size={SIZE} /> },
  done: { tone: "primary", label: "登録済", icon: <CheckCheck size={SIZE} /> },
  rejected: { tone: "neutral", label: "却下", icon: <Ban size={SIZE} /> },
  unknown: { tone: "neutral", label: "未取得", icon: <CircleHelp size={SIZE} /> },
};

/** 状態を色・アイコン・ラベルの 3 つで示す。色だけに頼らない */
export function StatusBadge({ status, label }: { status: StatusKind; label?: string }) {
  const k = KINDS[status];
  return (
    <Badge tone={k.tone} icon={k.icon}>
      {label ?? k.label}
    </Badge>
  );
}

/** 小さな状態マーク（丸 = 正常、ひし形 = 異常、三角 = 警告、中空 = 不明）。必ずラベルを添える */
export function StatusDot({ status, label }: { status: "ok" | "error" | "warning" | "unknown"; label?: string }) {
  const text = label ?? KINDS[status].label;
  return (
    <span className={styles.dot}>
      <span className={cx(styles.dotMark, styles[status])} aria-hidden="true" />
      {text}
    </span>
  );
}
