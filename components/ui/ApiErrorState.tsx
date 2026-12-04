import type { UserError } from "@/lib/api/errors";
import { ReloadButton } from "./ReloadButton";
import { ErrorState } from "./States";

/** 管理 API の呼び出しに失敗したときの表示（401 / 403 / 5xx / API 未設定などを、ユーザー向けの文言にしたもの） */
export function ApiErrorState({ error }: { error: UserError }) {
  const text = [error.detail, error.requestId ? `リクエスト ID: ${error.requestId}` : null].filter(Boolean).join(" ");
  return (
    <ErrorState title={error.title} actions={<ReloadButton />}>
      {text || null}
    </ErrorState>
  );
}
