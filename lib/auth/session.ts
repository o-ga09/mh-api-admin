import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { loadAllowlist } from "./allowlist";
import { operatorFromSession, type SessionOperator } from "./operator";

/** 現在の操作者。未ログイン・許可リスト外なら null */
export async function getOperator(): Promise<SessionOperator | null> {
  return operatorFromSession(await auth(), loadAllowlist());
}

/** Server Component / Server Action / Route Handler の入口で呼ぶ。proxy だけに頼らない（ADR-0001） */
export async function requireOperator(): Promise<SessionOperator> {
  const op = await getOperator();
  if (!op) redirect("/login");
  return op;
}
