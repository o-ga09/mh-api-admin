import assert from "node:assert/strict";
import { test } from "node:test";
import { ENV, NOW, OPERATOR, json, mockFetch } from "../api/test-helpers.ts";
import { createAdminApi } from "../api/client.ts";
import { signedRequest } from "../api/signed-request.ts";
import { createApiBackend } from "./api-backend.ts";
import { TABLES } from "./schema.ts";
import { stagingView } from "./staging-view.ts";

const backend = () => createApiBackend(createAdminApi((p, i) => signedRequest(OPERATOR, p, i, ENV, NOW)));
const rec = (id: number, values = { monster_id: "m1" }) => ({ id, values, createdAt: null, updatedAt: null, deletedAt: null });
const err = (status: number, code = "x") => json({ error: { code, message: "m" } }, { status });

async function withFetch<T>(handler: Parameters<typeof mockFetch>[0], fn: (m: ReturnType<typeof mockFetch>) => Promise<T>): Promise<T> {
  const m = mockFetch(handler);
  try {
    return await fn(m);
  } finally {
    m.restore();
  }
}

test("listRecords: defaults to 20 per page and trims the search text; page info comes from the API", async () => {
  await withFetch(() => json({ items: [rec(1)], total: 21, page: 2, pageSize: 20 }), async (m) => {
    const r = await backend().listRecords("monster", { q: "  リオ ", page: 2, filters: { element: "火" } });
    assert.deepEqual([r.total, r.page, r.pageSize, r.items[0].id], [21, 2, 20, 1]);
    const u = new URL(m.calls[0].url);
    assert.deepEqual(Object.fromEntries(u.searchParams), { q: "リオ", "filter.element": "火", page: "2", pageSize: "20" });
  });
});

test("getRecord: includes deleted rows, and a 404 is null (not an error)", async () => {
  await withFetch(() => err(404, "not_found"), async (m) => {
    assert.equal(await backend().getRecord("monster", 9), null);
    assert.ok(m.calls[0].url.endsWith("/data/monster/9?includeDeleted=true"));
  });
  await withFetch(() => err(500, "internal"), async () => {
    await assert.rejects(backend().getRecord("monster", 9), /m/);
  });
});

test("listRelated: filters by the parent's business id (up to 100 rows) and keeps the total", async () => {
  await withFetch(() => json({ items: [rec(1)], total: 130, page: 1, pageSize: 100 }), async (m) => {
    const r = await backend().listRelated("item", "monster_id", "rathalos");
    assert.equal(r.total, 130);
    assert.deepEqual(Object.fromEntries(new URL(m.calls[0].url).searchParams), { "filter.monster_id": "rathalos", pageSize: "100" });
  });
});

test("countRecords: one request per table (pageSize=1) and uses the totals", async () => {
  await withFetch((c) => json({ items: [], total: c.url.includes("/data/monster?") ? 14 : 3, page: 1, pageSize: 1 }), async (m) => {
    const counts = await backend().countRecords();
    assert.equal(m.calls.length, TABLES.length);
    assert.equal(counts.monster, 14);
    assert.equal(counts.weapon, 3);
    assert.ok(m.calls.every((c) => new URL(c.url).searchParams.get("pageSize") === "1"));
  });
});

test("updateRecord / createRecord / deleteRecord pass values through and return DataRecord", async () => {
  await withFetch((c) => (c.method === "DELETE" ? new Response(null, { status: 204 }) : json(rec(4, { monster_id: "m4" }))), async (m) => {
    const b = backend();
    assert.deepEqual((await b.createRecord("monster", { monster_id: "m4" })).values, { monster_id: "m4" });
    assert.equal((await b.updateRecord("monster", 4, { name: null })).id, 4);
    await b.deleteRecord("monster", 4);
    assert.deepEqual(m.calls.map((c) => c.method), ["POST", "PUT", "DELETE"]);
  });
});

test("health: only the database is live; the other checks stay as mock values marked live=false", async () => {
  await withFetch(() => json({ db: { status: "ok", responseMs: 12, checkedAt: "2026-12-04T00:00:00Z" } }), async () => {
    const checks = await backend().getHealthChecks();
    assert.deepEqual(checks.map((c) => [c.key, c.live]), [["api", false], ["db", true], ["r2", false], ["k8s", false]]);
    const db = checks.find((c) => c.key === "db")!;
    assert.deepEqual([db.status, db.responseMs, db.checkedAt], ["ok", 12, "2026-12-04T00:00:00Z"]);
    const detail = await backend().getHealthDetail();
    assert.equal(detail.checks.length, 4);
  });
});

test("health: a database that cannot be reached is an error card, without a response time", async () => {
  await withFetch(() => json({ db: { status: "error", responseMs: 5000, checkedAt: "2026-12-04T00:00:00Z", error: "database unreachable" } }), async () => {
    const db = (await backend().getHealthChecks()).find((c) => c.key === "db")!;
    assert.deepEqual([db.status, db.responseMs, db.error, db.live], ["error", null, "database unreachable", true]);
  });
});

test("health: when the admin API itself fails, the database card is unknown with the reason (not an exception)", async () => {
  await withFetch(() => err(401, "unauthorized"), async () => {
    const db = (await backend().getHealthChecks()).find((c) => c.key === "db")!;
    assert.equal(db.status, "unknown");
    assert.equal(db.responseMs, null);
    assert.match(db.error ?? "", /認証に失敗/);
  });
  await withFetch(() => { throw new TypeError("fetch failed"); }, async () => {
    const db = (await backend().getHealthChecks()).find((c) => c.key === "db")!;
    assert.match(db.error ?? "", /接続できません/);
  });
});

test("staging list defaults to page 1 / 20, and the view derives the label and errors", async () => {
  const item = { id: 3, jobId: "job-1", resource: "monster", operation: "create", extracted: {}, payload: { name: "リオレウス亜種" }, validationErrors: [{ field: "monster_id", message: "必須です" }], status: "pending", createdAt: "2026-12-01T00:00:00Z" };
  await withFetch(() => json({ items: [item, { ...item, id: 4, payload: {}, validationErrors: null, resource: "unknown_table" }], total: 2, page: 1, pageSize: 20 }), async (m) => {
    const r = await backend().listStaging({ status: "pending" });
    assert.deepEqual(Object.fromEntries(new URL(m.calls[0].url).searchParams), { status: "pending", page: "1", pageSize: "20" });
    const [a, b] = r.items.map(stagingView);
    assert.deepEqual([a.label, a.tableLabel, a.errors.length], ["リオレウス亜種", "モンスター", 1]);
    assert.deepEqual([b.label, b.tableLabel, b.errors.length], ["（名称なし）#4", "unknown_table", 0]);
  });
});

test("approve and reject return the updated item", async () => {
  const item = { id: 3, jobId: "j", resource: "monster", operation: "create", extracted: {}, payload: {}, status: "registered", appliedId: 11, createdAt: "2026-12-01T00:00:00Z" };
  await withFetch(() => json(item), async () => {
    assert.equal((await backend().approveStaging(3)).appliedId, 11);
    assert.equal((await backend().rejectStaging(3, "x")).id, 3);
  });
});
