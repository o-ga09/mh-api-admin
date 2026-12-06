import { Search, TriangleAlert } from "lucide-react";
import type { ComponentProps, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { cx } from "@/lib/cx";
import { VisuallyHidden } from "./Layout";
import styles from "./Form.module.css";

type InvalidProp = { invalid?: boolean };

/** デザインシステムの Input: 柔らかい角丸、フォーカスで影 */
export function Input({ invalid, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & InvalidProp) {
  return <input className={cx(styles.control, invalid && styles.invalid, className)} aria-invalid={invalid || undefined} {...rest} />;
}

export function Textarea({ invalid, rows = 4, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & InvalidProp) {
  return <textarea rows={rows} className={cx(styles.control, invalid && styles.invalid, className)} aria-invalid={invalid || undefined} {...rest} />;
}

export function Select({ invalid, className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & InvalidProp) {
  return (
    <select className={cx(styles.control, invalid && styles.invalid, className)} aria-invalid={invalid || undefined} {...rest}>
      {children}
    </select>
  );
}

export function SearchInput({ label = "検索", ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <label className={styles.search}>
      <VisuallyHidden>{label}</VisuallyHidden>
      <span className={styles.searchIcon} aria-hidden="true">
        <Search size={16} />
      </span>
      <input type="search" className={styles.control} {...rest} />
    </label>
  );
}

interface FieldProps {
  label: string;
  htmlFor: string;
  required?: boolean;
  help?: ReactNode;
  error?: string;
  children: ReactNode;
}

export function Field({ label, htmlFor, required, help, error, children }: FieldProps) {
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={htmlFor}>
        {label}
        {required ? (
          <span className={styles.req} aria-hidden="true">
            必須
          </span>
        ) : null}
      </label>
      {children}
      {error ? (
        <p className={styles.error} id={`${htmlFor}-error`} role="alert">
          <TriangleAlert size={13} aria-hidden="true" />
          {error}
        </p>
      ) : help ? (
        <p className={styles.help}>{help}</p>
      ) : null}
    </div>
  );
}

/** デザインシステムの Switch: ライム → プライマリのトラック、スライドするつまみ */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={styles.switch} onClick={() => onChange(!checked)}>
      <span className={styles.thumb} />
    </button>
  );
}

export function Checkbox({ className, ...rest }: Omit<ComponentProps<"input">, "type">) {
  return <input type="checkbox" className={cx(styles.check, className)} {...rest} />;
}
