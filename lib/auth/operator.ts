import { isAllowed, type Allowlist } from "./allowlist.ts";

export type SessionLike = { user?: { id?: string | null; email?: string | null; googleEmailVerified?: boolean | null } | null } | null | undefined;

export type SessionOperator = { sub: string; email: string };

/**
 * セッションから操作者（sub、email）を取り出す。セッションが無い・許可リストから外れた場合は null。
 * セッションの有効期間中に許可リストが変わっても追従するよう、毎回照合する（ADR-0002）。
 */
export function operatorFromSession(session: SessionLike, list: Allowlist): SessionOperator | null {
  const u = session?.user;
  if (!u?.id) return null;
  if (!isAllowed({ sub: u.id, email: u.email, emailVerified: u.googleEmailVerified }, list)) return null;
  return { sub: u.id, email: u.email ?? "" };
}
