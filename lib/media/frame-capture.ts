import type { ClassifyFrameInput } from "../api/client.ts";
import { cropRect, type BBox } from "../domain/bbox.ts";

// ブラウザのオフスクリーン <video> / <img> + <canvas> を使って、
// 1) 種別自動判定用の軽量代表フレーム（最大 3 枚・縮小 JPEG・base64）
// 2) 動画候補ごとの全体フレームサムネイル（Blob URL）
// をサーバー（ffmpeg）なしで生成する。jsdom 等の Canvas 未実装環境でもハング・クラッシュせずフォールバックする。

const CLASSIFY_MAX_WIDTH = 480;
const CLASSIFY_QUALITY = 0.65;
const THUMB_MAX_WIDTH = 400;
const THUMB_QUALITY = 0.8;
const SEEK_TIMEOUT_MS = 3_000;
const SUPPORTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function stripDataUrlPrefix(dataUrl: string): string | null {
  const comma = dataUrl.indexOf(",");
  return comma >= 0 ? dataUrl.slice(comma + 1) : null;
}

function fitSize(srcW: number, srcH: number, maxW: number): { width: number; height: number } {
  if (srcW <= 0 || srcH <= 0) return { width: maxW, height: Math.round((maxW * 9) / 16) };
  if (srcW <= maxW) return { width: srcW, height: srcH };
  return { width: maxW, height: Math.max(1, Math.round((srcH * maxW) / srcW)) };
}

function drawToJpegBase64(source: CanvasImageSource, srcW: number, srcH: number, maxW: number, quality: number): ClassifyFrameInput | null {
  if (typeof document === "undefined") return null;
  try {
    const { width, height } = fitSize(srcW, srcH, maxW);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", quality);
    const data = stripDataUrlPrefix(dataUrl);
    if (!data) return null;
    return { contentType: "image/jpeg", data };
  } catch {
    return null;
  }
}

function drawToThumbUrl(source: CanvasImageSource, srcW: number, srcH: number, bbox?: BBox | null): Promise<string | null> {
  if (typeof document === "undefined") return Promise.resolve(null);
  try {
    const rect = bbox ? cropRect(bbox, srcW, srcH) : { sx: 0, sy: 0, sw: srcW, sh: srcH };
    const { width, height } = fitSize(rect.sw, rect.sh, THUMB_MAX_WIDTH);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return Promise.resolve(null);
    ctx.drawImage(source, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, width, height);
    if (typeof canvas.toBlob === "function") {
      return new Promise((resolve) => {
        canvas.toBlob(
          (blob) => {
            if (!blob) return resolve(null);
            resolve(URL.createObjectURL(blob));
          },
          "image/jpeg",
          THUMB_QUALITY,
        );
      });
    }
    const dataUrl = canvas.toDataURL("image/jpeg", THUMB_QUALITY);
    return Promise.resolve(dataUrl.startsWith("data:") ? dataUrl : null);
  } catch {
    return Promise.resolve(null);
  }
}

function fileToBase64(file: File): Promise<string | null> {
  if (typeof FileReader === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return resolve(null);
      resolve(stripDataUrlPrefix(reader.result));
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

function waitEvent(target: EventTarget, okEvent: string, timeoutMs = SEEK_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      target.removeEventListener(okEvent, onOk);
      target.removeEventListener("error", onErr);
      resolve(ok);
    };
    const onOk = () => finish(true);
    const onErr = () => finish(false);
    const timer = setTimeout(() => finish(false), timeoutMs);
    target.addEventListener(okEvent, onOk, { once: true });
    target.addEventListener("error", onErr, { once: true });
  });
}

async function seekVideo(video: HTMLVideoElement, sec: number): Promise<boolean> {
  const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  const clamped = dur > 0 ? Math.min(Math.max(0, sec), Math.max(0, dur - 0.05)) : 0;
  if (Math.abs(video.currentTime - clamped) < 0.02 && video.readyState >= 2) return true;
  const waited = waitEvent(video, "seeked");
  try {
    video.currentTime = clamped;
  } catch {
    return false;
  }
  return waited;
}

/**
 * 種別自動判定 API（POST /extraction/classify）へ送る軽量代表フレーム（最大 3 枚・縮小 JPEG）を抽出する。
 * Canvas が使えないテスト環境などでは、画像なら元ファイル（300KB 以下）の base64 にフォールバックし、動画は空配列を返す。
 */
export async function extractClassifyFrames(file: File): Promise<ClassifyFrameInput[]> {
  if (file.type.startsWith("image/")) {
    // 十分小さい対応画像は再エンコードせずそのまま送る（高速・無劣化）
    if (SUPPORTED_IMAGE_TYPES.has(file.type) && file.size > 0 && file.size <= 280 * 1024) {
      const data = await fileToBase64(file);
      if (data) return [{ contentType: file.type, data }];
    }
    if (typeof document !== "undefined" && typeof URL.createObjectURL === "function") {
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        img.src = url;
        const loaded = await waitEvent(img, "load");
        if (loaded && img.naturalWidth > 0) {
          const frame = drawToJpegBase64(img, img.naturalWidth, img.naturalHeight, CLASSIFY_MAX_WIDTH, CLASSIFY_QUALITY);
          if (frame) return [frame];
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    return [];
  }

  if (!file.type.startsWith("video/") || typeof document === "undefined" || typeof URL.createObjectURL !== "function") {
    return [];
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;
  try {
    const loaded = await waitEvent(video, "loadeddata");
    if (!loaded || video.videoWidth <= 0) return [];
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const points = dur >= 3 ? [dur * 0.2, dur * 0.5, dur * 0.8] : dur > 0 ? [dur * 0.25, dur * 0.7] : [0];
    const frames: ClassifyFrameInput[] = [];
    for (const sec of points) {
      const ok = await seekVideo(video, sec);
      if (!ok) continue;
      const frame = drawToJpegBase64(video, video.videoWidth, video.videoHeight, CLASSIFY_MAX_WIDTH, CLASSIFY_QUALITY);
      if (frame) frames.push(frame);
      if (frames.length >= 3) break;
    }
    return frames;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export interface CapturedFrame {
  /** bbox 指定時は切り出しサムネイル、未指定時は全体フレーム */
  thumbUrl: string;
  /** 全体フレーム画像（「全体を見る」トグル用） */
  fullUrl: string;
}

export interface FrameCapturer {
  /** 指定秒数・bbox の切り出しサムネイルと全体フレーム URL を返す。取得できなければ null */
  captureAt(sec: number | null, bbox?: BBox | null): Promise<CapturedFrame | null>;
  /** 生成した Blob URL とオフスクリーン video を解放する */
  dispose(): void;
}

/**
 * 候補ごとのサムネイル切り出しキュー。表示用 <video> とは別のオフスクリーン <video> で直列シークするため、
 * プレビューのシーク・再生と干渉しない。bbox がある場合は自動クロップ版と全体フレーム版の両方を返す。
 */
export function createFrameCapturer(file: File, previewUrl: string): FrameCapturer {
  const createdUrls: string[] = [];
  const track = (url: string | null) => {
    if (url?.startsWith("blob:") && url !== previewUrl) createdUrls.push(url);
    return url;
  };

  if (file.type.startsWith("image/")) {
    let disposed = false;
    let imgPromise: Promise<HTMLImageElement | null> | null = null;
    const loadImg = () => {
      if (!imgPromise) {
        imgPromise = new Promise((resolve) => {
          if (typeof document === "undefined" || typeof Image === "undefined") return resolve(null);
          const img = new Image();
          img.src = previewUrl;
          void waitEvent(img, "load").then((ok) => resolve(ok && img.naturalWidth > 0 ? img : null));
        });
      }
      return imgPromise;
    };
    const cache = new Map<string, CapturedFrame>();

    return {
      async captureAt(_sec: number | null, bbox?: BBox | null): Promise<CapturedFrame | null> {
        if (disposed) return null;
        if (!bbox) return { thumbUrl: previewUrl, fullUrl: previewUrl };
        const key = bbox.join(",");
        const cached = cache.get(key);
        if (cached) return cached;
        const img = await loadImg();
        if (!img || disposed) return { thumbUrl: previewUrl, fullUrl: previewUrl };
        const cropped = track(await drawToThumbUrl(img, img.naturalWidth, img.naturalHeight, bbox));
        const res: CapturedFrame = { thumbUrl: cropped ?? previewUrl, fullUrl: previewUrl };
        cache.set(key, res);
        return res;
      },
      dispose() {
        disposed = true;
        for (const u of createdUrls) URL.revokeObjectURL(u);
        createdUrls.length = 0;
        cache.clear();
      },
    };
  }

  if (!file.type.startsWith("video/") || typeof document === "undefined") {
    return {
      captureAt: () => Promise.resolve(null),
      dispose: () => {},
    };
  }

  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = previewUrl;

  let disposed = false;
  let readyPromise: Promise<boolean> | null = null;
  let queue: Promise<void> = Promise.resolve();
  const fullCache = new Map<number, string>();
  const cropCache = new Map<string, CapturedFrame>();

  const ensureReady = () => {
    if (!readyPromise) {
      readyPromise = video.readyState >= 2 ? Promise.resolve(true) : waitEvent(video, "loadeddata");
    }
    return readyPromise;
  };

  return {
    captureAt(sec: number | null, bbox?: BBox | null): Promise<CapturedFrame | null> {
      if (disposed) return Promise.resolve(null);
      const bucket = Math.round(Math.max(0, sec ?? 0) * 5); // 0.2 秒単位でキャッシュ
      const key = `${bucket}|${bbox ? bbox.join(",") : "full"}`;
      const cached = cropCache.get(key);
      if (cached) return Promise.resolve(cached);

      return new Promise((resolve) => {
        queue = queue.then(async () => {
          if (disposed) return resolve(null);
          const again = cropCache.get(key);
          if (again) return resolve(again);
          const ready = await ensureReady();
          if (!ready || disposed || video.videoWidth <= 0) return resolve(null);
          const ok = await seekVideo(video, sec ?? 0);
          if (!ok || disposed) return resolve(null);

          let fullUrl = fullCache.get(bucket) ?? null;
          if (!fullUrl) {
            fullUrl = track(await drawToThumbUrl(video, video.videoWidth, video.videoHeight, null));
            if (fullUrl) fullCache.set(bucket, fullUrl);
          }
          if (!fullUrl || disposed) return resolve(null);

          const thumbUrl = bbox ? track(await drawToThumbUrl(video, video.videoWidth, video.videoHeight, bbox)) ?? fullUrl : fullUrl;
          const res: CapturedFrame = { thumbUrl, fullUrl };
          cropCache.set(key, res);
          resolve(res);
        });
      });
    },
    dispose() {
      disposed = true;
      for (const u of createdUrls) URL.revokeObjectURL(u);
      createdUrls.length = 0;
      fullCache.clear();
      cropCache.clear();
      video.removeAttribute("src");
      video.load();
    },
  };
}
