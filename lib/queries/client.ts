import { AdminApiClient } from "../api/client.ts";

/** ブラウザで使う管理 API クライアント（同一オリジンの /api/proxy を呼ぶ） */
export const adminApi = new AdminApiClient();
