import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowed, loadAllowlist } from "./allowlist.ts";

const list = loadAllowlist({ ALLOWED_EMAILS: " Owner@Example.com , second@example.com,,", ALLOWED_SUBS: "sub-owner" });

test("loadAllowlist trims, drops blanks, lowercases emails only", () => {
  assert.deepEqual(list, { emails: ["owner@example.com", "second@example.com"], subs: ["sub-owner"] });
});

test("allowed by sub even when the email changed", () => {
  assert.equal(isAllowed({ sub: "sub-owner", email: "new@example.com", emailVerified: false }, list), true);
});

test("allowed by verified email (case-insensitive)", () => {
  assert.equal(isAllowed({ sub: "x", email: "OWNER@example.com", emailVerified: true }, list), true);
});

test("unverified email is rejected", () => {
  assert.equal(isAllowed({ sub: "x", email: "owner@example.com", emailVerified: false }, list), false);
  assert.equal(isAllowed({ sub: "x", email: "owner@example.com" }, list), false);
});

test("accounts outside the list are rejected", () => {
  assert.equal(isAllowed({ sub: "x", email: "other@example.com", emailVerified: true }, list), false);
  assert.equal(isAllowed({}, list), false);
});

test("an empty allowlist admits nobody", () => {
  const empty = loadAllowlist({});
  assert.equal(isAllowed({ sub: "", email: "", emailVerified: true }, empty), false);
  assert.equal(isAllowed({ sub: "x", email: "owner@example.com", emailVerified: true }, empty), false);
});
