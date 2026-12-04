import { AuthError } from "next-auth";
import { signIn } from "@/auth";
import { LoginPanel } from "@/components/auth/LoginPanel";

export const metadata = { title: "ログイン" };

/** 同じオリジンの相対パスだけを戻り先にする */
function safeCallback(raw: string | undefined): string {
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/login") ? raw : "/";
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; callbackUrl?: string }> }) {
  const { error, callbackUrl } = await searchParams;
  const redirectTo = safeCallback(callbackUrl);

  async function loginWithGoogle() {
    "use server";
    try {
      await signIn("google", { redirectTo });
    } catch (e) {
      // 許可外は signIn コールバックが false を返し、Auth.js がこの画面へ error=AccessDenied で戻す。その他の認証エラーも同じ画面で表示する
      if (e instanceof AuthError) return;
      throw e;
    }
  }

  // Auth.js の AccessDenied = 許可リスト外（signIn コールバックが false）
  const state = !error ? null : error === "AccessDenied" ? "denied" : "failed";
  return <LoginPanel state={state} action={loginWithGoogle} />;
}
