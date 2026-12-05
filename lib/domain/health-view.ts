import type { HealthDto } from "../api/schemas.ts";
import type { HealthCheck, HealthDetail, HealthStatus } from "./types.ts";

type Item = HealthDto["api"];

const NOT_CHECKED: Record<"unconfigured" | "unavailable", string> = { unconfigured: "未設定", unavailable: "未接続" };

/** 項目の 1 行の説明。取得していない項目（未設定・未接続）は、状態を偽らずその旨を示す */
function summarize(status: HealthStatus, ok: string, bad: string): string {
  return status === "ok" ? ok : status === "error" ? bad : NOT_CHECKED[status];
}

function check(key: HealthCheck["key"], label: string, target: string, item: Item, summary: string): HealthCheck {
  return { key, label, target, status: item.status, responseMs: item.responseMs, checkedAt: item.checkedAt, summary, error: item.error ?? undefined };
}

/** 管理 API のヘルスの応答を、画面の表示用（カードと実行基盤の表）に変換する */
export function toHealthDetail(dto: HealthDto): HealthDetail {
  const { api, db, r2, k8s } = dto;
  const bad = k8s.deployments.filter((d) => d.status === "error").length;
  const k8sSummary =
    k8s.status === "ok"
      ? `${k8s.deployments.length} 件の Deployment がすべて稼働中`
      : k8s.status === "error" && bad > 0
        ? `${k8s.deployments.length} 件中 ${bad} 件の Deployment が異常`
        : summarize(k8s.status, "", "取得できませんでした");
  const checks = [
    check("api", "API", "api.mh-api.com /v1/health", api, summarize(api.status, "応答しています", "応答がありません、または異常です")),
    check("db", "データベース", "MH-API の MySQL（管理 API の読み取り用接続）", db, summarize(db.status, "接続できます", "接続できません")),
    check("r2", "ストレージ", "Cloudflare R2", r2, summarize(r2.status, "バケットに到達できます", "バケットに到達できません")),
    check("k8s", "実行基盤", `namespace ${k8s.namespace} の Pod / Deployment`, k8s, k8sSummary),
  ];
  // Deployment / Pod の一覧は、Kubernetes API から取得できたときだけ持つ（クラスタ外の未接続・取得の失敗は一覧なし）
  const listed = k8s.status === "ok" || k8s.deployments.length > 0 || k8s.pods.length > 0;
  return { checks, cluster: listed ? { namespace: k8s.namespace, deployments: k8s.deployments, pods: k8s.pods } : null };
}

/** 取得できていない（未設定・未接続）項目か。異常とは別に扱う */
export const isNotChecked = (s: HealthStatus) => s === "unconfigured" || s === "unavailable";
