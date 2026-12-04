"use client";

import { RefreshCw } from "lucide-react";
import type { UserError } from "@/lib/api/errors";
import { userError } from "@/lib/queries/error";
import { Button } from "./Button";
import { ErrorState } from "./States";

/** 管理 API の呼び出しに失敗したときの表示（401 / 403 / 5xx / API 未設定などを、ユーザー向けの文言にしたもの）。query の error をそのまま渡せる */
export function ApiErrorState({ error, onRetry, retrying }: { error: unknown; onRetry?: () => void; retrying?: boolean }) {
  const u: UserError = userError(error);
  const text = [u.detail, u.requestId ? `リクエスト ID: ${u.requestId}` : null].filter(Boolean).join(" ");
  return (
    <ErrorState
      title={u.title}
      actions={onRetry ? <Button variant="secondary" size="sm" leadingIcon={<RefreshCw size={14} />} disabled={retrying} onClick={onRetry}>{retrying ? "読み込み中…" : "再読み込み"}</Button> : undefined}
    >
      {text || null}
    </ErrorState>
  );
}
