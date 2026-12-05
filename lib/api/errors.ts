// 管理 API のエラーと、ユーザー向けメッセージへの変換。Go 側の統一エラー形式（docs/api/openapi.yaml の Error）に対応する。

export type ApiErrorCode = "bad_request" | "unauthorized" | "forbidden" | "not_found" | "conflict" | "validation_failed" | "rate_limited" | "unavailable" | "internal";
export type FieldMessage = { field: string; message: string };

/** ADMIN_API_BASE_URL / AUTH_SHARED_SECRET が未設定 */
export class ApiConfigError extends Error {}

/** API に届かなかった（接続失敗・タイムアウト） */
export class ApiNetworkError extends Error {}

/** API が統一エラー形式で返したエラー（HTTP 4xx / 5xx） */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: FieldMessage[];
  readonly requestId?: string;
  constructor(init: { status: number; code: string; message: string; fields?: FieldMessage[]; requestId?: string }) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.fields = init.fields ?? [];
    this.requestId = init.requestId;
  }
}

/** 応答の形が API 仕様（スキーマ）と合わない。API とのバージョン不整合など */
export class ApiResponseError extends Error {
  readonly what: string;
  constructor(what: string, detail: string) {
    super(`${what}: ${detail}`);
    this.name = "ApiResponseError";
    this.what = what;
  }
}

/** 画面に出す形（シリアライズできるプレーンな値。Server Action の戻り値や Client Component への props にできる） */
export type UserError = {
  title: string;
  detail?: string;
  status?: number;
  /** 422 の項目別メッセージ（キー = API 上の項目名） */
  fields?: Record<string, string>;
  requestId?: string;
};

const BY_STATUS: Record<number, { title: string; detail: string }> = {
  400: { title: "リクエストの形式が正しくありません", detail: "画面の不具合の可能性があります。条件を変えて、もう一度お試しください。" },
  401: { title: "API の認証に失敗しました", detail: "署名が不正か、期限切れです。AUTH_SHARED_SECRET が API と一致しているか、サーバーの時刻がずれていないかを確認してください。" },
  403: { title: "このアカウントには権限がありません", detail: "許可リスト（ALLOWED_EMAILS / ALLOWED_SUBS）にないアカウントです。" },
  404: { title: "対象が見つかりません", detail: "削除されたか、存在しない ID です。" },
  409: { title: "現在の状態では実行できません", detail: "すでに処理済みの可能性があります。画面を更新して確認してください。" },
  413: { title: "送信するデータが大きすぎます", detail: "本文は 1 MiB までです。" },
  422: { title: "入力内容に誤りがあります", detail: "メッセージを確認して修正してください。" },
  429: { title: "1 日あたりの抽出ジョブの上限に達しました", detail: "24 時間あたりの上限（EXTRACT_DAILY_LIMIT）を超えています。時間をおいて再実行してください。" },
  503: { title: "この機能は API 側で設定されていません", detail: "素材の保存先（R2）、または抽出（Vertex AI: VERTEX_PROJECT）の環境変数が未設定の可能性があります。" },
};

/** Next.js の中継（app/api/proxy）が返すエラーコード */
export const PROXY_ERROR = { sessionExpired: "session_expired", notConfigured: "not_configured", upstreamUnreachable: "upstream_unreachable" } as const;

const PROXY_ERRORS: Record<string, { title: string; detail: string }> = {
  [PROXY_ERROR.sessionExpired]: { title: "ログインの有効期限が切れました", detail: "ログインし直してください。" },
  [PROXY_ERROR.notConfigured]: { title: "管理 API が設定されていません", detail: "ADMIN_API_BASE_URL / AUTH_SHARED_SECRET を設定してください（.env.example を参照）。API なしで画面だけ確認するときは NEXT_PUBLIC_API_MOCKING=enabled。" },
  [PROXY_ERROR.upstreamUnreachable]: { title: "管理 API に接続できません", detail: "API が起動しているか、ADMIN_API_BASE_URL が正しいかを確認してください。" },
};

/**
 * 例外を UserError にする。API 関連（設定・接続・HTTP エラー・応答形式）でなければ null を返す（呼び出し側は再 throw する。
 * redirect() や notFound() の内部例外を握りつぶさないため）。サーバーのメッセージは英語の定型文なので画面には出さず、422 の項目別メッセージだけを使う。
 */
export function toUserError(e: unknown): UserError | null {
  if (e instanceof ApiConfigError) {
    return { title: "管理 API が設定されていません", detail: `${e.message}。.env.example を参照して環境変数を設定してください（API なしで画面だけ確認するときは NEXT_PUBLIC_API_MOCKING=enabled）。` };
  }
  if (e instanceof ApiNetworkError) {
    return { title: "管理 API に接続できません", detail: "API が起動しているか、ADMIN_API_BASE_URL が正しいかを確認してください。" };
  }
  if (e instanceof ApiResponseError) {
    return { title: "API の応答が想定と異なります", detail: `${e.message}。API と画面のバージョンが合っていない可能性があります。` };
  }
  if (e instanceof ApiError) {
    // ブラウザが呼ぶ Next.js 側の中継（app/api/proxy）が返す失敗。Go の API が返したものとは文言を分ける
    const proxied = PROXY_ERRORS[e.code];
    if (proxied) return { ...proxied, status: e.status, requestId: e.requestId };
    const base = BY_STATUS[e.status] ?? (e.status >= 500 ? { title: "API でエラーが発生しました", detail: "時間をおいて、もう一度お試しください。" } : { title: `API がエラーを返しました（${e.status}）`, detail: "" });
    const fields = e.fields.length ? Object.fromEntries(e.fields.map((f) => [f.field, f.message])) : undefined;
    return { title: base.title, detail: base.detail || undefined, status: e.status, fields, requestId: e.requestId };
  }
  return null;
}

/** 1 行にまとめた文言（フォームの通知帯など） */
export function userErrorText(u: UserError): string {
  const parts = [u.title];
  if (u.fields) parts.push(Object.entries(u.fields).map(([k, m]) => `${k}: ${m}`).join(" / "));
  else if (u.detail) parts.push(u.detail);
  if (u.requestId) parts.push(`（リクエスト ID: ${u.requestId}）`);
  return parts.join(" ");
}
