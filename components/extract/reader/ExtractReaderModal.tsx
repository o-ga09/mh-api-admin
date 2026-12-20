"use client";

import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Film, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { Notice } from "@/components/ui/States";
import { ApiError, userErrorText } from "@/lib/api/errors";
import { putToR2 } from "@/lib/api/r2";
import type { StagingItemDto } from "@/lib/api/schemas";
import {
  activeCandidates,
  bindStagingItems,
  editField,
  emptyFill,
  foldEvent,
  setCandidateExcluded,
} from "@/lib/domain/extract-fill";
import { buildCorrected, validate } from "@/lib/domain/form";
import { getTableDef, isTableKey, TABLES } from "@/lib/domain/schema";
import type { TableKey } from "@/lib/domain/types";
import { createFrameCapturer, extractClassifyFrames, type CapturedFrame, type FrameCapturer } from "@/lib/media/frame-capture";
import { adminApi } from "@/lib/queries/client";
import { userError } from "@/lib/queries/error";
import { useApproveJob } from "@/lib/queries/import";
import { useJobStream } from "@/lib/queries/job-stream";
import { useCancelJob, useClassifyMedia, useCreateJob } from "@/lib/queries/jobs";
import { keys } from "@/lib/queries/keys";
import { useIssueUploadUrl } from "@/lib/queries/media";
import { useStagingList } from "@/lib/queries/staging";
import { CandidateCardList } from "./CandidateCardList";
import { CandidateDetailDialog } from "./CandidateDetailDialog";
import styles from "./ExtractReaderModal.module.css";
import { MediaScanPane, type ActiveCandidateMarker, type ReaderPhase } from "./MediaScanPane";

interface Session {
  file: File;
  previewUrl: string;
  mediaId: number | null;
  jobId: number | null;
  resource: TableKey | null;
  manualOverride: boolean;
  classifyReason: string | null;
  cancelled: boolean;
  error: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** 開いた画面のコンテキスト（自動判定が失敗したときのフォールバック種別。既定 armor） */
  fallbackResource?: TableKey;
}

/**
 * 固定サイズ・2 ペインの動画／画像リアルタイム読み取りモーダル（docs/08-extract-reader-modal.md）。
 * - 種別を選ばずファイルを投入すると、R2 アップロードと並列で代表フレームから種別を自動判定し解析を開始する
 * - 誤判定時はヘッダーの種別セレクトから切り替えるだけで、同一 mediaId を再利用して再解析できる
 * - 基本は「承認待ちに保存」。全件の検証エラーが 0 件のときのみ、確認ダイアログ付きで「承認して本番へ反映」も選べる
 */
export function ExtractReaderModal({ open, onClose, fallbackResource = "armor" }: Props) {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const capturerRef = useRef<FrameCapturer | null>(null);
  const runIdRef = useRef(0);

  const issueUrl = useIssueUploadUrl();
  const classifyMedia = useClassifyMedia();
  const createJob = useCreateJob();
  const cancelJob = useCancelJob();
  const approveJob = useApproveJob();

  const [dragOver, setDragOver] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [fill, setFill] = useState(emptyFill);
  const [thumbs, setThumbs] = useState<Record<number, CapturedFrame>>({});
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [detailIndex, setDetailIndex] = useState<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [savedResult, setSavedResult] = useState<{ mode: "staging" | "approved"; count: number; jobId: number; resource: TableKey } | null>(null);

  const { event, mode } = useJobStream(open && !session?.cancelled ? (session?.jobId ?? null) : null);
  const tableDef = session?.resource ? getTableDef(session.resource) ?? null : null;

  // 新しい SSE イベントを描画中に畳み込む（effect で setState しない）
  const [seenEvent, setSeenEvent] = useState<typeof event>(null);
  if (event !== seenEvent) {
    setSeenEvent(event);
    if (event && tableDef && !session?.cancelled) {
      setFill((s) => foldEvent(s, event, tableDef.fields));
    }
  }

  const jobDone = event?.status === "extracted";
  const jobFailed = event?.status === "failed";

  // 抽出完了後にステージング行を取得して stagingId と未受信フィールドを紐付ける
  const stagedQuery = useStagingList(
    { jobId: String(session?.jobId ?? ""), pageSize: 100 },
    { enabled: open && jobDone && session?.jobId !== null },
  );
  const stagedItems = useMemo(() => stagedQuery.data?.items ?? [], [stagedQuery.data]);
  const [boundJobKey, setBoundJobKey] = useState<string | null>(null);
  const currentBindKey = session?.jobId && stagedItems.length > 0 ? `${session.jobId}:${stagedItems.length}` : null;
  if (currentBindKey && currentBindKey !== boundJobKey && tableDef) {
    setBoundJobKey(currentBindKey);
    setFill((s) => bindStagingItems(s, stagedItems, tableDef.fields));
  }

  // 候補の sec / bbox が確定したらオフスクリーン Canvas でクロップサムネイル＆全体フレームを切り出す
  const capturedKeysRef = useRef<Map<number, string>>(new Map());
  useEffect(() => {
    const cap = capturerRef.current;
    if (!cap || !session || session.cancelled) return;
    let cancelled = false;
    fill.candidates.forEach((cand, idx) => {
      const bucket = cand.sec !== null ? Math.round(cand.sec * 5) : session.file.type.startsWith("image/") ? 0 : -1;
      if (bucket < 0) return;
      const key = `${bucket}|${cand.bbox ? cand.bbox.join(",") : "full"}`;
      if (capturedKeysRef.current.get(idx) === key) return;
      capturedKeysRef.current.set(idx, key);
      void cap.captureAt(cand.sec, cand.bbox ?? null).then((frame) => {
        if (cancelled || !frame) return;
        setThumbs((prev) => (prev[idx]?.thumbUrl === frame.thumbUrl && prev[idx]?.fullUrl === frame.fullUrl ? prev : { ...prev, [idx]: frame }));
      });
    });
    return () => {
      cancelled = true;
    };
  }, [fill.candidates, session]);

  // アンマウント・クローズ時のリソース解放
  useEffect(() => {
    return () => {
      capturerRef.current?.dispose();
      capturerRef.current = null;
    };
  }, []);

  // Esc キーで親モーダルを閉じる（子モーダルや確認ダイアログが開いている間はそちらが優先）
  useEffect(() => {
    if (!open || detailIndex !== null || confirmApprove) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, detailIndex, confirmApprove, onClose]);

  function resetSession() {
    runIdRef.current += 1;
    capturerRef.current?.dispose();
    capturerRef.current = null;
    capturedKeysRef.current.clear();
    if (session?.previewUrl) URL.revokeObjectURL(session.previewUrl);
    setSession(null);
    setFill(emptyFill());
    setThumbs({});
    setHoveredIndex(null);
    setDetailIndex(null);
    setCancelling(false);
    setSaveError(null);
    setSavedResult(null);
    setConfirmApprove(false);
    setBoundJobKey(null);
    setSeenEvent(null);
  }

  function handleClose() {
    resetSession();
    onClose();
  }

  async function startFile(file: File) {
    const runId = ++runIdRef.current;
    capturerRef.current?.dispose();
    capturedKeysRef.current.clear();
    if (session?.previewUrl) URL.revokeObjectURL(session.previewUrl);

    const previewUrl = URL.createObjectURL(file);
    capturerRef.current = createFrameCapturer(file, previewUrl);

    setFill(emptyFill());
    setThumbs({});
    setHoveredIndex(null);
    setDetailIndex(null);
    setCancelling(false);
    setSaveError(null);
    setSavedResult(null);
    setBoundJobKey(null);
    setSeenEvent(null);
    setSession({
      file,
      previewUrl,
      mediaId: null,
      jobId: null,
      resource: null,
      manualOverride: false,
      classifyReason: null,
      cancelled: false,
      error: null,
    });

    const kind = file.type.startsWith("video/") ? "video" : "image";

    // R2 アップロードと、軽量代表フレームによる種別自動判定を並列で実行する
    const uploadPromise = (async () => {
      const issued = await issueUrl.mutateAsync({ kind, filename: file.name, contentType: file.type || "application/octet-stream", size: file.size });
      const failure = await putToR2(file, issued.url, issued.headers);
      if (failure) throw new Error(failure);
      return issued.media.id;
    })();

    const classifyPromise = (async (): Promise<{ resource: TableKey; reason: string | null }> => {
      try {
        const frames = await extractClassifyFrames(file);
        if (frames.length === 0) {
          return { resource: fallbackResource, reason: null };
        }
        const res = await classifyMedia.mutateAsync({ frames, filename: file.name });
        const key = isTableKey(res.resource) ? res.resource : fallbackResource;
        return { resource: key, reason: res.reason };
      } catch {
        // 自動判定が一時失敗しても抽出自体は止めず、既定種別へフォールバック（ヘッダーから切替可能）
        return { resource: fallbackResource, reason: null };
      }
    })();

    try {
      const [mediaId, classified] = await Promise.all([uploadPromise, classifyPromise]);
      if (runId !== runIdRef.current) return;

      setSession((prev) => (prev ? { ...prev, mediaId, resource: classified.resource, classifyReason: classified.reason } : prev));
      const job = await createJob.mutateAsync({ mediaId, resource: classified.resource });
      if (runId !== runIdRef.current) return;
      setSession((prev) => (prev ? { ...prev, jobId: job.id } : prev));
    } catch (e) {
      if (runId !== runIdRef.current) return;
      const msg = e instanceof Error && !userError(e) ? e.message : userErrorText(userError(e));
      setSession((prev) => (prev ? { ...prev, error: msg } : prev));
    }
  }

  /** ヘッダーの種別セレクトを変更したとき、同じ mediaId を再利用して再アップロードなしで再解析する */
  async function handleOverrideResource(nextResource: TableKey) {
    if (!session || !session.mediaId || session.resource === nextResource) return;
    const runId = ++runIdRef.current;
    capturedKeysRef.current.clear();
    setFill(emptyFill());
    setThumbs({});
    setHoveredIndex(null);
    setDetailIndex(null);
    setCancelling(false);
    setSaveError(null);
    setBoundJobKey(null);
    setSeenEvent(null);
    setSession((prev) => (prev ? { ...prev, resource: nextResource, manualOverride: true, jobId: null, cancelled: false, error: null } : prev));
    try {
      const job = await createJob.mutateAsync({ mediaId: session.mediaId, resource: nextResource });
      if (runId !== runIdRef.current) return;
      setSession((prev) => (prev ? { ...prev, jobId: job.id } : prev));
    } catch (e) {
      if (runId !== runIdRef.current) return;
      setSession((prev) => (prev ? { ...prev, error: userErrorText(userError(e)) } : prev));
    }
  }

  /** 解析を中止する（合意どおり、途中まで見つかった候補は破棄してジョブを停止する） */
  async function handleCancelExtraction() {
    if (!session || cancelling) return;
    runIdRef.current += 1;
    setCancelling(true);
    setSaveError(null);
    const currentJobId = session.jobId;
    try {
      if (currentJobId !== null) {
        await cancelJob.mutateAsync(currentJobId);
      }
    } catch (e) {
      // 既に完了していた場合など 409 はそのまま画面上の中止処理へ進める
      if (!(e instanceof ApiError && e.status === 409)) {
        setSaveError(userErrorText(userError(e)));
      }
    } finally {
      capturedKeysRef.current.clear();
      setFill(emptyFill());
      setThumbs({});
      setHoveredIndex(null);
      setDetailIndex(null);
      setCancelling(false);
      setSession((prev) => (prev ? { ...prev, cancelled: true } : prev));
    }
  }

  const active = useMemo(() => activeCandidates(fill), [fill]);
  const stagedById = useMemo(() => new Map<number, StagingItemDto>(stagedItems.map((it) => [it.id, it])), [stagedItems]);

  // 全件バリデーション通過判定（案 B：0 件エラーのときのみ「承認して本番へ反映」を有効化）
  const totalValidationErrors = useMemo(() => {
    if (!tableDef) return 0;
    return active.reduce((sum, { candidate }) => sum + Object.keys(validate(tableDef.fields, candidate.values)).length, 0);
  }, [active, tableDef]);

  const allBound = active.length > 0 && active.every(({ candidate }) => candidate.stagingId !== null);
  const canSaveStaging = Boolean(session?.jobId && jobDone && allBound && !saving);
  const canApproveDirect = canSaveStaging && totalValidationErrors === 0;

  /** 除外された候補を reject、編集された候補を saveCorrected で反映する */
  async function persistChanges(): Promise<boolean> {
    if (!tableDef) return false;
    setSaveError(null);
    let hasServerErrors = false;

    for (const cand of fill.candidates) {
      if (!cand.stagingId) continue;
      if (cand.excluded) {
        const st = stagedById.get(cand.stagingId);
        if (!st || st.status === "pending") {
          await adminApi.rejectStaging(cand.stagingId, "読み取り時に除外");
        }
        continue;
      }
      if (Object.keys(cand.touched).length > 0) {
        const st = stagedById.get(cand.stagingId);
        const basePayload = st?.payload ?? {};
        const corrected = buildCorrected(tableDef.fields, basePayload, cand.values);
        const updated = await adminApi.saveCorrected(cand.stagingId, corrected);
        if (updated.validationErrors.length > 0) hasServerErrors = true;
      } else {
        const st = stagedById.get(cand.stagingId);
        if (st && st.validationErrors.length > 0) hasServerErrors = true;
      }
    }

    await Promise.all([keys.staging, keys.jobs, keys.counts].map((queryKey) => qc.invalidateQueries({ queryKey })));
    return !hasServerErrors;
  }

  async function handleSaveStaging() {
    if (!session?.jobId || !session.resource) return;
    setSaving(true);
    try {
      await persistChanges();
      setSavedResult({ mode: "staging", count: active.length, jobId: session.jobId, resource: session.resource });
    } catch (e) {
      setSaveError(userErrorText(userError(e)));
    } finally {
      setSaving(false);
    }
  }

  async function handleApproveAll() {
    if (!session?.jobId || !session.resource) return;
    setSaving(true);
    setConfirmApprove(false);
    try {
      const ok = await persistChanges();
      if (!ok) {
        setSaveError("サーバー側の検証でエラーが残っている候補があります。内容を確認して修正するか、承認待ちに保存してください。");
        return;
      }
      const res = await approveJob.mutateAsync({ jobId: String(session.jobId) });
      if (res.failedCount > 0) {
        const firstMsg = res.failures[0]?.message ?? "検証エラー";
        setSaveError(`${res.failedCount} 件の反映に失敗しました（${firstMsg}）。承認待ち画面で確認してください。`);
        return;
      }
      setSavedResult({ mode: "approved", count: res.approved || active.length, jobId: session.jobId, resource: session.resource });
    } catch (e) {
      setSaveError(userErrorText(userError(e)));
    } finally {
      setSaving(false);
    }
  }

  const thumbUrls = useMemo(() => {
    const out: Record<number, string> = {};
    for (const [k, v] of Object.entries(thumbs)) out[Number(k)] = v.thumbUrl;
    return out;
  }, [thumbs]);

  if (!open) return null;

  const phase: ReaderPhase = savedResult
    ? "saved"
    : !session
      ? "idle"
      : session.cancelled
        ? "cancelled"
        : session.error || jobFailed
          ? "failed"
          : session.resource === null
            ? "classifying"
            : session.jobId === null
              ? "uploading"
              : jobDone
                ? "extracted"
                : event?.status === "extracting"
                  ? "extracting"
                  : "queued";

  const reading = phase === "classifying" || phase === "uploading" || phase === "queued" || phase === "extracting";

  const markers: ActiveCandidateMarker[] = active.map(({ candidate, index }) => ({
    index,
    title: (tableDef ? candidate.values[tableDef.nameKey] : "") || `候補 ${index + 1}`,
    sec: candidate.sec,
    bbox: candidate.bbox ?? null,
    thumbUrl: thumbs[index]?.thumbUrl ?? null,
  }));

  const detailPos = detailIndex !== null ? active.findIndex((a) => a.index === detailIndex) : -1;
  const detailEntry = detailPos >= 0 ? active[detailPos] : null;

  return (
    <>
      <div
        className={styles.backdrop}
        onClick={(e) => {
          if (e.target === e.currentTarget && !saving) handleClose();
        }}
      >
        <div role="dialog" aria-modal="true" aria-labelledby="extract-reader-title" className={styles.modal}>
          {/* ヘッダー */}
          <div className={styles.header}>
            <div className={styles.headerMain}>
              <h2 id="extract-reader-title" className={styles.title}>
                動画・画像から読み取る
              </h2>
              {phase === "classifying" ? (
                <span className={styles.detectingPill}>
                  <Sparkles size={13} aria-hidden="true" />
                  種別を自動判定中…
                </span>
              ) : null}
              {session?.resource && phase !== "idle" && phase !== "saved" ? (
                <label className={styles.resourceSelectWrap}>
                  <select
                    aria-label="判定されたデータ種別（変更すると再解析）"
                    className={styles.resourceSelect}
                    value={session.resource}
                    disabled={!session.mediaId || saving}
                    onChange={(e) => {
                      if (isTableKey(e.target.value)) void handleOverrideResource(e.target.value);
                    }}
                  >
                    {TABLES.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.emoji} {t.label}
                        {t.key === session.resource ? (session.manualOverride ? "（手動変更）" : "（自動判定）") : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {session?.jobId ? <span className={styles.metaPill}>ジョブ #{session.jobId}</span> : null}
            </div>
            <Button variant="ghost" size="sm" iconOnly aria-label="閉じる" disabled={saving} onClick={handleClose}>
              <X size={18} />
            </Button>
          </div>

          {/* 本体 */}
          {phase === "idle" ? (
            <div className={styles.dropPane}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                hidden
                aria-label="読み取る素材ファイルを選択"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void startFile(f);
                  e.target.value = "";
                }}
              />
              <div
                className={styles.dropBox}
                data-over={dragOver}
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void startFile(f);
                }}
              >
                <div className={styles.dropIcon}>
                  <Film size={26} aria-hidden="true" />
                </div>
                <p className={styles.dropTitle}>動画・画像をドロップ、または選択</p>
                <p className={styles.dropDesc}>
                  防具・武器・モンスターなどの種別は事前に選ばなくて構いません。
                  <br />
                  アップロードと同時に AI が種別を自動判定して読み取りを開始します。
                </p>
                <Button variant="brand" size="sm" onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click(); }}>
                  ファイルを選ぶ
                </Button>
              </div>
            </div>
          ) : phase === "saved" && savedResult ? (
            <div className={styles.donePane}>
              <div className={styles.doneIcon}>
                <CheckCircle2 size={28} aria-hidden="true" />
              </div>
              <h3 className={styles.title}>
                {savedResult.mode === "approved"
                  ? `${savedResult.count} 件を本番データベースへ反映しました`
                  : `${savedResult.count} 件を承認待ちに保存しました`}
              </h3>
              <p className={styles.dropDesc}>
                {savedResult.mode === "approved"
                  ? "監査ログにも記録されました。一覧画面から最新のデータを確認できます。"
                  : "承認待ち画面から内容を確認して本番データベースへ反映できます。"}
              </p>
              <div className={styles.footerActions} style={{ marginLeft: 0 }}>
                {savedResult.mode === "staging" ? (
                  <Link href={`/staging?jobId=${savedResult.jobId}`} onClick={handleClose}>
                    承認待ちを確認する
                  </Link>
                ) : (
                  <Link href={`/data/${savedResult.resource}`} onClick={handleClose}>
                    {getTableDef(savedResult.resource)?.label}一覧を見る
                  </Link>
                )}
                <Button variant="secondary" size="sm" onClick={resetSession}>
                  もう 1 件読み取る
                </Button>
                <Button variant="brand" size="sm" onClick={handleClose}>
                  閉じる
                </Button>
              </div>
            </div>
          ) : session ? (
            <div className={styles.workspace}>
              <MediaScanPane
                key={session.previewUrl}
                phase={phase}
                file={session.file}
                previewUrl={session.previewUrl}
                event={event}
                mode={mode}
                markers={markers}
                hoveredIndex={hoveredIndex}
                detailIndex={detailIndex}
                cancelling={cancelling}
                onHoverIndex={setHoveredIndex}
                onSelectIndex={setDetailIndex}
                onCancel={() => void handleCancelExtraction()}
              />
              <CandidateCardList
                phase={phase}
                tableDef={tableDef}
                items={active}
                thumbs={thumbUrls}
                hoveredIndex={hoveredIndex}
                detailIndex={detailIndex}
                onHoverIndex={setHoveredIndex}
                onOpenDetail={setDetailIndex}
                onExclude={(idx) => {
                  setFill((s) => setCandidateExcluded(s, idx, true));
                  if (hoveredIndex === idx) setHoveredIndex(null);
                  if (detailIndex === idx) setDetailIndex(null);
                }}
              />
            </div>
          ) : null}

          {/* エラー・中止通知 */}
          {phase === "cancelled" ? (
            <div style={{ padding: "0 var(--space-5) var(--space-3)" }}>
              <Notice tone="warning" title="解析を中止しました">
                途中まで読み取った候補は破棄しました。別の素材を選ぶか、ヘッダーから種別を切り替えてやり直せます。
              </Notice>
            </div>
          ) : session?.error || jobFailed || saveError ? (
            <div style={{ padding: "0 var(--space-5) var(--space-3)" }}>
              <Notice tone="danger" title="処理に失敗しました">
                {saveError ?? session?.error ?? event?.failureReason ?? "読み取りに失敗しました"}
              </Notice>
            </div>
          ) : null}

          {/* フッター */}
          {phase !== "saved" ? (
            <div className={styles.footer}>
              <Button variant="secondary" disabled={saving} onClick={handleClose}>
                キャンセル
              </Button>
              {phase === "cancelled" ? (
                <div className={styles.footerActions}>
                  <Button variant="brand" onClick={resetSession}>
                    別の素材を選ぶ
                  </Button>
                </div>
              ) : phase !== "idle" ? (
                <div className={styles.footerActions}>
                  {jobDone && totalValidationErrors > 0 ? (
                    <span className={styles.footerStatus}>要入力の項目があるため、承認待ちに保存して確認してください</span>
                  ) : null}
                  {canApproveDirect ? (
                    <Button variant="secondary" disabled={saving} onClick={() => setConfirmApprove(true)}>
                      {active.length}件を承認して本番へ反映
                    </Button>
                  ) : null}
                  <Button variant="brand" disabled={!canSaveStaging} onClick={() => void handleSaveStaging()}>
                    {saving ? "保存中…" : `${active.length}件を承認待ちに保存`}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* 子モーダル「内容の確認」（解析中も割り込み編集可能） */}
      {detailEntry && tableDef && session ? (
        <CandidateDetailDialog
          key={detailEntry.index}
          tableDef={tableDef}
          candidate={detailEntry.candidate}
          position={detailPos}
          total={active.length}
          reading={reading}
          filename={session.file.name}
          thumbUrl={thumbs[detailEntry.index]?.thumbUrl ?? null}
          fullUrl={thumbs[detailEntry.index]?.fullUrl ?? null}
          onChange={(key, value) => setFill((s) => editField(s, detailEntry.index, key, value))}
          onExclude={() => {
            const nextList = active.filter((a) => a.index !== detailEntry.index);
            setFill((s) => setCandidateExcluded(s, detailEntry.index, true));
            if (nextList.length === 0) {
              setDetailIndex(null);
            } else {
              const next = nextList[Math.min(detailPos, nextList.length - 1)]!;
              setDetailIndex(next.index);
            }
          }}
          onPrev={() => {
            if (detailPos > 0) setDetailIndex(active[detailPos - 1]!.index);
          }}
          onNext={() => {
            if (detailPos < active.length - 1) setDetailIndex(active[detailPos + 1]!.index);
          }}
          onClose={() => setDetailIndex(null)}
        />
      ) : null}

      {/* 本番一括反映の確認ダイアログ（案 B：全件検証通過時のみ） */}
      <ConfirmDialog
        open={confirmApprove}
        onCancel={() => setConfirmApprove(false)}
        onConfirm={() => void handleApproveAll()}
        title="本番データベースへ反映しますか？"
        description={`${tableDef?.label ?? "対象"} の候補 ${active.length} 件を承認し、本番テーブルへ一括登録します。この操作は監査ログに記録されます。`}
        confirmLabel={`${active.length}件を反映する`}
        busy={saving}
      />
    </>
  );
}
