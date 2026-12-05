import assert from "node:assert/strict";
import { test } from "node:test";
import type { JobEvent } from "../api/schemas.ts";
import { bindStaging, editField, emptyFill, foldEvent, formatTimecode } from "./extract-fill.ts";
import type { FieldDef } from "./types.ts";

const fields: FieldDef[] = [
  { key: "name", label: "名前", type: "text" },
  { key: "rare", label: "レア度", type: "number" },
];

const ev = (over: Partial<JobEvent> & Pick<JobEvent, "candidates">): JobEvent => ({ status: "extracting", attempts: 1, progressSec: null, total: 0, failureReason: null, ...over });
const cand = (f: Record<string, unknown>, closed = false, sec: number | null = null) => ({ fields: f, closed, sec });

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
});
