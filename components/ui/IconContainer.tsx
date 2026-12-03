import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./IconContainer.module.css";

interface Props {
  fill?: "primary" | "accent" | "success" | "warning" | "danger" | "info" | "neutral";
  size?: "sm" | "md" | "lg";
  ring?: boolean;
  emoji?: string;
  children?: ReactNode;
}

/** デザインシステムの IconContainer: 絵文字やアイコンを入れる角丸（squircle）の入れ物 */
export function IconContainer({ fill = "primary", size = "md", ring, emoji, children }: Props) {
  return (
    <div className={cx(styles.box, styles[fill], styles[size], ring && styles.ring)} aria-hidden="true">
      {emoji ? <span>{emoji}</span> : children}
    </div>
  );
}
