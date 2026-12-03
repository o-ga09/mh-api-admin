import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./Card.module.css";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "plain" | "feature" | "alt";
  interactive?: boolean;
  /** 内側の余白をなくす（表を端まで広げるとき） */
  flush?: boolean;
}

/** デザインシステムの Card: 大きな角丸 + 柔らかい影 + 上端のグロス */
export function Card({ variant = "plain", interactive, flush, className, ...rest }: CardProps) {
  return <div className={cx(styles.card, variant !== "plain" && styles[variant], interactive && styles.interactive, flush && styles.flush, className)} {...rest} />;
}

export function CardHeader({ title, description, actions, as: Heading = "h2" }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; as?: "h2" | "h3" }) {
  return (
    <div className={styles.header}>
      <div>
        <Heading className={styles.title}>{title}</Heading>
        {description ? <p className={styles.sub}>{description}</p> : null}
      </div>
      {actions}
    </div>
  );
}
