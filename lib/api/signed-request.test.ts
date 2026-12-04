import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiConfigError, ApiNetworkError } from "./errors.ts";
import { sign } from "./sign.ts";
import { signedRequest } from "./signed-request.ts";
import { ENV, NOW, OPERATOR, json, mockFetch } from "./test-helpers.ts";

const ts = Math.floor(NOW.getTime() / 1000);

test("signs the request with the operator, method and canonical target, and sends it to the base URL", async () => {
  const m = mockFetch(() => json({ ok: true }));
  try {
    const path = "/api/admin/data/monster?q=a b&page=2&filter.element=火";
    await signedRequest(OPERATOR, path, { method: "get" }, ENV, NOW);
    const [c] = m.calls;
    assert.equal(c.url, "http://api.test" + path);
    assert.equal(c.method, "GET");
    assert.equal(c.headers.get("X-Admin-Sub"), OPERATOR.sub);
    assert.equal(c.headers.get("X-Admin-Email"), OPERATOR.email);
    assert.equal(c.headers.get("X-Admin-Timestamp"), String(ts));
    assert.equal(c.headers.get("X-Admin-Signature"), sign(ENV.AUTH_SHARED_SECRET, ts, OPERATOR, "GET", path));
  } finally {
    m.restore();
  }
});

test("the signature does not depend on query order or encoding (canonical form)", async () => {
  const m = mockFetch(() => json({}));
  try {
    await signedRequest(OPERATOR, "/api/admin/audit?to=2&from=1", {}, ENV, NOW);
    await signedRequest(OPERATOR, "/api/admin/audit?from=1&to=2", {}, ENV, NOW);
    assert.equal(m.calls[0].headers.get("X-Admin-Signature"), m.calls[1].headers.get("X-Admin-Signature"));
  } finally {
    m.restore();
  }
});

test("the shared secret never appears in the request", async () => {
  const m = mockFetch(() => json({}));
  try {
    await signedRequest(OPERATOR, "/api/admin/health", { method: "POST", body: "{}" }, ENV, NOW);
    const c = m.calls[0];
    assert.ok(![...c.headers.values(), c.url, c.body ?? ""].some((v) => v.includes(ENV.AUTH_SHARED_SECRET)));
  } finally {
    m.restore();
  }
});

test("keeps caller headers and disables caching", async () => {
  let seen: RequestInit | undefined;
  const original = globalThis.fetch;
  globalThis.fetch = (async (_u: RequestInfo | URL, init?: RequestInit) => ((seen = init), json({}))) as typeof fetch;
  try {
    await signedRequest(OPERATOR, "/api/admin/staging", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }, ENV, NOW);
    assert.equal(new Headers(seen?.headers).get("Content-Type"), "application/json");
    assert.equal(seen?.cache, "no-store");
    assert.ok(seen?.signal);
  } finally {
    globalThis.fetch = original;
  }
});

test("missing configuration is an ApiConfigError naming the variable", async () => {
  await assert.rejects(signedRequest(OPERATOR, "/api/admin/health", {}, { ...ENV, ADMIN_API_BASE_URL: "" }, NOW), (e) => e instanceof ApiConfigError && e.message.includes("ADMIN_API_BASE_URL"));
  await assert.rejects(signedRequest(OPERATOR, "/api/admin/health", {}, { ...ENV, AUTH_SHARED_SECRET: undefined }, NOW), (e) => e instanceof ApiConfigError && e.message.includes("AUTH_SHARED_SECRET"));
});

test("a connection failure is an ApiNetworkError", async () => {
  const m = mockFetch(() => { throw new TypeError("fetch failed"); });
  try {
    await assert.rejects(signedRequest(OPERATOR, "/api/admin/health", {}, ENV, NOW), ApiNetworkError);
  } finally {
    m.restore();
  }
});

test("only /api/admin/ paths can be signed", async () => {
  await assert.rejects(signedRequest(OPERATOR, "/api/auth/session", {}, ENV, NOW), /must start with \/api\/admin\//);
});
