import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { authHeaders, canonicalTarget, sign } from "./sign.ts";

type Vector = { name: string; timestamp: number; sub: string; email: string; method: string; target: string; canonicalTarget: string; signature: string };
const vectors = JSON.parse(readFileSync(new URL("../../testdata/auth-signature-vectors.json", import.meta.url), "utf8")) as { secret: string; cases: Vector[] };

// Go 側（internal/middleware/auth_test.go）も同じファイルを読む
for (const v of vectors.cases) {
  test(`vector: ${v.name}`, () => {
    assert.equal(canonicalTarget(v.target), v.canonicalTarget);
    assert.equal(sign(vectors.secret, v.timestamp, { sub: v.sub, email: v.email }, v.method, v.target), v.signature);
  });
}

test("authHeaders sets the four headers with a signature over the same inputs", () => {
  const now = new Date(1_800_000_000_500);
  const h = authHeaders(vectors.secret, { sub: "sub-1", email: "owner@example.com" }, "get", "/api/admin/audit?page=2", now);
  assert.equal(h["X-Admin-Sub"], "sub-1");
  assert.equal(h["X-Admin-Email"], "owner@example.com");
  assert.equal(h["X-Admin-Timestamp"], "1800000000");
  assert.equal(h["X-Admin-Signature"], sign(vectors.secret, 1_800_000_000, { sub: "sub-1", email: "owner@example.com" }, "GET", "/api/admin/audit?page=2"));
});

test("signature depends on method, target and operator", () => {
  const op = { sub: "s", email: "e@example.com" };
  const base = sign("k", 1, op, "GET", "/a?x=1");
  assert.notEqual(base, sign("k", 1, op, "POST", "/a?x=1"));
  assert.notEqual(base, sign("k", 1, op, "GET", "/a?x=2"));
  assert.notEqual(base, sign("k", 1, { ...op, sub: "t" }, "GET", "/a?x=1"));
  assert.notEqual(base, sign("k2", 1, op, "GET", "/a?x=1"));
});
