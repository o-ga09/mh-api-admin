import { CircleCheck, CircleX, Info, TriangleAlert } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { cx } from "@/lib/cx";
import { IconContainer } from "./IconContainer";
import styles from "./States.module.css";

/** 空の状態（データなし・検索 0 件） */
export function EmptyState({ emoji = "🗂️", title, children, actions }: { emoji?: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={styles.empty} role="status">
      <IconContainer fill="neutral" size="lg" emoji={emoji} />
      <p className={styles.emptyTitle}>{title}</p>
      {children ? <p className={styles.emptyText}>{children}</p> : null}
      {actions ? <div className={styles.emptyActions}>{actions}</div> : null}
    </div>
  );
}

/** 取得失敗などのエラー表示 */
export function ErrorState({ title = "読み込めませんでした", children, actions }: { title?: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={styles.empty} role="alert">
      <IconContainer fill="danger" size="lg">
        <CircleX size={30} />
      </IconContainer>
      <p className={styles.emptyTitle}>{title}</p>
      {children ? <p className={styles.emptyText}>{children}</p> : null}
      {actions ? <div className={styles.emptyActions}>{actions}</div> : null}
    </div>
  );
}

const NOTICE_ICON = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleX } as const;

/** 画面内の通知帯。色に加えてアイコンで種類を示す */
export function Notice({ tone = "info", title, children }: { tone?: keyof typeof NOTICE_ICON; title?: string; children?: ReactNode }) {
  const Icon = NOTICE_ICON[tone];
  return (
    <div className={cx(styles.notice, styles[tone])} role={tone === "danger" ? "alert" : "status"}>
      <span className={styles.noticeIcon} aria-hidden="true">
        <Icon size={18} />
      </span>
      <div>
        {title ? <p className={styles.noticeTitle}>{title}</p> : null}
        {children ? <p>{children}</p> : null}
      </div>
    </div>
  );
}

export function Skeleton({ width = "100%", height = "1rem", style }: { width?: string; height?: string; style?: CSSProperties }) {
  return <div className={styles.skeleton} style={{ width, height, ...style }} aria-hidden="true" />;
}
