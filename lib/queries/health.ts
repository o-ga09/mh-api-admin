"use client";

import { useQuery } from "@tanstack/react-query";
import type { HealthDetail } from "../domain/types.ts";
import { toHealthDetail } from "../domain/health-view.ts";
import { adminApi } from "./client.ts";
import { keys } from "./keys.ts";

/** ヘルス（API・データベース・R2・実行基盤）。管理 API が画面を開くたびに取得し、短時間（30 秒）だけキャッシュする。ダッシュボードとヘルス画面で共有する */
export function useHealth() {
  return useQuery<HealthDetail>({ queryKey: keys.health, queryFn: async () => toHealthDetail(await adminApi.getHealth()) });
}
