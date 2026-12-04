import type { SessionOperator } from "./operator.ts";

export type GuardResult = { action: "allow" } | { action: "redirect"; to: string };

/** 全画面の保護。未ログインはログイン画面へ（元の場所を callbackUrl に持つ）。ログイン済みでログイン画面を開いたらトップへ */
export function guard(pathname: string, search: string, operator: SessionOperator | null): GuardResult {
  const onLogin = pathname === "/login" || pathname.startsWith("/login/");
  if (operator) return onLogin ? { action: "redirect", to: "/" } : { action: "allow" };
  if (onLogin) return { action: "allow" };
  const back = pathname + search;
  return { action: "redirect", to: back === "/" ? "/login" : `/login?callbackUrl=${encodeURIComponent(back)}` };
}
