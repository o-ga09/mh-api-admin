import assert from "node:assert/strict";
import { test } from "node:test";
import { canRetry, isActiveJob, jobCandidatesText, jobRefetchInterval, JOB_POLL_MS, jobSourceName, jobTableLabel, parseJobId } from "./job-view.ts";

test("isActiveJob: waiting and extracting jobs are in progress; everything else is settled", () => {
  assert.deepEqual((["uploaded", "extracting"] as const).map(isActiveJob), [true, true]);
  assert.deepEqual((["extracted", "failed", "registered", "rejected"] as const).map(isActiveJob), [false, false, false, false]);
});

test("jobRefetchInterval: poll only while some job is in progress", () => {
  assert.equal(jobRefetchInterval([]), false);
  assert.equal(jobRefetchInterval(["extracted", "failed"]), false);
  assert.equal(jobRefetchInterval(["extracted", "extracting"]), JOB_POLL_MS);
});

test("parseJobId: only positive integers are job ids (manual candidates have no job)", () => {
  assert.equal(parseJobId("12"), 12);
  for (const raw of ["manual-20261205-ab12", "0", "-1", "1.5", "01", "", "99999999999999999999"]) assert.equal(parseJobId(raw), null, raw);
});

test("jobSourceName / jobTableLabel fall back when the media row or the table is unknown", () => {
  const media = { id: 3, kind: "image" as const, key: "k", filename: "boss.png", contentType: "image/png", size: 1, createdAt: "" };
  assert.equal(jobSourceName({ media, mediaId: 3 }), "boss.png");
  assert.equal(jobSourceName({ media: null, mediaId: 3 }), "素材 #3");
  assert.equal(jobTableLabel({ resource: "monster" }), "モンスター");
  assert.equal(jobTableLabel({ resource: "future_table" }), "future_table");
});

test("jobCandidatesText: no candidates yet for waiting, running and failed jobs", () => {
  const review = { pending: 1, registered: 1, rejected: 0 };
  assert.equal(jobCandidatesText({ status: "extracting", candidates: 0, review: { pending: 0, registered: 0, rejected: 0 } }), "—");
  assert.equal(jobCandidatesText({ status: "failed", candidates: 0, review: { pending: 0, registered: 0, rejected: 0 } }), "—");
  assert.equal(jobCandidatesText({ status: "extracted", candidates: 2, review }), "2 件（承認待ち 1）");
  assert.equal(jobCandidatesText({ status: "registered", candidates: 2, review: { pending: 0, registered: 2, rejected: 0 } }), "2 件");
});

test("canRetry: only failed jobs", () => {
  assert.deepEqual((["uploaded", "extracting", "extracted", "failed", "registered", "rejected"] as const).map((status) => canRetry({ status })), [false, false, false, true, false, false]);
});
