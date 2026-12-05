import assert from "node:assert/strict";
import { test } from "node:test";
import { AdminApiClient } from "./client.ts";
import { ApiError, ApiNetworkError, ApiResponseError } from "./errors.ts";
import { healthBody, json, mockFetch, testApi } from "./test-helpers.ts";

const rec = (id: number, values: Record<string, string | number | null> = { monster_id: `m${id}` }) => ({ id, values, createdAt: "2026-10-01T01:00:00Z", updatedAt: null, deletedAt: null });
const err = (status: number, code: string, message: string, fields?: { field: string; message: string }[]) =>
  json({ error: { code, message, ...(fields ? { fields } : {}) } }, { status, headers: { "X-Request-Id": "req-1" } });

async function withFetch<T>(handler: Parameters<typeof mockFetch>[0], fn: (m: ReturnType<typeof mockFetch>) => Promise<T>): Promise<T> {
  const m = mockFetch(handler);
  try {
    return await fn(m);
  } finally {
    m.restore();
  }
}

test("listData: sends paging, search and filters as signed query parameters", async () => {
  await withFetch(() => json({ items: [rec(1), rec(2)], total: 42, page: 3, pageSize: 20 }), async (m) => {
    const page = await testApi().listData("monster", { q: "リオ", includeDeleted: true, filters: { element: "火", monster_id: "" }, page: 3, pageSize: 20, sort: "-name" });
    assert.deepEqual({ total: page.total, page: page.page, pageSize: page.pageSize, n: page.items.length }, { total: 42, page: 3, pageSize: 20, n: 2 });
    const c = m.calls[0];
    const url = new URL(c.url);
    assert.equal(url.pathname, "/api/proxy/data/monster");
    assert.deepEqual(Object.fromEntries(url.searchParams), { q: "リオ", includeDeleted: "true", "filter.element": "火", sort: "-name", page: "3", pageSize: "20" });
  });
});

test("listData: empty / false parameters are not sent (API defaults apply)", async () => {
  await withFetch(() => json({ items: [], total: 0, page: 1, pageSize: 20 }), async (m) => {
    await testApi().listData("item", { q: "", includeDeleted: false });
    assert.equal(m.calls[0].url, "http://app.test/api/proxy/data/item");
  });
});

test("getData / createData / updateData / deleteData use the documented method, path and JSON body", async () => {
  await withFetch((c) => (c.method === "DELETE" ? new Response(null, { status: 204 }) : json(rec(7), { status: c.method === "POST" ? 201 : 200 })), async (m) => {
    const api = testApi();
    assert.equal((await api.getData("monster", 7, true)).id, 7);
    assert.equal((await api.createData("monster", { monster_id: "m7", name: "x" })).id, 7);
    assert.equal((await api.updateData("monster", 7, { name: null })).id, 7);
    await api.deleteData("monster", 7);
    const [get, post, put, del] = m.calls;
    assert.equal(get.url, "http://app.test/api/proxy/data/monster/7?includeDeleted=true");
    assert.deepEqual([post.method, post.url, post.body, post.headers.get("Content-Type")], ["POST", "http://app.test/api/proxy/data/monster", JSON.stringify({ values: { monster_id: "m7", name: "x" } }), "application/json"]);
    assert.deepEqual([put.method, put.url, put.body], ["PUT", "http://app.test/api/proxy/data/monster/7", JSON.stringify({ values: { name: null } })]);
    assert.deepEqual([del.method, del.url, del.body], ["DELETE", "http://app.test/api/proxy/data/monster/7", undefined]);
  });
});

test("record timestamps may be null or missing", async () => {
  await withFetch(() => json({ id: 1, values: { a: "x" } }), async () => {
    const r = await testApi().getData("monster", 1);
    assert.deepEqual([r.createdAt, r.updatedAt, r.deletedAt], [null, null, null]);
  });
});

test("staging: list filters, approve and reject (with / without reason)", async () => {
  const item = { id: 5, jobId: "job-1", resource: "monster", operation: "create", extracted: { name: "a" }, payload: { name: "a" }, status: "pending", createdAt: "2026-12-01T00:00:00Z" };
  await withFetch((c) => (c.url.includes("/staging?") ? json({ items: [item], total: 1, page: 1, pageSize: 20 }) : json({ ...item, status: c.url.endsWith("approve") ? "registered" : "rejected" })), async (m) => {
    const api = testApi();
    const list = await api.listStaging({ status: "pending", jobId: "job-1", page: 2, pageSize: 50 });
    assert.deepEqual(list.items[0].validationErrors, []); // null / 欠落は空配列に正規化
    assert.equal(list.items[0].mediaId, null);
    assert.deepEqual(Object.fromEntries(new URL(m.calls[0].url).searchParams), { status: "pending", jobId: "job-1", page: "2", pageSize: "50" });
    assert.equal((await api.approveStaging(5)).status, "registered");
    assert.equal((await api.rejectStaging(5, "不鮮明")).status, "rejected");
    await api.rejectStaging(5);
    assert.equal(m.calls[1].method, "POST");
    assert.equal(m.calls[1].url, "http://app.test/api/proxy/staging/5/approve");
    assert.equal(m.calls[2].body, JSON.stringify({ reason: "不鮮明" }));
    assert.equal(m.calls[3].body, "{}");
  });
});

test("audit: filters and paging", async () => {
  const entry = { id: 1, at: "2026-12-01T00:00:00Z", actor: "a@example.com", actorSub: "s", table: "monster", primaryKey: "m1", operation: "update", stagingId: null };
  await withFetch(() => json({ items: [entry], total: 1, page: 1, pageSize: 4 }), async (m) => {
    const r = await testApi().listAudit({ table: "monster", operation: "update", actor: "a@example.com", page: 1, pageSize: 4 });
    assert.equal(r.items[0].primaryKey, "m1");
    assert.deepEqual(Object.fromEntries(new URL(m.calls[0].url).searchParams), { table: "monster", operation: "update", actor: "a@example.com", page: "1", pageSize: "4" });
  });
});

test("health and media endpoints", async () => {
  const media = { id: 9, kind: "image", key: "images/2026/12/04/x.png", filename: "boss.png", contentType: "image/png", size: 10, createdAt: "2026-12-04T00:00:00Z" };
  await withFetch((c) => {
    if (c.url.endsWith("/health")) return json(healthBody());
    if (c.url.endsWith("/upload-url")) return json({ media, url: "https://r2.example/put", method: "PUT", headers: { "Content-Type": "image/png" }, expiresAt: "2026-12-04T00:10:00Z" }, { status: 201 });
    return json({ media, url: "https://r2.example/get", expiresAt: "2026-12-04T00:05:00Z" });
  }, async (m) => {
    const api = testApi();
    const h = await api.getHealth();
    assert.deepEqual([h.db.status, h.r2.status, h.k8s.deployments[0].name], ["ok", "ok", "mh-api"]);
    const up = await api.issueUploadUrl({ kind: "image", filename: "boss.png", contentType: "image/png", size: 10 });
    assert.deepEqual([up.method, up.headers["Content-Type"], up.media.id], ["PUT", "image/png", 9]);
    assert.equal((await api.issueViewUrl(9)).url, "https://r2.example/get");
    assert.equal(m.calls[1].body, JSON.stringify({ kind: "image", filename: "boss.png", contentType: "image/png", size: 10 }));
  });
});

for (const [status, code] of [[401, "unauthorized"], [403, "forbidden"], [404, "not_found"], [409, "conflict"], [503, "unavailable"], [500, "internal"]] as const) {
  test(`HTTP ${status} becomes an ApiError with the unified error fields and request id`, async () => {
    await withFetch(() => err(status, code, "boom"), async () => {
      await assert.rejects(testApi().getData("monster", 1), (e) => e instanceof ApiError && e.status === status && e.code === code && e.message === "boom" && e.requestId === "req-1");
    });
  });
}

test("422 keeps the per-field messages", async () => {
  await withFetch(() => err(422, "validation_failed", "入力に誤りがあります", [{ field: "monster_id", message: "既に使われている ID です" }]), async () => {
    await assert.rejects(testApi().createData("monster", { monster_id: "m1" }), (e) => e instanceof ApiError && e.status === 422 && e.fields[0].field === "monster_id" && e.fields[0].message === "既に使われている ID です");
  });
});

test("a failure that is not in the unified error format still becomes an ApiError", async () => {
  await withFetch(() => new Response("<html>Bad Gateway</html>", { status: 502, statusText: "Bad Gateway" }), async () => {
    await assert.rejects(testApi().getHealth(), (e) => e instanceof ApiError && e.status === 502 && e.code === "internal");
  });
  await withFetch(() => new Response("nope", { status: 404 }), async () => {
    await assert.rejects(testApi().getHealth(), (e) => e instanceof ApiError && e.status === 404 && e.code === "bad_request");
  });
});

test("a response that does not match the API schema is an ApiResponseError naming the field", async () => {
  await withFetch(() => json({ items: [{ id: "1", values: {} }], total: 1, page: 1, pageSize: 20 }), async () => {
    await assert.rejects(testApi().listData("monster"), (e) => e instanceof ApiResponseError && e.message.includes("GET /data/monster") && e.message.includes("items.0.id"));
  });
  // 値の型が想定外（真偽値）
  await withFetch(() => json(rec(1, { flag: true as unknown as string })), async () => {
    await assert.rejects(testApi().getData("monster", 1), ApiResponseError);
  });
  // 状態が API 仕様にない
  await withFetch(() => json({ items: [{ id: 1, jobId: "j", resource: "monster", operation: "create", extracted: {}, payload: {}, status: "approved", createdAt: "x" }], total: 1, page: 1, pageSize: 20 }), async () => {
    await assert.rejects(testApi().listStaging(), ApiResponseError);
  });
});

test("a 200 response that is not JSON is an ApiResponseError", async () => {
  await withFetch(() => new Response("<html></html>", { status: 200 }), async () => {
    await assert.rejects(testApi().getHealth(), (e) => e instanceof ApiResponseError && e.message.includes("JSON"));
  });
});

test("unknown extra fields in responses are ignored", async () => {
  await withFetch(() => json({ ...rec(1), futureField: 1 }), async () => {
    assert.equal((await testApi().getData("monster", 1)).id, 1);
  });
});

test("requests go to the same-origin proxy with the session cookie and never carry signing headers", async () => {
  await withFetch(() => json(healthBody()), async (m) => {
    await new AdminApiClient().getHealth(); // 既定のベースは /api/proxy（相対 URL）
    assert.equal(m.calls[0].url, "/api/proxy/health");
    assert.equal(m.calls[0].headers.get("X-Admin-Signature"), null);
  });
});

test("a failed connection is an ApiNetworkError", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;
  try {
    await assert.rejects(testApi().getHealth(), ApiNetworkError);
  } finally {
    globalThis.fetch = original;
  }
});

const jobBody = (over: Record<string, unknown> = {}) => ({
  id: 12, mediaId: 9, media: { id: 9, kind: "video", key: "videos/2026/12/05/x.mp4", filename: "boss.mp4", contentType: "video/mp4", size: 100, createdAt: "2026-12-05T00:00:00Z" },
  resource: "monster", note: null, status: "uploaded", model: "gemini-4-hydrogen", attempts: 0, failureReason: null, candidates: 0, review: { pending: 0, registered: 0, rejected: 0 },
  inputTokens: null, outputTokens: null, createdBy: "owner@example.com", createdAt: "2026-12-05T00:00:00Z", startedAt: null, finishedAt: null, ...over,
});

test("extraction jobs: list filters, get, create and retry use the documented method, path and body", async () => {
  await withFetch((c) => {
    if (c.method === "POST" && c.url.endsWith("/extraction/jobs")) return json(jobBody({ note: "ヒント" }), { status: 201 });
    if (c.method === "POST") return json(jobBody({ status: "uploaded" }));
    if (c.url.includes("/extraction/jobs?")) return json({ items: [jobBody({ status: "failed", failureReason: "理由" })], total: 1, page: 1, pageSize: 20 });
    return json(jobBody({ status: "extracting", media: null, startedAt: "2026-12-05T00:01:00Z" }));
  }, async (m) => {
    const api = testApi();
    const list = await api.listJobs({ status: "failed", resource: "monster", mediaId: 9, page: 2, pageSize: 10 });
    assert.deepEqual([list.items[0].status, list.items[0].failureReason, list.items[0].media?.filename], ["failed", "理由", "boss.mp4"]);
    assert.deepEqual(Object.fromEntries(new URL(m.calls[0].url).searchParams), { status: "failed", resource: "monster", mediaId: "9", page: "2", pageSize: "10" });
    const got = await api.getJob(12);
    assert.deepEqual([got.status, got.media, got.startedAt], ["extracting", null, "2026-12-05T00:01:00Z"]);
    const created = await api.createJob({ mediaId: 9, resource: "monster", note: "ヒント" });
    assert.equal(created.note, "ヒント");
    await api.retryJob(12);
    assert.deepEqual([m.calls[1].method, m.calls[1].url], ["GET", "http://app.test/api/proxy/extraction/jobs/12"]);
    assert.deepEqual([m.calls[2].method, m.calls[2].url, m.calls[2].body], ["POST", "http://app.test/api/proxy/extraction/jobs", JSON.stringify({ mediaId: 9, resource: "monster", note: "ヒント" })]);
    assert.deepEqual([m.calls[3].method, m.calls[3].url, m.calls[3].body], ["POST", "http://app.test/api/proxy/extraction/jobs/12/retry", undefined]);
  });
});

test("extraction jobs: 429 (daily limit) and 503 (not configured) are ApiErrors; an unknown status is a response error", async () => {
  await withFetch(() => err(429, "rate_limited", "上限に達しました"), async () => {
    await assert.rejects(testApi().createJob({ mediaId: 1, resource: "monster" }), (e) => e instanceof ApiError && e.status === 429 && e.code === "rate_limited");
  });
  await withFetch(() => err(503, "unavailable", "feature is not configured"), async () => {
    await assert.rejects(testApi().createJob({ mediaId: 1, resource: "monster" }), (e) => e instanceof ApiError && e.status === 503);
  });
  await withFetch(() => json(jobBody({ status: "approved" })), async () => {
    await assert.rejects(testApi().getJob(12), ApiResponseError);
  });
});

test("saveCorrected: PUT with the corrected object, or null to clear it", async () => {
  const item = { id: 5, jobId: "12", resource: "monster", operation: "create", extracted: { name: "" }, corrected: { name: "リオ" }, payload: { name: "リオ" }, status: "pending", createdAt: "2026-12-05T00:00:00Z" };
  await withFetch(() => json(item), async (m) => {
    const api = testApi();
    assert.deepEqual((await api.saveCorrected(5, { name: "リオ" })).corrected, { name: "リオ" });
    await api.saveCorrected(5, null);
    assert.deepEqual([m.calls[0].method, m.calls[0].url, m.calls[0].body], ["PUT", "http://app.test/api/proxy/staging/5/corrected", JSON.stringify({ corrected: { name: "リオ" } })]);
    assert.equal(m.calls[1].body, JSON.stringify({ corrected: null }));
  });
  await withFetch(() => err(409, "conflict", "conflict"), async () => {
    await assert.rejects(testApi().saveCorrected(5, {}), (e) => e instanceof ApiError && e.status === 409);
  });
});

test("listMedia: kind and paging", async () => {
  const media = { id: 9, kind: "image", key: "images/x.png", filename: "boss.png", contentType: "image/png", size: 10, createdAt: "2026-12-04T00:00:00Z" };
  await withFetch(() => json({ items: [media], total: 1, page: 1, pageSize: 50 }), async (m) => {
    const page = await testApi().listMedia({ kind: "image", pageSize: 50 });
    assert.equal(page.items[0].filename, "boss.png");
    assert.deepEqual(Object.fromEntries(new URL(m.calls[0].url).searchParams), { kind: "image", pageSize: "50" });
  });
});
