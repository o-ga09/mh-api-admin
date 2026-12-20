"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { ClassifyMediaInput, CreateJobInput, ListJobsParams } from "../api/client.ts";
import { jobRefetchInterval } from "../domain/job-view.ts";
import { adminApi } from "./client.ts";
import { keys } from "./keys.ts";

/** 抽出ジョブの一覧。進行中（待機・抽出中）のジョブがあれば、数秒ごとに取り直す */
export function useJobList(params: ListJobsParams) {
  return useQuery({
    queryKey: keys.jobList(params),
    queryFn: () => adminApi.listJobs(params),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => jobRefetchInterval(q.state.data?.items.map((j) => j.status) ?? []),
  });
}

/** 抽出ジョブ 1 件。進行中なら数秒ごとに取り直す（完了すると候補が登録される） */
export function useJob(id: number | null) {
  return useQuery({
    queryKey: keys.job(id ?? 0),
    queryFn: () => adminApi.getJob(id as number),
    enabled: id !== null,
    retry: false,
    refetchInterval: (q) => jobRefetchInterval(q.state.data ? [q.state.data.status] : []),
  });
}

/** ジョブの作成・再試行は、ジョブの一覧・詳細と、承認待ちの件数（候補が増える）に効く */
function useInvalidateJobs() {
  const qc = useQueryClient();
  return () => Promise.all([keys.jobs, keys.staging, keys.counts].map((queryKey) => qc.invalidateQueries({ queryKey })));
}

export function useCreateJob() {
  const invalidate = useInvalidateJobs();
  return useMutation({ mutationFn: (input: CreateJobInput) => adminApi.createJob(input), onSuccess: invalidate });
}

export function useClassifyMedia() {
  return useMutation({ mutationFn: (input: ClassifyMediaInput) => adminApi.classifyMedia(input) });
}

export function useRetryJob() {
  const invalidate = useInvalidateJobs();
  return useMutation({ mutationFn: (id: number) => adminApi.retryJob(id), onSuccess: invalidate });
}

export function useCancelJob() {
  const invalidate = useInvalidateJobs();
  return useMutation({ mutationFn: (id: number) => adminApi.cancelJob(id), onSuccess: invalidate });
}

/**
 * ジョブの状態が変わったら、候補（ステージング）を取り直す。進行中のジョブの候補は、完了した時点で一度に登録される。
 * 画面は、ジョブが進行中の間だけ候補を定期的に取り直すので、完了を見届けた直後にもう一度取り直さないと、空の表示が残る。
 */
export function useRefreshStagingOnJobChange(status: string | undefined) {
  const qc = useQueryClient();
  useEffect(() => {
    if (status) void qc.invalidateQueries({ queryKey: keys.staging });
  }, [status, qc]);
}
