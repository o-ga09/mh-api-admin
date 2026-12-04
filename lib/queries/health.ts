"use client";

import { useQuery } from "@tanstack/react-query";
import { toUserError } from "../api/errors.ts";
import type { HealthCheck, HealthDetail } from "../domain/types.ts";
import { placeholderHealthChecks, placeholderHealthDetail } from "../placeholder/health.ts";
import { adminApi } from "./client.ts";
import { keys } from "./keys.ts";

/** データベースの死活だけが実データ。管理 API から取得できなかった場合は DB の異常とは言えないので「未取得」にして、その理由を表示する */
async function dbCheck(): Promise<HealthCheck> {
  const base = { key: "db" as const, label: "データベース", target: "MH-API の MySQL（管理 API の読み取り用接続）", live: true };
  try {
    const { db } = await adminApi.getHealth();
    const ok = db.status === "ok";
    return { ...base, status: db.status, responseMs: ok ? db.responseMs : null, checkedAt: db.checkedAt, summary: ok ? "接続できます" : "接続できません", error: db.error ?? undefined };
  } catch (e) {
    const u = toUserError(e);
    if (!u) throw e;
    return { ...base, status: "unknown", responseMs: null, checkedAt: new Date().toISOString(), summary: "管理 API から結果を取得できませんでした", error: u.title };
  }
}

async function loadHealth(): Promise<HealthDetail> {
  const db = await dbCheck();
  return placeholderHealthDetail(placeholderHealthChecks().map((c) => (c.key === "db" ? db : c)));
}

/** ヘルス（データベース以外は未接続の仮表示）。ダッシュボードとヘルス画面で共有する */
export function useHealth() {
  return useQuery({ queryKey: keys.health, queryFn: loadHealth });
}
