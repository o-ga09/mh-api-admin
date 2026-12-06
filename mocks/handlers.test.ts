import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { setupServer } from "msw/node";
import { AdminApiClient } from "../lib/api/client.ts";
import { ApiError } from "../lib/api/errors.ts";
import { MOCK_UPLOAD_ORIGIN, createHandlers, createMockStore } from "./handlers.ts";

// MSW のハンドラが、画面の API クライアントから見て管理 API（docs/api/openapi.yaml）と同じように振る舞うことを確かめる。

const BASE = "http://app.test/api/proxy";
const store = createMockStore();
const server = setupServer(...createHandlers(store, BASE, { streamDelayMs: 0 }));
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

test("media list: seeded and uploaded media, filtered by kind", async () => {
  const all = await api.listMedia();
  assert.ok(all.total >= 7 && all.items[0].id > all.items[1].id);
  assert.ok((await api.listMedia({ kind: "video" })).items.every((m) => m.kind === "video"));
  const up = await api.issueUploadUrl({ kind: "image", filename: "new.png", contentType: "image/png", size: 10 });
  assert.equal((await api.listMedia()).items[0].id, up.media.id);
  await assert.rejects(api.listMedia({ kind: "audio" as "image" }), (e) => e instanceof ApiError && e.status === 422);
});

test("extraction jobs: a created job advances waiting -> extracting -> review, candidates are registered in staging, review results are derived", async () => {
  const seeded = await api.listJobs({ pageSize: 100 });
  assert.deepEqual(seeded.items.map((j) => j.status).sort(), ["extracted", "extracted", "extracting", "failed", "registered", "rejected", "uploaded"]);
  assert.equal((await api.getJob(6)).status, "extracting"); // 初期データのジョブは動かさない

  const media = (await api.issueUploadUrl({ kind: "image", filename: "rathalos.png", contentType: "image/png", size: 10 })).media;
  const job = await api.createJob({ mediaId: media.id, resource: "monster", note: "火属性" });
  assert.deepEqual([job.status, job.media?.filename, job.note], ["uploaded", "rathalos.png", "火属性"]);
  assert.equal((await api.getJob(job.id)).status, "extracting");
  const done = await api.getJob(job.id);
  assert.deepEqual([done.status, done.candidates, done.review.pending], ["extracted", 2, 2]);
  const items = (await api.listStaging({ jobId: String(job.id) })).items;
  assert.equal(items.length, 2);
  assert.ok(items.some((i) => i.validationErrors.length > 0) && items.some((i) => i.validationErrors.length === 0));

  // 一括で処理し終えると、ジョブの状態が導出される
  for (const i of items) await api.rejectStaging(i.id);
  assert.equal((await api.getJob(job.id)).status, "rejected");
  assert.equal((await api.listJobs({ status: "rejected" })).items.some((j) => j.id === job.id), true);
});

test("extraction jobs: a failed job can be retried; retry of a non-failed job is 409; bad input is 422", async () => {
  const media = (await api.issueUploadUrl({ kind: "image", filename: "a.png", contentType: "image/png", size: 10 })).media;
  const job = await api.createJob({ mediaId: media.id, resource: "weapon", note: "fail please" });
  await api.getJob(job.id);
  const failed = await api.getJob(job.id);
  assert.equal(failed.status, "failed");
  assert.ok(failed.failureReason);
  assert.equal((await api.retryJob(job.id)).status, "uploaded");
  await api.getJob(job.id);
  assert.equal((await api.getJob(job.id)).status, "extracted"); // 再試行は成功する
  await assert.rejects(api.retryJob(job.id), (e) => e instanceof ApiError && e.status === 409);
  await assert.rejects(api.retryJob(99999), (e) => e instanceof ApiError && e.status === 404);
  await assert.rejects(api.createJob({ mediaId: 99999, resource: "monster" }), (e) => e instanceof ApiError && e.status === 422 && e.fields[0].field === "mediaId");
  await assert.rejects(api.createJob({ mediaId: media.id, resource: "nope" }), (e) => e instanceof ApiError && e.status === 422 && e.fields[0].field === "resource");
  assert.equal((await api.retryJob(5)).status, "uploaded"); // 初期データの失敗ジョブも再試行できる
});

test("staging corrected: saving re-validates, approve uses the corrected values, null reverts, a decided item is 409", async () => {
  const bad = (await api.listStaging({ status: "pending" })).items.find((s) => s.validationErrors.length > 0)!;
  assert.equal(bad.resource, "monster");
  const fixed = await api.saveCorrected(bad.id, { ...bad.payload, monster_id: "fixed-1", name: "直したモンスター" });
  assert.deepEqual([fixed.validationErrors, fixed.corrected?.name, fixed.payload.name, fixed.extracted.name], [[], "直したモンスター", "直したモンスター", bad.extracted.name]);
  const approved = await api.approveStaging(bad.id);
  assert.equal(approved.status, "registered");
  assert.equal((await api.listData("monster", { q: "直したモンスター" })).total, 1);
  await assert.rejects(api.saveCorrected(bad.id, { name: "x" }), (e) => e instanceof ApiError && e.status === 409);

  const other = await api.createStaging({ jobId: "manual-2", resource: "monster", extracted: { monster_id: "x2", name: "元の名前" } });
  assert.equal((await api.saveCorrected(other.id, { monster_id: "x2", name: "" })).validationErrors[0].field, "name");
  const reverted = await api.saveCorrected(other.id, null);
  assert.deepEqual([reverted.corrected, reverted.validationErrors, reverted.payload.name], [null, [], "元の名前"]);
  await assert.rejects(api.saveCorrected(99999, {}), (e) => e instanceof ApiError && e.status === 404);
});

/** SSE のレスポンス本文を、(イベント名, data) の並びに読む */
async function readEvents(res: Response): Promise<{ name: string; data: Record<string, unknown> }[]> {
  const out: { name: string; data: Record<string, unknown> }[] = [];
  for (const block of (await res.text()).split("\n\n")) {
    const name = /^event: (.+)$/m.exec(block)?.[1];
    const data = /^data: (.+)$/m.exec(block)?.[1];
    if (name && data) out.push({ name, data: JSON.parse(data) });
  }
  return out;
}

test("extraction events (SSE): fields arrive one by one, then the job completes and candidates are registered", async () => {
  const media = await api.issueUploadUrl({ kind: "image", filename: "a.png", contentType: "image/png", size: 4 });
  const job = await api.createJob({ mediaId: media.media.id, resource: "monster" });
  const events = await readEvents(await fetch(`${BASE}/extraction/jobs/${job.id}/events`));
  const progress = events.filter((e) => e.name === "progress");
  assert.ok(progress.length > 2);
  const sizes = progress.map((e) => (e.data.candidates as { fields: object }[]).reduce((n, c) => n + Object.keys(c.fields).length, 0));
  assert.deepEqual(sizes, [...sizes].sort((a, b) => a - b), "fields only accumulate");
  const last = events.at(-1)!;
  assert.equal(last.name, "done");
  assert.equal(last.data.status, "extracted");
  assert.equal(last.data.total, 2);
  assert.equal((await api.listStaging({ jobId: String(job.id) })).total, 2);
});

test("extraction events (SSE): a failing job sends failed with the reason", async () => {
  const media = await api.issueUploadUrl({ kind: "image", filename: "a.png", contentType: "image/png", size: 4 });
  const job = await api.createJob({ mediaId: media.media.id, resource: "monster", note: "fail" });
  const events = await readEvents(await fetch(`${BASE}/extraction/jobs/${job.id}/events`));
  assert.equal(events.at(-1)!.name, "failed");
  assert.match(String(events.at(-1)!.data.failureReason), /クォータ/);
});

test("csv import: rows go to staging as pending, existing business ids are skipped, bad headers are 422, approve-batch approves in chunks", async () => {
  const before = (await api.listData("skill")).total;
  const csv = "skill_id,name,description\ns-a,攻撃,説明\ns-b,防御,\ns-c,," + "\n";
  const r = await api.importCsv("skill", csv);
  assert.deepEqual([r.total, r.submitted, r.skipped], [3, 3, 0]);
  assert.match(r.jobId, /^csv-skill-/);
  // 承認するまで本番には入らない
  assert.equal((await api.listData("skill")).total, before);
  assert.equal((await api.listStaging({ jobId: r.jobId, status: "pending" })).total, 3);

  // 2 件ずつ。名前が空の 1 件は検証で失敗し、pending のまま残る
  const first = await api.approveStagingBatch({ jobId: r.jobId, limit: 2 });
  assert.deepEqual([first.approved, first.failedCount, first.hasMore], [2, 0, true]);
  const second = await api.approveStagingBatch({ jobId: r.jobId, afterId: first.lastId, limit: 2 });
  assert.deepEqual([second.approved, second.failedCount, second.hasMore], [0, 1, false]);
  assert.equal(second.failed[0]!.message.includes("name"), true);
  assert.equal((await api.listData("skill")).total, before + 2);
  assert.equal((await api.listStaging({ jobId: r.jobId, status: "pending" })).total, 1);

  // 同じ CSV をもう一度: 本番にある 2 件は取り込まない
  const again = await api.importCsv("skill", csv);
  assert.deepEqual([again.submitted, again.skipped], [1, 2]);

  // 値が違う行は、更新の候補として登録する
  const changed = await api.importCsv("skill", "skill_id,name\ns-a,攻撃改\ns-b,防御\n");
  assert.deepEqual([changed.submitted, changed.updated, changed.skipped], [1, 1, 1]);
  const upd = (await api.listStaging({ jobId: changed.jobId })).items[0]!;
  assert.deepEqual([upd.operation, upd.extracted], ["update", { skill_id: "s-a", name: "攻撃改" }]);
  assert.equal((await api.approveStagingBatch({ jobId: changed.jobId })).approved, 1);
  assert.equal((await api.listData("skill")).total, before + 2);

  await assert.rejects(api.importCsv("skill", "skill_id,nope\nx,y\n"), (e) => e instanceof ApiError && e.status === 422);
  await assert.rejects(api.importCsv("nope", csv), (e) => e instanceof ApiError && e.status === 400);
  await assert.rejects(api.approveStagingBatch({ jobId: "" }), (e) => e instanceof ApiError && e.status === 422);
});
