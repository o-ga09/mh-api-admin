"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useCallback, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api/errors";
import { MOCKING_ENABLED } from "@/lib/mocking";

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        // 4xx（入力や権限の問題）は繰り返しても直らない。接続失敗・5xx だけ 1 回だけ再試行する
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 1,
      },
    },
  });
}

// msw/browser は Node 向けの解決を持たないので、サーバーの描画には含めない（ssr: false）。モックが無効なときは読み込みもしない
const MockWorker = MOCKING_ENABLED ? dynamic(() => import("./MockWorker"), { ssr: false }) : null;

/** NEXT_PUBLIC_API_MOCKING=enabled のとき、MSW の Service Worker が起動するまで子を表示しない（起動前の呼び出しが本物の API に飛ばないように） */
function MockGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(!MockWorker);
  const onReady = useCallback(() => setReady(true), []);
  return (
    <>
      {MockWorker && !ready ? <MockWorker onReady={onReady} /> : null}
      {ready ? children : null}
    </>
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <MockGate>{children}</MockGate>
    </QueryClientProvider>
  );
}
