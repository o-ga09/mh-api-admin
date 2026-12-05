/** 抽出ジョブ一覧の状態フィルタ（サーバーのページとクライアントの画面で共有する）。値は API の JobStatus */
export const JOB_FILTERS = [
  { key: "all", label: "すべて" },
  { key: "extracted", label: "レビュー待ち" },
  { key: "uploaded", label: "待機中" },
  { key: "extracting", label: "抽出中" },
  { key: "failed", label: "失敗" },
  { key: "registered", label: "登録済" },
  { key: "rejected", label: "却下" },
] as const;

export type JobFilterKey = (typeof JOB_FILTERS)[number]["key"];

export const jobFilter = (raw: string | undefined) => JOB_FILTERS.find((f) => f.key === raw) ?? JOB_FILTERS[0];
