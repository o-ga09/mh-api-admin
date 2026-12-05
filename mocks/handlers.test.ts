import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { setupServer } from "msw/node";
import { AdminApiClient } from "../lib/api/client.ts";
import { ApiError } from "../lib/api/errors.ts";
import { MOCK_UPLOAD_ORIGIN, createHandlers, createMockStore } from "./handlers.ts";

// MSW のハンドラが、画面の API クライアントから見て管理 API（docs/api/openapi.yaml）と同じように振る舞うことを確かめる。

const BASE = "http://app.test/api/proxy";
const store = createMockStore();
const server = setupServer(...createHandlers(store, BASE));
const api = new AdminApiClient({ baseUrl: BASE });

before(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  Object.assign(store, createMockStore());
});
after(() => server.close());

test("list: paging, search, filters, includeDeleted and sort", async () => {
  const page = await api.listData("monster", { pageSize: 5 });
  assert.equal(page.items.length, 5);
  assert.ok(page.total > 5);
  assert.ok(page.items.every((r) => !r.deletedAt));
  assert.equal((await api.listData("monster", { q: "リオレウス" })).total, 1);
  assert.ok((await api.listData("monster", { filters: { element: "雷" } })).items.every((r) => r.values.element === "雷"));
  assert.equal((await api.listData("monster", { includeDeleted: true })).total, page.total + 1);
  const desc = await api.listData("monster", { sort: "-monster_id", pageSize: 3 });
  assert.deepEqual(desc.items.map((r) => r.values.monster_id), [...desc.items.map((r) => r.values.monster_id)].sort().reverse());
});

test("create / update / delete are reflected in the list and the audit log", async () => {
  const before = (await api.listData("skill")).total;
  const created = await api.createData("skill", { skill_id: "s-new", name: "新スキル", description: "説明" });
  assert.equal((await api.listData("skill")).total, before + 1);
  await api.updateData("skill", created.id, { name: "改名" });
  assert.equal((await api.getData("skill", created.id)).values.name, "改名");
  await api.deleteData("skill", created.id);
  assert.equal((await api.listData("skill")).total, before);
  await assert.rejects(api.getData("skill", created.id), (e) => e instanceof ApiError && e.status === 404);
  assert.equal((await api.getData("skill", created.id, true)).deletedAt !== null, true);
  const log = await api.listAudit({ table: "skill", pageSize: 3 });
  assert.deepEqual(log.items.map((a) => [a.operation, a.primaryKey]), [["delete", "s-new"], ["update", "s-new"], ["create", "s-new"]]);
});

test("create validates like the API: 422 with per-field messages (required, length, duplicate id)", async () => {
  const bad = await api.createData("monster", { monster_id: "rathalos", name: "" }).catch((e) => e);
  assert.ok(bad instanceof ApiError && bad.status === 422);
  const byField = Object.fromEntries(bad.fields.map((f: { field: string; message: string }) => [f.field, f.message]));
  assert.equal(byField.name, "必須です");
  assert.equal(byField.monster_id, "既に使われている ID です");
});

test("unknown table and unknown id are 404", async () => {
  await assert.rejects(api.listData("nope"), (e) => e instanceof ApiError && e.status === 404);
  await assert.rejects(api.getData("monster", 99999), (e) => e instanceof ApiError && e.status === 404);
});

test("staging: approve writes to the production table, reject records the reason, a decided item is 409", async () => {
  const pending = await api.listStaging({ status: "pending" });
  const ok = pending.items.find((s) => s.validationErrors.length === 0)!;
  const bad = pending.items.find((s) => s.validationErrors.length > 0)!;
  const before = (await api.listData(ok.resource)).total;
  assert.equal((await api.approveStaging(ok.id)).status, "registered");
  assert.equal((await api.listData(ok.resource)).total, before + 1);
  assert.equal((await api.listAudit({ pageSize: 1 })).items[0].stagingId, ok.id);
  await assert.rejects(api.approveStaging(ok.id), (e) => e instanceof ApiError && e.status === 409);
  await assert.rejects(api.approveStaging(bad.id), (e) => e instanceof ApiError && e.status === 422);
  const rejected = await api.rejectStaging(bad.id, "不鮮明");
  assert.deepEqual([rejected.status, rejected.rejectReason], ["rejected", "不鮮明"]);
});

test("staging: a manually registered candidate is validated and filterable by job", async () => {
  const item = await api.createStaging({ jobId: "manual-1", resource: "monster", extracted: { monster_id: "x1", name: "" } });
  assert.deepEqual(item.validationErrors, [{ field: "name", message: "必須です" }]);
  assert.equal((await api.listStaging({ jobId: "manual-1" })).total, 1);
});

test("media: upload URL points at the mock R2 host (PUT accepted), view URL returns a previewable image", async () => {
  const up = await api.issueUploadUrl({ kind: "image", filename: "boss.png", contentType: "image/png", size: 10 });
  assert.ok(up.url.startsWith(MOCK_UPLOAD_ORIGIN));
  assert.equal((await fetch(up.url, { method: "PUT", body: "x" })).status, 200);
  const view = await api.issueViewUrl(up.media.id);
  assert.equal(view.media.filename, "boss.png");
  assert.ok(view.url.startsWith("data:image/svg+xml"));
});

test("health reports every item", async () => {
  const h = await api.getHealth();
  assert.deepEqual([h.api.status, h.db.status, h.r2.status, h.k8s.status], ["ok", "ok", "ok", "ok"]);
  assert.equal(h.k8s.namespace, "mh-api");
  assert.ok(h.k8s.deployments.length > 0 && h.k8s.pods.length > 0);
});
