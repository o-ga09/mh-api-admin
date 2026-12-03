import { StagingTable } from "@/components/extract/StagingTable";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { applyMockState, getTableDef, listStaging } from "@/lib/data";
import { Stack } from "@/components/ui/Layout";

export const metadata = { title: "承認待ち" };

export default async function StagingPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const mock = await applyMockState((await searchParams).state);
  const items = mock === "empty" ? [] : await listStaging();
  return (
    <Stack gap="lg">
      <PageHeader eyebrow="STAGING" emoji="📥" title="承認待ち" description="抽出結果は、ここで承認するまで本番 DB に入りません。承認後に「反映」で登録します。検証エラーの候補は承認できません。" />
      <Card flush>
        <StagingTable initial={items.map((s) => ({ ...s, tableLabel: getTableDef(s.table)?.label ?? s.table }))} />
      </Card>
    </Stack>
  );
}
