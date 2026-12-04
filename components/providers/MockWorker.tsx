"use client";

import { useEffect } from "react";
import { worker } from "@/mocks/browser";

// 開発時の StrictMode は effect を 2 回実行するが、Service Worker の起動は 1 回だけにする（2 回目は同じ Promise を待つ）
let started: Promise<unknown> | undefined;

/** MSW の Service Worker を起動する（ブラウザ専用。AppProviders から ssr: false で読み込む）。起動したら onReady を呼ぶ */
export default function MockWorker({ onReady }: { onReady: () => void }) {
  useEffect(() => {
    let cancelled = false;
    started ??= worker.start({ onUnhandledFrame: "bypass", quiet: true });
    started.then(() => {
      if (!cancelled) onReady();
    });
    return () => {
      cancelled = true;
    };
  }, [onReady]);
  return null;
}
