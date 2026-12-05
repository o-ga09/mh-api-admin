import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { loadAllowlist } from "@/lib/auth/allowlist";
import { guard } from "@/lib/auth/guard";
import { operatorFromSession } from "@/lib/auth/operator";

// 全画面を認証必須にする（ADR-0001）。プレビュー環境にも同じ proxy がかかる。
// 除外: /api/auth（Auth.js）、/api/proxy（ブラウザから管理 API を呼ぶ中継。エンドポイントごとの Route Handler 自身がセッションを検証して 401 の JSON を返す）、/api/admin（route.go。HMAC 署名と許可リストを Go 側で検査する。Next.js のサーバーが自分自身を署名付きで呼ぶためセッション Cookie が無い）、
// 静的ファイル、robots.txt。認可は Server Component / Server Action / 中継 Route Handler（/api/proxy）の入口でも検証する（lib/auth/session.ts）。
export default auth((req) => {
  const { pathname, search } = req.nextUrl;
  const result = guard(pathname, search, operatorFromSession(req.auth, loadAllowlist()));
  return result.action === "redirect" ? NextResponse.redirect(new URL(result.to, req.nextUrl)) : NextResponse.next();
});

export const config = {
  matcher: ["/((?!api/auth(?:/|$)|api/admin(?:/|$)|api/proxy(?:/|$)|_next/static|_next/image|favicon\\.ico$|icon\\.svg$|robots\\.txt$).*)"],
};
