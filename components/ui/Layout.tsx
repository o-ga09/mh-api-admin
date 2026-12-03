import type { HTMLAttributes, ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./Layout.module.css";

type Gap = "sm" | "md" | "lg";

/** 縦に並べる。ページのスタイルはここと各コンポーネントの CSS Modules に置き、page.tsx に className / style を書かない */
export function Stack({ gap = "md", as: Tag = "div", ...rest }: HTMLAttributes<HTMLElement> & { gap?: Gap; as?: "div" | "section" }) {
  return <Tag className={cx(styles.stack, styles[gap])} {...rest} />;
}

/** 横に並べる（折り返しあり）。tight は詰めて折り返さない */
export function Cluster({ tight, ...rest }: HTMLAttributes<HTMLDivElement> & { tight?: boolean }) {
  return <div className={cx(styles.cluster, tight && styles.tight)} {...rest} />;
}

/** カード用のグリッド（cards: 幅に応じて自動、pair: 常に 2 列、two: 2 列でタブレット幅では 1 列） */
export function Grid({ variant = "cards", ...rest }: HTMLAttributes<HTMLDivElement> & { variant?: "cards" | "pair" | "two" }) {
  return <div className={cx(styles.grid, styles[variant])} {...rest} />;
}

interface TextProps {
  tone?: "muted" | "danger";
  mono?: boolean;
  bold?: boolean;
  small?: boolean;
  nowrap?: boolean;
  children?: ReactNode;
}

/** インラインの文字スタイル（補助色・等幅・太字など） */
export function Text({ tone, mono, bold, small, nowrap, children }: TextProps) {
  return <span className={cx(styles.text, tone && styles[tone], mono && styles.mono, bold && styles.bold, small && styles.small, nowrap && styles.nowrap)}>{children}</span>;
}

/** 画面には出さず、スクリーンリーダーにだけ読み上げる */
export function VisuallyHidden({ children }: { children: ReactNode }) {
  return <span className={styles.hidden}>{children}</span>;
}
