// 許可リストの判定（ADR-0002）。Go 側（internal/middleware.HMACAuth）の判定と同じ: sub が一致するか、メールアドレスが一致する。
// 識別は sub を主とする。メールアドレスは、sub を環境変数に載せる前（初回）の照合と、表示・監査用。
export type Allowlist = { emails: string[]; subs: string[] };

export type Candidate = { sub?: string | null; email?: string | null; emailVerified?: boolean | null };

function parseList(raw: string | undefined, lower: boolean): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (lower ? s.toLowerCase() : s));
}

/** ALLOWED_EMAILS / ALLOWED_SUBS（カンマ区切り）から作る。メールは大文字小文字を区別しない */
export function loadAllowlist(env: Record<string, string | undefined> = process.env): Allowlist {
  return { emails: parseList(env.ALLOWED_EMAILS, true), subs: parseList(env.ALLOWED_SUBS, false) };
}

/**
 * 許可するか。sub が許可リストにあれば通す。そうでなければ、メールアドレスが許可リストにあり、
 * かつ Google が検証済み（email_verified が真）の場合に限って通す。リストが空なら誰も通さない。
 */
export function isAllowed(c: Candidate, list: Allowlist): boolean {
  if (c.sub && list.subs.includes(c.sub)) return true;
  if (c.email && c.emailVerified === true && list.emails.includes(c.email.toLowerCase())) return true;
  return false;
}
