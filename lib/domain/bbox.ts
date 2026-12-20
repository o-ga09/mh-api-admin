// 正規化バウンディングボックス [ymin, xmin, ymax, xmax]（0〜1000、Gemini の標準座標系）の純粋な計算。

export type BBox = readonly [number, number, number, number];

export interface PixelRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface OverlayPercent {
  top: string;
  left: string;
  width: string;
  height: string;
}

/** 妥当な 0〜1000 の正規化座標 [ymin, xmin, ymax, xmax] であれば返す。不正なら null */
export function normalizeBBox(raw: unknown): BBox | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const [ymin, xmin, ymax, xmax] = raw;
  if (typeof ymin !== "number" || typeof xmin !== "number" || typeof ymax !== "number" || typeof xmax !== "number") return null;
  if (![ymin, xmin, ymax, xmax].every(Number.isFinite)) return null;
  if (ymin < 0 || xmin < 0 || ymax > 1000 || xmax > 1000 || ymin >= ymax || xmin >= xmax) return null;
  return [ymin, xmin, ymax, xmax];
}

/**
 * 元映像サイズ（srcW x srcH）から、bbox 領域を少しの余白（padRatio）つきで切り出すピクセル矩形を求める。
 */
export function cropRect(bbox: BBox, srcW: number, srcH: number, padRatio = 0.03): PixelRect {
  const [ymin, xmin, ymax, xmax] = bbox;
  const rawX = (xmin / 1000) * srcW;
  const rawY = (ymin / 1000) * srcH;
  const rawW = ((xmax - xmin) / 1000) * srcW;
  const rawH = ((ymax - ymin) / 1000) * srcH;
  const padX = rawW * padRatio;
  const padY = rawH * padRatio;

  const sx = Math.max(0, Math.floor(rawX - padX));
  const sy = Math.max(0, Math.floor(rawY - padY));
  const ex = Math.min(srcW, Math.ceil(rawX + rawW + padX));
  const ey = Math.min(srcH, Math.ceil(rawY + rawH + padY));
  return { sx, sy, sw: Math.max(1, ex - sx), sh: Math.max(1, ey - sy) };
}

/**
 * object-fit: contain で描画されるコンテナ（boxW x boxH）と元メディア（mediaW x mediaH）から、
 * 黒帯（レターボックス／ピラーボックス）を考慮したオーバーレイ枠の % 位置を計算する。
 */
export function overlayStyle(bbox: BBox, boxW: number, boxH: number, mediaW: number, mediaH: number): OverlayPercent {
  const [ymin, xmin, ymax, xmax] = bbox;
  if (boxW <= 0 || boxH <= 0 || mediaW <= 0 || mediaH <= 0) {
    return {
      top: `${(ymin / 10).toFixed(2)}%`,
      left: `${(xmin / 10).toFixed(2)}%`,
      width: `${((xmax - xmin) / 10).toFixed(2)}%`,
      height: `${((ymax - ymin) / 10).toFixed(2)}%`,
    };
  }
  const scale = Math.min(boxW / mediaW, boxH / mediaH);
  const drawW = mediaW * scale;
  const drawH = mediaH * scale;
  const offsetX = (boxW - drawW) / 2;
  const offsetY = (boxH - drawH) / 2;

  const left = ((offsetX + (xmin / 1000) * drawW) / boxW) * 100;
  const top = ((offsetY + (ymin / 1000) * drawH) / boxH) * 100;
  const width = (((xmax - xmin) / 1000) * drawW / boxW) * 100;
  const height = (((ymax - ymin) / 1000) * drawH / boxH) * 100;

  return {
    top: `${top.toFixed(2)}%`,
    left: `${left.toFixed(2)}%`,
    width: `${width.toFixed(2)}%`,
    height: `${height.toFixed(2)}%`,
  };
}
