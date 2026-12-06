import { CircleCheck, TriangleAlert } from "lucide-react";
import { Stack, Text } from "@/components/ui/Layout";
import { Notice } from "@/components/ui/States";
import type { ApproveProgress } from "@/lib/domain/csv-import";

export function ApproveResult({ progress, running }: { progress: ApproveProgress; running: boolean }) {
  return (
    <Stack gap="sm">
      <Notice tone={progress.failedCount > 0 ? "warning" : "success"}>
        {running ? "承認中… " : ""}承認 {progress.approved} 件{progress.failedCount > 0 ? `、承認できなかった候補 ${progress.failedCount} 件` : ""}。
      </Notice>
      {progress.failures.length > 0 ? (
        <>
          <Text small tone="muted">承認できなかった候補は承認待ちに残っています。参照先を先に承認するか、承認待ちで修正・却下してください（先頭 {progress.failures.length} 件を表示）。</Text>
          <ul aria-label="承認できなかった候補">
            {progress.failures.map((f) => (
              <li key={f.id}>
                <TriangleAlert size={14} aria-hidden="true" /> 候補 #{f.id}: {f.message}
              </li>
            ))}
          </ul>
        </>
      ) : progress.done && !running ? (
        <Text small tone="muted"><CircleCheck size={14} aria-hidden="true" /> すべて承認しました。</Text>
      ) : null}
    </Stack>
  );
}
