/**
 * 管理 API を MSW（ブラウザの Service Worker）で差し替えるか。NEXT_PUBLIC_API_MOCKING=enabled のとき有効（DB・API なしで UI を開発するとき）。
 * 本番ビルド（NODE_ENV=production）では常に無効: 設定ミスで偽のデータを実データとして表示しないため。
 * 認証（Google ログイン + 許可リスト）は本番と同じで、バイパスはない。
 */
export const MOCKING_ENABLED = process.env.NEXT_PUBLIC_API_MOCKING === "enabled" && process.env.NODE_ENV !== "production";
