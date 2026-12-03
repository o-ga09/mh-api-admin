"use client";

import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";

export function RetryButton({ jobId }: { jobId: string }) {
  const [done, setDone] = useState(false);
  return done ? (
    <span className="muted" style={{ fontSize: "var(--text-4xs)" }}>再実行を受け付けました（モック）</span>
  ) : (
    <Button variant="small" size="sm" leadingIcon={<RefreshCw size={14} />} aria-label={`${jobId} を再実行`} onClick={() => setDone(true)}>
      再実行
    </Button>
  );
}
