import { Stack, VisuallyHidden } from "./Layout";
import { Skeleton } from "./States";

/** 読み込み中の表示（表・カード用のスケルトン） */
export function LoadingState({ rows = 5 }: { rows?: number }) {
  return (
    <Stack gap="sm" role="status" aria-label="読み込み中">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height="1.6rem" />
      ))}
      <VisuallyHidden>読み込み中…</VisuallyHidden>
    </Stack>
  );
}
