"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "./Button";

/** 現在の画面をサーバーから取り直す（エラー表示の「再読み込み」） */
export function ReloadButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="secondary" size="sm" leadingIcon={<RefreshCw size={14} />} disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? "読み込み中…" : "再読み込み"}
    </Button>
  );
}
