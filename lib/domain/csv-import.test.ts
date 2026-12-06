import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { approveAll, csvTooLarge, importSummary, MAX_BODY_BYTES, type BatchResult } from "./csv-import.ts";

const batch = (over: Partial<BatchResult>): BatchResult => ({ approved: 0, failed: [], failedCount: 0, lastId: 0, hasMore: false, ...over });

describe("csvTooLarge", () => {
  test("本文（JSON）が上限に収まるか", () => {
    assert.equal(csvTooLarge("skill", "a,b\n1,2\n"), false);
    assert.equal(csvTooLarge("skill", "x".repeat(MAX_BODY_BYTES)), true);
  });
  test("日本語は UTF-8 のバイト数で数える", () => {
    // 「あ」は 3 バイト。文字数では収まっても、バイト数で超える
    assert.equal(csvTooLarge("skill", "あ".repeat(Math.ceil(MAX_BODY_BYTES / 3))), true);
  });
  test("改行や引用符は JSON でエスケープされる分も数える", () => {
    assert.equal(csvTooLarge("skill", "\n".repeat(MAX_BODY_BYTES / 2 + 1)), true);
  });
});

describe("importSummary", () => {
  test("登録と既存スキップの件数を文にする", () => {
    assert.equal(importSummary({ jobId: "j", resource: "skill", total: 7, submitted: 5, skipped: 2 }), "7 行のうち 5 件を承認待ちに登録しました（2 件は本番に既に同じ内容があるため登録しませんでした）。");
  });
  test("スキップがなければ省く", () => {
    assert.equal(importSummary({ jobId: "j", resource: "skill", total: 3, submitted: 3, skipped: 0 }), "3 行のうち 3 件を承認待ちに登録しました。");
  });
  test("すべて既存なら登録なしと伝える", () => {
    assert.equal(importSummary({ jobId: "j", resource: "skill", total: 2, submitted: 0, skipped: 2 }), "2 行はすべて本番に既に同じ内容があるため、登録しませんでした。");
  });
});

describe("approveAll", () => {
  test("hasMore の間、lastId を afterId に渡して繰り返し、結果を合算する", async () => {
    const calls: number[] = [];
    const pages = [batch({ approved: 2, lastId: 12, hasMore: true }), batch({ approved: 1, failed: [{ id: 14, message: "x" }], failedCount: 1, lastId: 14, hasMore: false })];
    const progress: number[] = [];
    const out = await approveAll(async (afterId) => {
      calls.push(afterId);
      return pages[calls.length - 1]!;
    }, (p) => progress.push(p.approved));
    assert.deepEqual(calls, [0, 12]);
    assert.deepEqual(progress, [2, 3]);
    assert.equal(out.approved, 3);
    assert.equal(out.failedCount, 1);
    assert.deepEqual(out.failures, [{ id: 14, message: "x" }]);
    assert.equal(out.done, true);
  });
  test("失敗の総数は件数を合算し、一覧は上限までに絞る", async () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, message: "m" }));
    const pages = [batch({ failed: many, failedCount: 50, lastId: 50, hasMore: true }), batch({ failed: many.map((f) => ({ ...f, id: f.id + 100 })), failedCount: 50, lastId: 150, hasMore: false })];
    let n = 0;
    const out = await approveAll(async () => pages[n++]!);
    assert.equal(out.failedCount, 100);
    assert.equal(out.failures.length, 50);
  });
  test("lastId が進まないのに hasMore なら、無限に繰り返さず止める", async () => {
    let n = 0;
    await assert.rejects(approveAll(async () => { n++; return batch({ lastId: 0, hasMore: true }); }), /進みません/);
    assert.equal(n, 1);
  });
  test("途中で失敗したら、そこまでの結果を持った例外にする", async () => {
    let n = 0;
    await assert.rejects(
      approveAll(async () => {
        if (++n === 2) throw new Error("boom");
        return batch({ approved: 2, lastId: 5, hasMore: true });
      }),
      (e: unknown) => e instanceof Error && e.message === "boom" && (e as Error & { partial?: { approved: number } }).partial?.approved === 2,
    );
  });
});
