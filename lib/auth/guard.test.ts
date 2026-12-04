import assert from "node:assert/strict";
import { test } from "node:test";
import { guard } from "./guard.ts";
import { operatorFromSession } from "./operator.ts";
import { loadAllowlist } from "./allowlist.ts";

const list = loadAllowlist({ ALLOWED_EMAILS: "owner@example.com", ALLOWED_SUBS: "sub-owner" });
const owner = { sub: "sub-owner", email: "owner@example.com" };

test("unauthenticated requests to any screen go to the login page", () => {
  for (const p of ["/", "/data", "/data/monster", "/staging", "/audit", "/health", "/extract/upload", "/anything-else"]) {
    const r = guard(p, "", null);
    assert.equal(r.action, "redirect", p);
    assert.ok(r.action === "redirect" && r.to.startsWith("/login"), p);
  }
});

test("the original location is kept as callbackUrl", () => {
  assert.deepEqual(guard("/data/monster", "?page=2", null), { action: "redirect", to: "/login?callbackUrl=%2Fdata%2Fmonster%3Fpage%3D2" });
  assert.deepEqual(guard("/", "", null), { action: "redirect", to: "/login" });
});

test("the login page is open to visitors, and bounces signed-in operators", () => {
  assert.deepEqual(guard("/login", "?error=AccessDenied", null), { action: "allow" });
  assert.deepEqual(guard("/login", "", owner), { action: "redirect", to: "/" });
});

test("signed-in operators pass", () => {
  assert.deepEqual(guard("/data", "", owner), { action: "allow" });
});

test("operatorFromSession: no session, no id, or removed from the allowlist is rejected", () => {
  assert.equal(operatorFromSession(null, list), null);
  assert.equal(operatorFromSession({ user: { email: "owner@example.com" } }, list), null);
  assert.equal(operatorFromSession({ user: { id: "sub-x", email: "x@example.com", googleEmailVerified: true } }, list), null);
  assert.equal(operatorFromSession({ user: { id: "sub-owner", email: "owner@example.com" } }, loadAllowlist({ ALLOWED_SUBS: "someone-else" })), null);
});

test("operatorFromSession: allowed session yields sub and email", () => {
  assert.deepEqual(operatorFromSession({ user: { id: "sub-owner", email: "owner@example.com" } }, list), owner);
  assert.deepEqual(operatorFromSession({ user: { id: "s2", email: "Owner@Example.com", googleEmailVerified: true } }, list), { sub: "s2", email: "Owner@Example.com" });
});
