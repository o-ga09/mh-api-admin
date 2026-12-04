import type { ReactNode } from "react";
import { signOut } from "@/auth";
import { AppShell } from "@/components/layout/AppShell";
import { AppProviders } from "@/components/providers/AppProviders";
import { Stack } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/States";
import { requireOperator } from "@/lib/auth/session";
import { TABLES } from "@/lib/domain/schema";
import { MOCKING_ENABLED } from "@/lib/mocking";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // proxy に加えて、サーバー側でも検証する（ADR-0001）。データの取得は画面（クライアント）が TanStack Query で /api/proxy を呼ぶ
  const operator = await requireOperator();
  const dataTables = TABLES.filter((t) => t.primary).map((t) => ({ key: t.key, label: t.label }));

  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <AppProviders>
      <AppShell user={{ name: operator.email || operator.sub, email: operator.email }} signOutAction={signOutAction} dataTables={dataTables}>
        <Stack gap="lg">
          {MOCKING_ENABLED ? (
            <Notice tone="warning" title="モックデータで表示しています（NEXT_PUBLIC_API_MOCKING=enabled）">
              管理 API には接続していません。MSW が API の応答を差し替えていて、書き込みはこのタブのメモリにだけ反映されます（再読み込みで元に戻ります）。
            </Notice>
          ) : null}
          {children}
        </Stack>
      </AppShell>
    </AppProviders>
  );
}
