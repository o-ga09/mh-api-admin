"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { UploadUrlInput } from "../api/client.ts";
import { adminApi } from "./client.ts";
import { keys } from "./keys.ts";

/** 素材のアップロード用の署名付き URL（R2 への PUT）を発行する。ファイル本体はブラウザから R2 へ直接送る（Next.js のサーバーを通さない） */
export function useIssueUploadUrl() {
  return useMutation({ mutationFn: (input: UploadUrlInput) => adminApi.issueUploadUrl(input) });
}

/** 素材の閲覧用（GET）の署名付き URL。有効期限は短い（既定 5 分）ので、長く使い回さない */
export function useViewUrl(mediaId: number | null) {
  return useQuery({ queryKey: keys.media(mediaId ?? 0), queryFn: () => adminApi.issueViewUrl(mediaId as number), enabled: mediaId !== null, staleTime: 60_000, gcTime: 60_000, retry: false });
}
