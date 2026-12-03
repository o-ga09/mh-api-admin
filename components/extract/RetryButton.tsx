"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Layout";

export function RetryButton({ jobId }: { jobId: string }) {
  const [done, setDone] = useState(false);
  return done ? (
    <Text tone="muted" small>再実行を受け付けました（モック）</Text>
  ) : (
    <Button variant="small" size="sm" leadingIcon={<RefreshCw size={14} />} aria-label={`${jobId} を再実行`} onClick={() => setDone(true)}>
      再実行
    </Button>
  );
}
