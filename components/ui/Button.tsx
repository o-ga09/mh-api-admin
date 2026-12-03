import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "brand" | "secondary" | "ghost" | "small" | "danger";

interface Common {
  variant?: ButtonVariant;
  size?: "md" | "sm";
  /** アイコンだけのボタン。aria-label を必ず付ける */
  iconOnly?: boolean;
  leadingIcon?: ReactNode;
}

function classes({ variant = "primary", size = "md", iconOnly }: Common, extra?: string) {
  return cx(styles.btn, styles[variant], size === "sm" && styles.sm, iconOnly && styles.icon, extra);
}

/** デザインシステムの Button: ピル型。押下で scale(0.95) */
export function Button({ variant, size, iconOnly, leadingIcon, className, type = "button", children, ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={classes({ variant, size, iconOnly }, className)} {...rest}>
      {leadingIcon}
      {children}
    </button>
  );
}

export function ButtonLink({ variant, size, iconOnly, leadingIcon, className, children, ...rest }: Common & ComponentProps<typeof Link>) {
  return (
    <Link className={classes({ variant, size, iconOnly }, className)} {...rest}>
      {leadingIcon}
      {children}
    </Link>
  );
}
