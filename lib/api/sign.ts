import { createHmac } from "node:crypto";

// 管理 API（Go: internal/middleware/auth.go）の署名ヘッダーと同じ仕様。仕様は docs/api/openapi.yaml の「認証」。
// 両側のテストが testdata/auth-signature-vectors.json を共有し、同じ入力から同じ署名になることを確かめる。
export const HEADER_SUB = "X-Admin-Sub";
export const HEADER_EMAIL = "X-Admin-Email";
export const HEADER_TIMESTAMP = "X-Admin-Timestamp";
export const HEADER_SIGNATURE = "X-Admin-Signature";

const encoder = new TextEncoder();
const HEX = "0123456789ABCDEF";

/** 非予約文字（A-Z a-z 0-9 - _ . ~）以外の全バイトを %XX（大文字）にする */
function escape(s: string): string {
  let out = "";
  for (const c of encoder.encode(s)) {
    if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c === 0x2d || c === 0x5f || c === 0x2e || c === 0x7e) {
      out += String.fromCharCode(c);
    } else {
      out += "%" + HEX[c >> 4] + HEX[c & 15];
    }
  }
  return out;
}

/** パス+クエリを署名用の正規形にする。パスはデコード済み、クエリはキー昇順（同じキーは出現順）。Go の CanonicalTarget と同じ */
export function canonicalTarget(target: string): string {
  const u = new URL(target, "http://localhost");
  let out = decodeURIComponent(u.pathname);
  const groups = new Map<string, string[]>();
  for (const [k, v] of u.searchParams) {
    const list = groups.get(k);
    if (list) list.push(v);
    else groups.set(k, [v]);
  }
  const keys = [...groups.keys()].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  let sep = "?";
  for (const k of keys) {
    for (const v of groups.get(k)!) {
      out += sep + escape(k) + "=" + escape(v);
      sep = "&";
    }
  }
  return out;
}

export type Operator = { sub: string; email: string };

/** 署名（hex）。ts は UNIX 秒 */
export function sign(secret: string, ts: number, op: Operator, method: string, target: string): string {
  const message = ["v1", String(ts), op.sub, op.email, method, canonicalTarget(target)].join("\n");
  return createHmac("sha256", secret).update(message).digest("hex");
}

/** 管理 API に付ける 4 つのヘッダー */
export function authHeaders(secret: string, op: Operator, method: string, target: string, now: Date = new Date()): Record<string, string> {
  const ts = Math.floor(now.getTime() / 1000);
  return {
    [HEADER_SUB]: op.sub,
    [HEADER_EMAIL]: op.email,
    [HEADER_TIMESTAMP]: String(ts),
    [HEADER_SIGNATURE]: sign(secret, ts, op, method.toUpperCase(), target),
  };
}
