import { attempt } from "./attempt.ts";
import type { UserError } from "./errors.ts";

/** Server Action の戻り値。失敗は例外ではなく値で返す（本番の Next.js は例外メッセージをクライアントに送らないため） */
export type ActionResult<T extends object = object> = ({ ok: true } & T) | { ok: false; error: UserError };

export async function runAction<T extends object>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  const r = await attempt(fn);
  return r.ok ? { ok: true, ...r.data } : { ok: false, error: r.error };
}

export const invalidInput = (title: string): ActionResult<never> => ({ ok: false, error: { title, status: 400 } });
