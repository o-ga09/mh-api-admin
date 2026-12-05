import assert from "node:assert/strict";
import { test } from "node:test";
import { jobToEvent, parseJobEvent } from "./job-events.ts";

test("parseJobEvent: reads a snapshot and normalizes missing nullables", () => {
  const ev = parseJobEvent(JSON.stringify({ status: "extracting", attempts: 1, progressSec: 2.5, candidates: [{ fields: { name: "a" }, closed: false, sec: null }], total: 0 }));
  assert.equal(ev?.progressSec, 2.5);
  assert.equal(ev?.failureReason, null);
  assert.deepEqual(ev?.candidates[0]?.fields, { name: "a" });
});

test("parseJobEvent: a broken or unexpected payload is dropped", () => {
  assert.equal(parseJobEvent("{"), null);
  assert.equal(parseJobEvent(JSON.stringify({ status: "weird", attempts: 1, candidates: [], total: 0 })), null);
});

test("jobToEvent: reviewed jobs count as extracted; no partial fields", () => {
  const ev = jobToEvent({ status: "registered", attempts: 2, candidates: 3, failureReason: null });
  assert.deepEqual(ev, { status: "extracted", attempts: 2, progressSec: null, candidates: [], total: 3, failureReason: null });
  assert.equal(jobToEvent({ status: "failed", attempts: 1, candidates: 0, failureReason: "x" }).failureReason, "x");
});
