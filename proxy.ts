import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { loadAllowlist } from "@/lib/auth/allowlist";
import { guard } from "@/lib/auth/guard";
import { operatorFromSession } from "@/lib/auth/operator";

// 全画面を認証必須にする（ADR-0001）。プレビュー環境にも同じ proxy がかかる。
// 除外: /api/auth（Auth.js）、/api/admin（route.go。HMAC 署名と許可リストを Go 側で検査する。Next.js のサーバーが自分自身を署名付きで呼ぶためセッション Cookie が無い）、
// 静的ファイル、robots.txt。認可は Server Component / Server Action / 署名付き fetch の入口でも検証する（lib/auth/session.ts）。
export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const result = guard(pathname, search, operatorFromSession(req.auth, loadAllowlist()));
  return result.action === "redirect" ? NextResponse.redirect(new URL(result.to, req.nextUrl)) : NextResponse.next();
});

export const config = {
  matcher: ["/((?!api/auth(?:/|$)|api/admin(?:/|$)|_next/static|_next/image|favicon\\.ico$|robots\\.txt$).*)"],
};
