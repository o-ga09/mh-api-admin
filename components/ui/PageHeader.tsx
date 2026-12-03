import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./PageHeader.module.css";

export interface Crumb {
  label: string;
  href?: string;
}

interface Props {
  title: string;
  /** 英字の小見出し（デザインシステムのセクションラベル流儀） */
  eyebrow?: string;
  emoji?: string;
  description?: ReactNode;
  breadcrumbs?: Crumb[];
  actions?: ReactNode;
}

export function PageHeader({ title, eyebrow, emoji, description, breadcrumbs, actions }: Props) {
  return (
    <header className={styles.header}>
      <div>
        {breadcrumbs?.length ? (
          <nav aria-label="パンくず" className={styles.crumbs}>
            {breadcrumbs.map((c, i) => (
              <span key={c.label}>
                {c.href ? <Link href={c.href}>{c.label}</Link> : c.label}
                {i < breadcrumbs.length - 1 ? <span aria-hidden="true"> /</span> : null}
              </span>
            ))}
          </nav>
        ) : null}
        {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
        <h1 className={styles.title}>
          {emoji ? <span aria-hidden="true">{emoji}</span> : null}
          {title}
        </h1>
        {description ? <p className={styles.desc}>{description}</p> : null}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </header>
  );
}
