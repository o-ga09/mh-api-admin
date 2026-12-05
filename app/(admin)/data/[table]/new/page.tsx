import { notFound } from "next/navigation";
import { NewRecordView } from "@/components/views/NewRecordView";
import { PageHeader } from "@/components/ui/PageHeader";
import { getTableDef, isTableKey } from "@/lib/domain/schema";
import { Stack } from "@/components/ui/Layout";

export const metadata = { title: "新規作成" };

export default async function NewRecordPage({ params }: { params: Promise<{ table: string }> }) {
  const { table } = await params;
  if (!isTableKey(table)) notFound();
  const def = getTableDef(table)!;
  return (
    <Stack gap="lg">
      <PageHeader eyebrow="NEW" emoji={def.emoji} title={`${def.label}を新規作成`} breadcrumbs={[{ label: "データ管理", href: "/data" }, { label: def.label, href: `/data/${table}` }, { label: "新規作成" }]} />
      <NewRecordView tableKey={table} />
    </Stack>
  );
}
