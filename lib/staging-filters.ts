/** 承認待ち一覧の状態フィルタ（サーバーのページとクライアントの画面で共有する） */
export const STAGING_FILTERS = [
  { key: "pending", label: "承認待ち" },
  { key: "registered", label: "反映済" },
  { key: "rejected", label: "却下" },
  { key: "all", label: "すべて" },
] as const;

export type StagingFilterKey = (typeof STAGING_FILTERS)[number]["key"];
