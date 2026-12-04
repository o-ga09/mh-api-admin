import { notFound } from "next/navigation";
import { RecordView } from "@/components/views/RecordView";
import { isTableKey } from "@/lib/domain/schema";

export const metadata = { title: "データ編集" };

export default async function RecordPage({ params }: { params: Promise<{ table: string; id: string }> }) {
  const { table, id } = await params;
  if (!isTableKey(table)) notFound();
  const rowId = Number(id);
  if (!Number.isInteger(rowId) || rowId < 1) notFound();
  return <RecordView table={table} id={rowId} />;
}
