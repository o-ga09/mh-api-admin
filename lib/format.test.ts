import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDateTime, formatFullDateTime } from "./format.ts";

test("dates are shown in Japan time; a missing or invalid value is a dash", () => {
  assert.match(formatFullDateTime("2026-12-04T03:00:00Z"), /2026\/12\/4 12:00/);
  assert.equal(formatDateTime(null), "—");
  assert.equal(formatFullDateTime(undefined), "—");
  assert.equal(formatDateTime("not a date"), "—");
});
