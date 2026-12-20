import assert from "node:assert/strict";
import { test } from "node:test";
import type { JobEvent, StagingItemDto } from "../api/schemas.ts";
import { activeCandidates, bindStaging, bindStagingItems, editField, emptyFill, foldEvent, formatPreciseTimecode, formatShortTime, formatTimecode, setCandidateExcluded, summarizeCandidate } from "./extract-fill.ts";
import { getTableDef } from "./schema.ts";
import type { FieldDef } from "./types.ts";

const fields: FieldDef[] = [
  { key: "name", label: "名前", type: "text" },
  { key: "rare", label: "レア度", type: "number" },
];

const ev = (over: Partial<JobEvent> & Pick<JobEvent, "candidates">): JobEvent => ({ status: "extracting", attempts: 1, progressSec: null, total: 0, failureReason: null, ...over });
const cand = (f: Record<string, unknown>, closed = false, sec: number | null = null, bbox: [number, number, number, number] | null = null) => ({ fields: f, closed, sec, bbox });

test("foldEvent: fills closed fields in the order they arrive and marks the live one", () => {
  let s = foldEvent(emptyFill(), ev({ candidates: [cand({ name: "リオレウス" })] }), fields);
  assert.deepEqual(s.candidates[0]!.values, { name: "リオレウス" });
  assert.equal(s.liveKey, "name");
  s = foldEvent(s, ev({ candidates: [cand({ name: "リオレウス", rare: 8 }, true, 1.5)] }), fields);
  assert.deepEqual(s.candidates[0]!.values, { name: "リオレウス", rare: "8" });
  assert.equal(s.liveKey, "rare");
  assert.equal(s.candidates[0]!.closed, true);
  assert.equal(s.candidates[0]!.sec, 1.5);
});

test("foldEvent: a snapshot that changes nothing keeps liveKey, unknown fields and nested values are ignored", () => {
  const s0 = foldEvent(emptyFill(), ev({ candidates: [cand({ name: "a" })] }), fields);
  const s1 = foldEvent(s0, ev({ candidates: [cand({ name: "a", other: "x", rare: { a: 1 } })] }), fields);
  assert.deepEqual(s1.candidates[0]!.values, { name: "a" });
  assert.equal(s1.liveKey, "name");
});

test("foldEvent: never overwrites a field the user has touched", () => {
  let s = foldEvent(emptyFill(), ev({ candidates: [cand({ name: "a" })] }), fields);
  s = editField(s, 0, "name", "手入力");
  s = foldEvent(s, ev({ candidates: [cand({ name: "b", rare: 3 })] }), fields);
  assert.deepEqual(s.candidates[0]!.values, { name: "手入力", rare: "3" });
});

test("foldEvent: a new candidate adds a tab and candidates never shrink", () => {
  let s = foldEvent(emptyFill(), ev({ candidates: [cand({ name: "a" }, true), cand({ name: "b" })] }), fields);
  assert.equal(s.candidates.length, 2);
  s = foldEvent(s, ev({ candidates: [cand({ name: "a" }, true)] }), fields);
  assert.equal(s.candidates.length, 2);
});

test("foldEvent: a retry (attempts increased) clears untouched values but keeps touched ones", () => {
  let s = foldEvent(emptyFill(), ev({ candidates: [cand({ name: "a", rare: 1 })] }), fields);
  s = editField(s, 0, "rare", "9");
  s = foldEvent(s, ev({ attempts: 2, candidates: [] }), fields);
  assert.deepEqual(s.candidates[0]!.values, { rare: "9" });
  assert.equal(s.attempt, 2);
  assert.equal(s.liveKey, null);
});

test("foldEvent: done closes every candidate and clears the live marker", () => {
  let s = foldEvent(emptyFill(), ev({ candidates: [cand({ name: "a" })] }), fields);
  s = foldEvent(s, ev({ status: "extracted", total: 1, candidates: [] }), fields);
  assert.equal(s.candidates[0]!.closed, true);
  assert.equal(s.liveKey, null);
});

test("bindStaging: maps staging ids to candidates in order", () => {
  let s = foldEvent(emptyFill(), ev({ candidates: [cand({ name: "a" }), cand({ name: "b" })] }), fields);
  s = bindStaging(s, [10, 11]);
  assert.deepEqual(s.candidates.map((c) => c.stagingId), [10, 11]);
});

test("formatTimecode", () => {
  assert.equal(formatTimecode(null), "0:00.0");
  assert.equal(formatTimecode(4.335), "0:04.3");
  assert.equal(formatTimecode(65.25, 125.5), "1:05.3 / 2:05.5");
  assert.equal(formatPreciseTimecode(11.475), "0:11.475");
  assert.equal(formatShortTime(72.9), "1:12");
});

test("setCandidateExcluded and activeCandidates preserve original indices", () => {
  let s = foldEvent(emptyFill(), ev({ candidates: [cand({ name: "a" }, true), cand({ name: "b" }, true), cand({ name: "c" }, true)] }), fields);
  s = setCandidateExcluded(s, 1, true);
  assert.deepEqual(
    activeCandidates(s).map((x) => [x.index, x.candidate.values.name]),
    [
      [0, "a"],
      [2, "c"],
    ],
  );
  // 除外しても配列長が変わらないため bindStaging の位置がずれない
  s = bindStaging(s, [101, 102, 103]);
  assert.deepEqual(
    s.candidates.map((c) => [c.stagingId, Boolean(c.excluded)]),
    [
      [101, false],
      [102, true],
      [103, false],
    ],
  );
});

test("bindStagingItems fills missing candidates from staging payload while preserving touched fields", () => {
  let s = editField(emptyFill(), 0, "name", "手修正");
  const item = (id: number, payload: Record<string, unknown>): StagingItemDto => ({
    id,
    jobId: "1",
    mediaId: 1,
    resource: "armor",
    operation: "create",
    targetId: null,
    extracted: payload,
    corrected: null,
    payload,
    validationErrors: [],
    status: "pending",
    rejectReason: null,
    reviewedBy: null,
    reviewedAt: null,
    appliedId: null,
    createdAt: "2026-12-20T00:00:00Z",
  });
  s = bindStagingItems(s, [item(20, { name: "候補2", rare: 7 }), item(10, { name: "候補1", rare: 8 })], fields);
  assert.equal(s.candidates.length, 2);
  assert.equal(s.candidates[0]!.stagingId, 10);
  assert.equal(s.candidates[0]!.values.name, "手修正");
  assert.equal(s.candidates[0]!.values.rare, "8");
  assert.equal(s.candidates[1]!.stagingId, 20);
  assert.equal(s.candidates[1]!.values.name, "候補2");
});

test("summarizeCandidate extracts title, chips, and validation error count from TableDef", () => {
  const armor = getTableDef("armor")!;
  const summary = summarizeCandidate({ values: { name: "レウスヘルムα", slot: "頭", defense: "62" }, touched: { name: true }, closed: true, sec: 4.2, stagingId: 1 }, armor);
  assert.equal(summary.title, "レウスヘルムα");
  assert.deepEqual(
    summary.chips.map((c) => `${c.label}:${c.value}`),
    ["スロット:頭", "防御力:62"],
  );
  assert.equal(summary.errorCount, 1); // armor_id が必須だが空
  assert.equal(summary.edited, true);
});
