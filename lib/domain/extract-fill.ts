import type { JobEvent } from "../api/schemas.ts";
import { toText } from "./form.ts";
import type { FieldDef, FieldValue } from "./types.ts";

// 抽出中の候補（SSE の途中状態）を、登録フォームの欄へ反映するための状態と、その更新（純粋関数）。
// 画面は表示と入力の受け渡しだけにして、「どの欄を埋めるか」「手入力した欄を上書きしない」はここで決める（docs/05-extract-streaming-form.md）。

export interface FillCandidate {
  /** 欄の値（項目のキー → 入力欄の文字列） */
  values: Record<string, string>;
  /** 読み取り中に人が触った欄。以後は抽出の値で上書きしない */
  touched: Record<string, true>;
  /** 候補の出力が終わった */
  closed: boolean;
  /** 動画内の位置（秒）。出ていなければ null */
  sec: number | null;
  /** 完了後に対応づけるステージングの id（保存先）。完了前は null */
  stagingId: number | null;
}

export interface FillState {
  /** 取り込んだ最新の実行回数。増えたら再試行が始まったので、触っていない欄を空に戻す */
  attempt: number;
  candidates: FillCandidate[];
  /** 直近に値が入った欄（ハイライト用）。無ければ null */
  liveKey: string | null;
}

export const emptyFill = (): FillState => ({ attempt: 0, candidates: [], liveKey: null });

const blankCandidate = (): FillCandidate => ({ values: {}, touched: {}, closed: false, sec: null, stagingId: null });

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

/** 完了後に、候補の並び順どおりにステージングの id を対応づける（ids は候補の順に並べたもの） */
export function bindStaging(state: FillState, ids: readonly number[]): FillState {
  const candidates = state.candidates.map((c, i) => ({ ...c, stagingId: ids[i] ?? c.stagingId }));
  return { ...state, candidates };
}

/** 読み取り位置の表示（"0:04.3"）。動画の長さがあれば " / 0:20.8" を添える */
export function formatTimecode(sec: number | null, duration?: number | null): string {
  const f = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
  const now = f(Math.max(0, sec ?? 0));
  return duration ? `${now} / ${f(duration)}` : now;
}
