import { Card } from "@/components/ui/Card";
import { Grid, Stack, VisuallyHidden } from "@/components/ui/Layout";
import { Skeleton } from "@/components/ui/States";

export default function Loading() {
  return (
    <Stack gap="lg" role="status" aria-label="読み込み中">
      <Stack gap="sm">
        <Skeleton width="9rem" height="0.8rem" />
        <Skeleton width="16rem" height="1.8rem" />
      </Stack>
      <Grid>
        {[0, 1, 2, 3].map((i) => (
          <Card key={i}>
            <Stack gap="sm">
              <Skeleton width="3rem" height="3rem" />
              <Skeleton width="60%" />
              <Skeleton width="40%" height="1.6rem" />
            </Stack>
          </Card>
        ))}
      </Grid>
      <Card>
        <Stack gap="sm">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} height="1.6rem" />
          ))}
        </Stack>
      </Card>
      <VisuallyHidden>読み込み中…</VisuallyHidden>
    </Stack>
  );
}
