import type { ReactNode } from "react";
import { signOut } from "@/auth";
import { AppShell } from "@/components/layout/AppShell";
import { requireOperator } from "@/lib/auth/session";
import { attempt } from "@/lib/api/attempt";
import { Stack } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/States";
import { TABLES, dataSource, listStaging } from "@/lib/data";

/** 設定が不正でも画面（エラー表示）は開けるようにする。不正な設定は各ページが API のエラーとして表示する */
const isMock = () => {
  try {
    return dataSource() === "mock";
  } catch {
    return false;
  }
};

export default async function AdminLayout({ children }: { children: ReactNode }) {
  // proxy に加えて、サーバー側でも検証する（ADR-0001）
  const operator = await requireOperator();
  // 件数バッジのためだけの取得。待たずにシェルを出し（Promise のまま渡す）、API が使えないときも画面（エラー表示を含む）は開けるようにする
  const pendingCount = attempt(() => listStaging({ status: "pending", pageSize: 1 }))
    .then((r) => (r.ok ? r.data.total : null))
    .catch(() => null);
  const dataTables = TABLES.filter((t) => t.primary).map((t) => ({ key: t.key, label: t.label }));

  async function signOutAction() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <AppShell
      user={{ name: operator.email || operator.sub, email: operator.email }}
      signOutAction={signOutAction}
      stagingCount={pendingCount}
      dataTables={dataTables}
    >
      <Stack gap="lg">
        {isMock() ? (
          <Notice tone="warning" title="モックデータで表示しています（ADMIN_DATA_SOURCE=mock）">
            管理 API には接続していません。表示は固定のダミーデータで、書き込みは保存されません。
          </Notice>
        ) : null}
        {children}
      </Stack>
    </AppShell>
  );
}
