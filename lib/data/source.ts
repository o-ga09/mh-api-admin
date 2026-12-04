import { ApiConfigError } from "../api/errors.ts";

export type DataSource = "api" | "mock";

/**
 * データの取得元。ADMIN_DATA_SOURCE=api（既定）は管理 API、mock は lib/data/mock の固定データ（DB なしで UI を開発するため）。
 * mock は認証をバイパスしない（Auth.js のログインは本番と同じ）。本番（NODE_ENV=production）では使えない: 設定ミスで偽のデータを実データとして表示しないため。
 */
export function dataSource(env: Record<string, string | undefined> = process.env): DataSource {
  const v = (env.ADMIN_DATA_SOURCE ?? "").trim().toLowerCase() || "api";
  if (v === "api") return "api";
  if (v === "mock") {
    if (env.NODE_ENV === "production") throw new ApiConfigError("ADMIN_DATA_SOURCE=mock は本番（NODE_ENV=production）では使えません");
    return "mock";
  }
  throw new ApiConfigError(`ADMIN_DATA_SOURCE は api か mock を指定してください（現在: ${v}）`);
}
