import assert from "node:assert/strict";
import { test } from "node:test";
import { isSameOrigin, isStreamPath, proxyToAdminApi, upstreamPath, type ProxyInput } from "./proxy.ts";
import { sign } from "./sign.ts";
import { ENV, NOW, OPERATOR, json, mockFetch } from "./test-helpers.ts";

const ts = Math.floor(NOW.getTime() / 1000);
const input = (over: Partial<ProxyInput> = {}): ProxyInput => ({ operator: OPERATOR, method: "GET", headers: new Headers(), segments: ["data", "monster"], search: "", body: null, ...over });
const run = (over: Partial<ProxyInput> = {}) => proxyToAdminApi(input(over), ENV, NOW);

test("signs the request as the logged-in operator and forwards it to /api/admin/**", async () => {
  const m = mockFetch(() => json({ items: [], total: 0, page: 1, pageSize: 20 }, { headers: { "X-Request-Id": "req-7" } }));
  try {
    const res = await run({ segments: ["data", "monster"], search: "?q=リオ&page=2" });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("X-Request-Id"), "req-7");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    const [c] = m.calls;
    const url = new URL(c.url);
    assert.equal(url.origin + url.pathname, "http://api.test/api/admin/data/monster");
    assert.equal(url.searchParams.get("q"), "リオ");
    assert.equal(c.headers.get("X-Admin-Sub"), OPERATOR.sub);
    assert.equal(c.headers.get("X-Admin-Signature"), sign(ENV.AUTH_SHARED_SECRET, ts, OPERATOR, "GET", url.pathname + url.search));
  } finally {
    m.restore();
  }
});

test("an unauthenticated request is a 401 JSON error and never reaches the API", async () => {
  const m = mockFetch(() => json({}));
  try {
    const res = await run({ operator: null });
    assert.equal(res.status, 401);
    assert.deepEqual((await res.json()).error.code, "session_expired");
    assert.equal(m.calls.length, 0);
  } finally {
    m.restore();
  }
});

test("writes pass the JSON body and content type through; 204 stays empty", async () => {
  const m = mockFetch((c) => (c.method === "DELETE" ? new Response(null, { status: 204 }) : json({ id: 1 }, { status: 201 })));
  try {
    const body = new TextEncoder().encode(JSON.stringify({ values: { name: "x" } }));
    const created = await run({ method: "POST", headers: new Headers({ "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" }), body });
    assert.equal(created.status, 201);
    assert.equal(m.calls[0].headers.get("Content-Type"), "application/json");
    const removed = await run({ method: "DELETE", segments: ["data", "monster", "1"], headers: new Headers({ "Sec-Fetch-Site": "same-origin" }) });
    assert.equal(removed.status, 204);
    assert.equal(await removed.text(), "");
  } finally {
    m.restore();
  }
});

test("API errors (status, unified body) are passed through unchanged", async () => {
  const m = mockFetch(() => json({ error: { code: "validation_failed", message: "bad", fields: [{ field: "name", message: "必須です" }] } }, { status: 422 }));
  try {
    const res = await run({ method: "POST", headers: new Headers({ "Sec-Fetch-Site": "same-origin" }), body: new Uint8Array() });
    assert.equal(res.status, 422);
    assert.equal((await res.json()).error.fields[0].field, "name");
  } finally {
    m.restore();
  }
});

test("a cross-site write is refused before anything is sent", async () => {
  const m = mockFetch(() => json({}));
  try {
    const res = await run({ method: "DELETE", segments: ["data", "monster", "1"], headers: new Headers({ "Sec-Fetch-Site": "cross-site" }) });
    assert.equal(res.status, 403);
    assert.equal(m.calls.length, 0);
  } finally {
    m.restore();
  }
});

test("isSameOrigin: reads are always allowed; writes need same-origin (Sec-Fetch-Site, or Origin vs Host)", () => {
  assert.equal(isSameOrigin("GET", new Headers({ "Sec-Fetch-Site": "cross-site" })), true);
  assert.equal(isSameOrigin("POST", new Headers({ "Sec-Fetch-Site": "same-origin" })), true);
  assert.equal(isSameOrigin("POST", new Headers({ "Sec-Fetch-Site": "same-site" })), false);
  assert.equal(isSameOrigin("PUT", new Headers({ Origin: "https://admin.example", Host: "admin.example" })), true);
  assert.equal(isSameOrigin("PUT", new Headers({ Origin: "https://evil.example", Host: "admin.example" })), false);
  assert.equal(isSameOrigin("PUT", new Headers({ Origin: "not a url", Host: "admin.example" })), false);
});

test("upstreamPath rejects traversal and empty segments, and encodes the rest", () => {
  assert.equal(upstreamPath(["data", "monster", "1"], "?a=b"), "/api/admin/data/monster/1?a=b");
  assert.equal(upstreamPath(["data", "a b"], ""), "/api/admin/data/a%20b");
  for (const bad of [[], [".."], ["data", ".."], ["data", ""], ["a/b"], ["a\\b"]]) assert.equal(upstreamPath(bad, ""), null, JSON.stringify(bad));
});

test("a missing configuration is a 500 and an unreachable API is a 502, both in the unified error format", async () => {
  const noSecret = await proxyToAdminApi(input(), { ADMIN_API_BASE_URL: "http://api.test" }, NOW);
  assert.equal(noSecret.status, 500);
  assert.equal((await noSecret.json()).error.code, "not_configured");

  const original = globalThis.fetch;
  globalThis.fetch = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
  try {
    const down = await run();
    assert.equal(down.status, 502);
    assert.equal((await down.json()).error.code, "upstream_unreachable");
  } finally {
    globalThis.fetch = original;
  }
});

test("SSE (…/events) is relayed as a stream, not cut by the short API timeout, and stops when the browser disconnects", async () => {
  const original = globalThis.fetch;
  let upstreamSignal: AbortSignal | undefined;
  globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    upstreamSignal = init?.signal ?? undefined;
    return new Response("event: progress\ndata: {}\n\n", { status: 200, headers: { "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" } });
  }) as typeof fetch;
  try {
    const browser = new AbortController();
    const res = await run({ segments: ["extraction", "jobs", "7", "events"], signal: browser.signal });
    assert.equal(res.headers.get("Content-Type"), "text/event-stream");
    assert.equal(res.headers.get("X-Accel-Buffering"), "no");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(await res.text(), "event: progress\ndata: {}\n\n");
    assert.ok(upstreamSignal);
    assert.equal(upstreamSignal.aborted, false);
    browser.abort();
    assert.equal(upstreamSignal.aborted, true);
  } finally {
    globalThis.fetch = original;
  }
});

test("isStreamPath: only the events endpoint is treated as a long-lived stream", () => {
  assert.equal(isStreamPath("/api/admin/extraction/jobs/7/events"), true);
  assert.equal(isStreamPath("/api/admin/extraction/jobs/7"), false);
  assert.equal(isStreamPath("/api/admin/data/monster?q=events"), false);
});
