import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { TABLES, listStaging } from "@/lib/data";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const staging = await listStaging();
  const dataTables = TABLES.filter((t) => t.primary).map((t) => ({ key: t.key, label: t.label }));
  return (
    <AppShell stagingCount={staging.filter((s) => s.status === "pending").length} dataTables={dataTables}>
      {children}
    </AppShell>
  );
}
