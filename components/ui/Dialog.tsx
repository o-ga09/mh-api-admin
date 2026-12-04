"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./Button";
import { IconContainer } from "./IconContainer";
import styles from "./Dialog.module.css";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer: ReactNode;
  tone?: "default" | "danger";
}

/** ネイティブの <dialog> を使うモーダル。フォーカストラップと Esc での閉じる動作はブラウザ標準 */
export function Dialog({ open, onClose, title, description, children, footer, tone = "default" }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog ref={ref} className={styles.dialog} onClose={onClose} aria-labelledby="dialog-title" onClick={(e) => e.target === ref.current && onClose()}>
      <div className={styles.body}>
        <div className={styles.head}>
          <IconContainer fill={tone === "danger" ? "danger" : "info"} size="sm">
            <TriangleAlert size={18} />
          </IconContainer>
          <div>
            <h2 id="dialog-title" className={styles.title}>
              {title}
            </h2>
            {description ? <p className={styles.desc}>{description}</p> : null}
          </div>
        </div>
        {children}
        <div className={styles.footer}>{footer}</div>
      </div>
    </dialog>
  );
}

interface ConfirmProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  tone?: "default" | "danger";
  /** 実行中（二重送信を防ぐ。ボタンを押せなくする） */
  busy?: boolean;
  children?: ReactNode;
}

/** 確認ダイアログ。書き込み・削除の前に必ず挟む（差分などは children に） */
export function ConfirmDialog({ open, onCancel, onConfirm, title, description, confirmLabel, tone = "default", busy, children }: ConfirmProps) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      description={description}
      tone={tone}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            キャンセル
          </Button>
          <Button variant={tone === "danger" ? "danger" : "brand"} onClick={onConfirm} disabled={busy}>
            {busy ? "処理中…" : confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}
