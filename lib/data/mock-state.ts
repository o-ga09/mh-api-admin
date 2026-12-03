import type { MockState } from "./types";

/**
 * 読み込み中・空・エラーの見た目を確認するためのモック専用フック。
 * 画面は searchParams の `state` をそのまま渡す。実 API への差し替え時にこのファイルごと削除する。
 */
export async function applyMockState(state: string | undefined): Promise<MockState | undefined> {
  if (state === "loading") await new Promise((r) => setTimeout(r, 4000));
  if (state === "error") throw new Error("API から応答がありません（モックのエラー表示）");
  return state === "empty" ? "empty" : undefined;
}
