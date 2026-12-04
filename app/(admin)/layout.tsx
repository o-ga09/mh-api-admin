import type { ReactNode } from "react";
import { signOut } from "@/auth";
import { AppShell } from "@/components/layout/AppShell";
import { requireOperator } from "@/lib/auth/session";
import { TABLES, listStaging } from "@/lib/data";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // proxy に加えて、サーバー側でも検証する（ADR-0001）
  const operator = await requireOperator();
  const staging = await listStaging();
  const dataTables = TABLES.filter((t) => t.primary).map((t) => ({ key: t.key, label: t.label }));

  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <AppShell
      user={{ name: operator.email || operator.sub, email: operator.email }}
      signOutAction={signOutAction}
      stagingCount={staging.filter((s) => s.status === "pending").length}
      dataTables={dataTables}
    >
      {children}
    </AppShell>
  );
}
