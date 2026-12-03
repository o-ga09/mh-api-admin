import { LoginPanel } from "@/components/auth/LoginPanel";

export const metadata = { title: "ログイン" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <LoginPanel denied={error === "denied"} />;
}
