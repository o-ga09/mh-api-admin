import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/States";

export default function Loading() {
  return (
    <div role="status" aria-label="読み込み中" className="stack-lg">
      <div className="stack" style={{ gap: "0.6rem" }}>
        <Skeleton width="9rem" height="0.8rem" />
        <Skeleton width="16rem" height="1.8rem" />
      </div>
      <div className="grid-cards">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="stack" style={{ gap: "0.75rem" }}>
            <Skeleton width="3rem" height="3rem" />
            <Skeleton width="60%" />
            <Skeleton width="40%" height="1.6rem" />
          </Card>
        ))}
      </div>
      <Card className="stack" style={{ gap: "0.75rem" }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} height="1.6rem" />
        ))}
      </Card>
      <span className="sr-only">読み込み中…</span>
    </div>
  );
}
