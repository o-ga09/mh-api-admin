import type { JobEvent, StagingItemDto } from "../api/schemas.ts";
import { normalizeBBox, type BBox } from "./bbox.ts";
import { payloadText, toText, validate } from "./form.ts";
import type { FieldDef, FieldValue, TableDef } from "./types.ts";

// 抽出中の候補（SSE の途中状態）を、登録フォームや読み取りモーダルへ反映するための状態と、その更新（純粋関数）。
// 画面は表示と入力の受け渡しだけにして、「どの欄を埋めるか」「手入力した欄を上書きしない」「除外・サマリー」はここで決める。

export interface FillCandidate {
  /** 欄の値（項目のキー → 入力欄の文字列） */
  values: Record<string, string>;
  /** 読み取り中に人が触った欄。以後は抽出の値で上書きしない */
  touched: Record<string, true>;
  /** 候補の出力が終わった */
  closed: boolean;
  /** 動画内の位置（秒）。出ていなければ null */
  sec: number | null;
  /** 対象パネルの正規化座標 [ymin, xmin, ymax, xmax]（0〜1000）。未取得なら null */
  bbox?: BBox | null;
  /** 完了後に対応づけるステージングの id（保存先）。完了前は null */
  stagingId: number | null;
  /** モーダル上で × により除外された候補（保存時に reject する） */
  excluded?: boolean;
}

export interface FillState {
  /** 取り込んだ最新の実行回数。増えたら再試行が始まったので、触っていない欄を空に戻す */
  attempt: number;
  candidates: FillCandidate[];
  /** 直近に値が入った欄（ハイライト用）。無ければ null */
  liveKey: string | null;
}

export const emptyFill = (): FillState => ({ attempt: 0, candidates: [], liveKey: null });

const blankCandidate = (): FillCandidate => ({ values: {}, touched: {}, closed: false, sec: null, bbox: null, stagingId: null, excluded: false });

/** 抽出の値を入力欄の文字列にする（オブジェクト・配列は欄に入らないので無視する） */
function textOf(v: unknown): string | null {
  if (v === null || v === undefined) return "";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return toText(v as FieldValue);
  return null;
}

/**
 * SSE のイベント（その時点の全状態）を状態へ畳み込む。
 * - 定義にない項目・触った欄は変えない
 * - 実行回数が増えていたら（再試行）、触っていない欄を空に戻してから反映する
 * - 候補の数は減らさない（途中で候補が消えたように見せない）
 */
export function foldEvent(state: FillState, ev: JobEvent, fields: readonly FieldDef[]): FillState {
  const known = new Set(fields.map((f) => f.key));
  const restarted = state.attempt > 0 && ev.attempts > state.attempt;
  const base = restarted ? state.candidates.map((c) => ({ ...c, values: Object.fromEntries(Object.entries(c.values).filter(([k]) => c.touched[k])), closed: false, sec: null })) : state.candidates;
  const next = base.map((c) => ({ ...c, values: { ...c.values } }));
  let liveKey = restarted ? null : state.liveKey;
  ev.candidates.forEach((src, i) => {
    const cur = (next[i] ??= blankCandidate());
    for (const [key, raw] of Object.entries(src.fields)) {
      if (!known.has(key) || cur.touched[key]) continue;
      const text = textOf(raw);
      if (text === null || cur.values[key] === text) continue;
      cur.values[key] = text;
      liveKey = key;
    }
    cur.closed = src.closed;
    cur.sec = src.sec ?? cur.sec;
    const box = normalizeBBox(src.bbox);
    if (box) cur.bbox = box;
  });
  if (ev.status === "extracted") {
    // 完了のイベントは候補の中身を持たない（登録した候補はステージングが正）。出ていた候補をすべて終えたことにする
    for (const c of next) c.closed = true;
    liveKey = null;
  }
  return { attempt: Math.max(state.attempt, ev.attempts), candidates: next, liveKey };
}

/** 人が欄を入力した。その欄は触ったものとして、以後は抽出の値で上書きしない */
export function editField(state: FillState, index: number, key: string, value: string): FillState {
  const candidates = [...state.candidates];
  while (candidates.length <= index) candidates.push(blankCandidate()); // 読み取りで候補が出る前に入力された場合
  const c = candidates[index]!;
  candidates[index] = { ...c, values: { ...c.values, [key]: value }, touched: { ...c.touched, [key]: true as const } };
  return { ...state, candidates, liveKey: state.liveKey === key ? null : state.liveKey };
}

/** 候補を除外／復元する（配列順は変えないので stagingId の対応がズレない） */
export function setCandidateExcluded(state: FillState, index: number, excluded: boolean): FillState {
  const cur = state.candidates[index];
  if (!cur || Boolean(cur.excluded) === excluded) return state;
  const candidates = [...state.candidates];
  candidates[index] = { ...cur, excluded };
  return { ...state, candidates };
}

/** 除外されていない候補の一覧（元の配列インデックス付き） */
export function activeCandidates(state: FillState): { candidate: FillCandidate; index: number }[] {
  const out: { candidate: FillCandidate; index: number }[] = [];
  state.candidates.forEach((candidate, index) => {
    if (!candidate.excluded) out.push({ candidate, index });
  });
  return out;
}

/** 完了後に、候補の並び順どおりにステージングの id を対応づける（ids は候補の順に並べたもの） */
export function bindStaging(state: FillState, ids: readonly number[]): FillState {
  const candidates = state.candidates.map((c, i) => ({ ...c, stagingId: ids[i] ?? c.stagingId }));
  return { ...state, candidates };
}

/**
 * 完了後にステージング行（id 昇順）を候補へ対応づける。
 * ポーリングフォールバック等で SSE の途中状態が届かなかった候補も、ステージングの payload から未編集の欄を補完する。
 */
export function bindStagingItems(state: FillState, items: readonly StagingItemDto[], fields: readonly FieldDef[]): FillState {
  const sorted = [...items].sort((a, b) => a.id - b.id);
  const count = Math.max(state.candidates.length, sorted.length);
  const candidates: FillCandidate[] = [];
  for (let i = 0; i < count; i++) {
    const cur = state.candidates[i] ?? blankCandidate();
    const st = sorted[i];
    if (!st) {
      candidates.push(cur);
      continue;
    }
    const values = { ...cur.values };
    for (const f of fields) {
      if (cur.touched[f.key]) continue;
      const raw = st.payload[f.key];
      if (raw !== undefined && raw !== null) values[f.key] = payloadText(raw);
    }
    candidates.push({ ...cur, values, closed: true, stagingId: st.id });
  }
  return { ...state, candidates };
}

export interface CandidateChip {
  key: string;
  label: string;
  value: string;
}

export interface CandidateSummary {
  title: string;
  chips: CandidateChip[];
  errorCount: number;
  edited: boolean;
}

/** 右ペインのコンパクトカード表示用に、TableDef から見出し・主要チップ・検証エラー件数を導く */
export function summarizeCandidate(candidate: FillCandidate, def: TableDef): CandidateSummary {
  const title = candidate.values[def.nameKey]?.trim() || (candidate.closed ? "（名称未取得）" : "読み取り中…");
  const chips: CandidateChip[] = [];
  for (const f of def.fields) {
    if (!f.list || f.key === def.nameKey || f.key === def.businessIdKey) continue;
    const v = candidate.values[f.key]?.trim();
    if (!v) continue;
    chips.push({ key: f.key, label: f.label, value: v });
    if (chips.length >= 6) break;
  }
  const errorCount = Object.keys(validate(def.fields, candidate.values)).length;
  return { title, chips, errorCount, edited: Object.keys(candidate.touched).length > 0 };
}

/** 読み取り位置の表示（"0:04.3"）。動画の長さがあれば " / 0:20.8" を添える */
export function formatTimecode(sec: number | null, duration?: number | null): string {
  const f = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
  const now = f(Math.max(0, sec ?? 0));
  return duration ? `${now} / ${f(duration)}` : now;
}

/** 精密タイムコード（"0:11.475"）。動画モーダルのライブ進捗表示用 */
export function formatPreciseTimecode(sec: number | null): string {
  const totalMs = Math.round(Math.max(0, sec ?? 0) * 1000);
  const m = Math.floor(totalMs / 60_000);
  const s = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${m}:${String(s).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

/** 短縮タイムスタンプ（"0:12"）。サムネイル下の位置表記用 */
export function formatShortTime(sec: number | null): string {
  const v = Math.max(0, sec ?? 0);
  return `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, "0")}`;
}
