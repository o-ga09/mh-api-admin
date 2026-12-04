
import type { DeploymentInfo, HealthCheck, HealthDetail, HealthSample, PodInfo } from "../domain/types.ts";

const CHECKED_AT = "2026-12-03T21:25:00+09:00";

const DEPLOYMENTS: DeploymentInfo[] = [
  { name: "mh-api", desired: 2, ready: 2, status: "ok" },
  { name: "mh-api-mcp", desired: 1, ready: 1, status: "ok" },
  { name: "mh-api-agent", desired: 1, ready: 0, status: "error", note: "Pod が再起動を繰り返しています（CrashLoopBackOff）" },
];

const PODS: PodInfo[] = [
  { name: "mh-api-6d9f7c8b5-x2kqp", workload: "api", ready: "1/1", phase: "Running", restarts: 0, age: "3d", status: "ok" },
  { name: "mh-api-6d9f7c8b5-m7tzr", workload: "api", ready: "1/1", phase: "Running", restarts: 0, age: "3d", status: "ok" },
  { name: "mh-api-mcp-5b7d6c4f9-q8wnd", workload: "mcp", ready: "1/1", phase: "Running", restarts: 1, age: "9d", status: "ok" },
  { name: "mh-api-agent-7c5b9d8f4-hv6sl", workload: "agent", ready: "0/1", phase: "CrashLoopBackOff", restarts: 14, age: "2h", status: "error" },
];

/** 固定のモック値（live: false）。管理 API に未接続の項目（API 死活・R2・Pod 状態。Issue #16 で接続）と、モック時のデータベース */
export function placeholderHealthChecks(): HealthCheck[] {
  const bad = DEPLOYMENTS.filter((d) => d.status === "error").length;
  return [
    { key: "api", label: "API", target: "api.mh-api.com /v1/health", status: "ok", responseMs: 178, checkedAt: CHECKED_AT, summary: "HTTP 200", live: false },
    { key: "db", label: "データベース", target: "本番 MySQL（クラスタ内）", status: "ok", responseMs: 24, checkedAt: CHECKED_AT, summary: "接続できます", live: false },
    { key: "r2", label: "ストレージ", target: "Cloudflare R2", status: "ok", responseMs: 96, checkedAt: CHECKED_AT, summary: "バケットに到達できます", live: false },
    {
      key: "k8s",
      label: "実行基盤",
      target: "namespace mh-api の Pod / Deployment",
      status: bad ? "error" : "ok",
      responseMs: null,
      checkedAt: CHECKED_AT,
      summary: bad ? `${DEPLOYMENTS.length} 件中 ${bad} 件の Deployment が異常` : "すべて稼働中",
      error: bad ? "mh-api-agent: 0/1 Ready" : undefined,
      live: false,
    },
  ];
}

/** ヘルス詳細のモック（履歴・Deployment・Pod はすべて未接続） */
export function placeholderHealthDetail(checks: HealthCheck[]): HealthDetail {
  const history = [
    { key: "api" as const, label: "API", at: "2026-12-03T21:25:00+09:00", status: "ok" as const, responseMs: 178 },
    { key: "db" as const, label: "データベース", at: "2026-12-03T21:25:00+09:00", status: "ok" as const, responseMs: 24 },
    { key: "r2" as const, label: "ストレージ", at: "2026-12-03T21:25:00+09:00", status: "ok" as const, responseMs: 96 },
    { key: "k8s" as const, label: "実行基盤", at: "2026-12-03T21:25:00+09:00", status: "error" as const, responseMs: null },
    { key: "api" as const, label: "API", at: "2026-12-03T21:20:00+09:00", status: "ok" as const, responseMs: 183 },
    { key: "k8s" as const, label: "実行基盤", at: "2026-12-03T21:20:00+09:00", status: "error" as const, responseMs: null },
    { key: "api" as const, label: "API", at: "2026-12-03T21:15:00+09:00", status: "ok" as const, responseMs: 175 },
    { key: "r2" as const, label: "ストレージ", at: "2026-12-03T21:15:00+09:00", status: "ok" as const, responseMs: 101 },
    { key: "k8s" as const, label: "実行基盤", at: "2026-12-03T21:10:00+09:00", status: "ok" as const, responseMs: null },
    { key: "api" as const, label: "API", at: "2026-12-03T21:10:00+09:00", status: "ok" as const, responseMs: 190 },
  ];
  return { checks, apiHistory: apiHistory(), history, deployments: DEPLOYMENTS, pods: PODS };
}

/** API の応答時間（5 分間隔の取得を 2 時間ごとに間引いた 24 点） */
function apiHistory(): HealthSample[] {
  const ms = [182, 176, 190, 201, 188, 175, 169, 172, 180, 195, 410, 380, 220, 198, 186, 179, 183, 177, 171, 185, 192, 188, 181, 178];
  const base = new Date("2026-12-03T21:30:00+09:00").getTime();
  return ms.map((v, i) => ({ at: new Date(base - (ms.length - 1 - i) * 2 * 3600_000).toISOString(), status: "ok" as const, responseMs: v }));
}
