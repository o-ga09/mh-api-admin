"use client";

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorState } from "@/components/ui/States";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <Card>
      <ErrorState title="データを取得できませんでした" actions={<Button variant="secondary" onClick={reset}>再読み込み</Button>}>
        API からの取得に失敗しました。時間をおいて、もう一度お試しください。{error.digest ? `（エラー ID: ${error.digest}）` : null}
      </ErrorState>
    </Card>
  );
}
