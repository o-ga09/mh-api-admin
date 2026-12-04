"use server";

import { invalidInput, runAction } from "@/lib/api/action";
import { requireOperator } from "@/lib/auth/session";
import { createStaging, getTableDef, issueUploadUrl } from "@/lib/data";
import { revalidateStaging } from "@/lib/data/revalidate";

/** 素材のアップロード用の署名付き URL（R2 への PUT）を発行する。ファイル本体はブラウザから R2 へ直接送る（Next.js のサーバーを通さない） */
export async function issueUploadUrlAction(input: { kind: string; filename: string; contentType: string; size: number }) {
  await requireOperator();
  const { kind, filename, contentType, size } = input;
  if ((kind !== "image" && kind !== "video") || typeof filename !== "string" || typeof contentType !== "string" || !Number.isInteger(size) || size < 1) {
    return invalidInput("リクエストの形式が正しくありません");
  }
  return runAction(async () => {
    const r = await issueUploadUrl({ kind, filename, contentType, size });
    return { mediaId: r.media.id, key: r.media.key, url: r.url, headers: r.headers, expiresAt: r.expiresAt };
  });
}

/**
 * 抽出結果の候補を「承認待ち」に登録する。抽出ジョブ（Vertex AI）はまだ無いので、いまは操作者が抽出済みの JSON を直接渡す。
 * 候補は承認されるまで本番テーブルに入らない。
 */
export async function createStagingAction(input: { resource: string; extracted: unknown; mediaId?: number | null }) {
  await requireOperator();
  const { resource, extracted, mediaId } = input;
  if (!getTableDef(resource) || typeof extracted !== "object" || extracted === null || Array.isArray(extracted)) {
    return invalidInput("種別と、JSON オブジェクトの抽出結果を指定してください");
  }
  const jobId = `manual-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}-${crypto.randomUUID().slice(0, 8)}`;
  return runAction(async () => {
    const item = await createStaging({ jobId, resource, mediaId: mediaId ?? null, extracted: extracted as Record<string, unknown> });
    revalidateStaging();
    return { id: item.id, jobId: item.jobId };
  });
}
