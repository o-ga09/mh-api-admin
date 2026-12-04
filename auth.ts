import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { isAllowed, loadAllowlist } from "@/lib/auth/allowlist";

// Google ログイン + 許可リスト（ADR-0002）。環境変数: AUTH_SECRET / AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET / ALLOWED_EMAILS / ALLOWED_SUBS
// セッションは JWT（Cookie）。DB は使わない。許可リストの照合はサインイン時と、セッションを使うたびに行う（lib/auth/session.ts）。
export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt", maxAge: 60 * 60 * 8 },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    // false を返すとセッションを作らず、/login?error=AccessDenied へ戻す
    signIn({ account, profile }) {
      return isAllowed(
        { sub: account?.providerAccountId ?? profile?.sub, email: profile?.email, emailVerified: profile?.email_verified },
        loadAllowlist(),
      );
    },
    jwt({ token, account, profile }) {
      // 識別は Google の sub を主にする。email は表示・監査用
      if (account && profile) {
        token.sub = account.providerAccountId;
        token.email = profile.email;
        token.googleEmailVerified = profile.email_verified === true;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.sub ?? "";
      session.user.googleEmailVerified = token.googleEmailVerified === true;
      return session;
    },
  },
});
