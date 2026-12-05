"use client";

import { useEffect, useMemo, useState } from "react";
import { jobToEvent, parseJobEvent } from "../api/job-events.ts";
import type { JobEvent } from "../api/schemas.ts";
import { useJob } from "./jobs.ts";

export type StreamMode = "idle" | "live" | "polling";

/**
 * 抽出ジョブの途中状態を SSE（同一オリジンの /api/proxy/extraction/jobs/{id}/events）で受ける。
 * EventSource が無い・接続を打ち切られた・サーバーが error を返したときは、ジョブ 1 件のポーリング（useJob）に切り替える
 * （その間は途中の項目は届かず、完了すると候補がステージングに並ぶ）。一時的な切断は EventSource が自動で再接続し、
 * 再接続の最初のイベントで追いつく（イベントは差分ではなく全状態）。
 */
export function useJobStream(jobId: number | null): { event: JobEvent | null; mode: StreamMode } {
  // どのジョブの値かを一緒に持つ（ジョブが変わったら前のジョブの値は使わない。effect の中で初期化しない）
  const [liveFor, setLiveFor] = useState<{ jobId: number; event: JobEvent } | null>(null);
  const [fallbackFor, setFallbackFor] = useState<number | null>(null);
  const unsupported = jobId !== null && typeof EventSource === "undefined";

  useEffect(() => {
    if (jobId === null || typeof EventSource === "undefined") return;
    const es = new EventSource(`/api/proxy/extraction/jobs/${jobId}/events`);
    const onEvent = (e: Event) => {
      const ev = parseJobEvent((e as MessageEvent<string>).data);
      if (!ev) return;
      setLiveFor({ jobId, event: ev });
      if (ev.status === "extracted" || ev.status === "failed") es.close();
    };
    for (const name of ["progress", "done", "failed"]) es.addEventListener(name, onEvent);
    es.addEventListener("error", (e) => {
      // サーバーが送る error イベント（data あり）と、接続自体のエラー（data なし）がある。前者・接続が閉じたときはポーリングへ
      if ((e as MessageEvent).data || es.readyState === EventSource.CLOSED) {
        es.close();
        setFallbackFor(jobId);
      }
    });
    return () => es.close();
  }, [jobId]);

  const fallback = unsupported || (jobId !== null && fallbackFor === jobId);
  const polled = useJob(fallback ? jobId : null);
  const polledEvent = useMemo(() => (polled.data ? jobToEvent(polled.data) : null), [polled.data]);
  if (jobId === null) return { event: null, mode: "idle" };
  return fallback ? { event: polledEvent, mode: "polling" } : { event: liveFor?.jobId === jobId ? liveFor.event : null, mode: "live" };
}
