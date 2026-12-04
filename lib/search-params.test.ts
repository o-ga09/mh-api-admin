import assert from "node:assert/strict";
import { test } from "node:test";
import { first, pageParam } from "./search-params.ts";

test("first takes the first of repeated parameters", () => {
  assert.equal(first(["a", "b"]), "a");
  assert.equal(first("a"), "a");
  assert.equal(first(undefined), undefined);
});

test("pageParam never produces a value the API would reject", () => {
  for (const [input, want] of [[undefined, 1], ["abc", 1], ["0", 1], ["-2", 1], ["2.7", 2], ["3", 3], [["4", "5"], 4], ["1e9", 1_000_000]] as const) {
    assert.equal(pageParam(input as string), want, String(input));
  }
});
