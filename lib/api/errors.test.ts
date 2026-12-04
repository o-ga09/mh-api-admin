import assert from "node:assert/strict";
import { test } from "node:test";
import { attempt } from "./attempt.ts";
import { ApiConfigError, ApiError, ApiNetworkError, ApiResponseError, toUserError, userErrorText } from "./errors.ts";

const api = (status: number, extra: Partial<ConstructorParameters<typeof ApiError>[0]> = {}) => new ApiError({ status, code: "x", message: "english server message", ...extra });

test("each failure maps to a Japanese user message (server's English text is not shown)", () => {
  const cases: [unknown, RegExp][] = [
    [new ApiConfigError("ADMIN_API_BASE_URL が未設定です"), /管理 API が設定されていません/],
    [new ApiNetworkError("fetch failed"), /接続できません/],
    [new ApiResponseError("GET /health", "db: Required"), /応答が想定と異なります/],
    [api(401), /認証に失敗/],
    [api(403), /権限がありません/],
    [api(404), /見つかりません/],
    [api(409), /実行できません/],
    [api(422), /入力内容に誤りがあります/],
    [api(503), /設定されていません/],
    [api(500), /API でエラーが発生しました/],
    [api(502), /API でエラーが発生しました/],
    [api(418), /418/],
  ];
  for (const [e, re] of cases) {
    const u = toUserError(e);
    assert.ok(u, String(e));
    assert.match(u.title, re);
    assert.ok(!JSON.stringify(u).includes("english server message"));
  }
});

test("config errors say which variable to set and mention the mock switch", () => {
  const u = toUserError(new ApiConfigError("AUTH_SHARED_SECRET が未設定です"));
  assert.ok(u?.detail?.includes("AUTH_SHARED_SECRET"));
  assert.ok(u?.detail?.includes("ADMIN_DATA_SOURCE=mock"));
});

test("422 field messages and the request id are carried to the user", () => {
  const u = toUserError(api(422, { fields: [{ field: "name", message: "必須です" }, { field: "monster_id", message: "既に使われている ID です" }], requestId: "req-9" }));
  assert.deepEqual(u?.fields, { name: "必須です", monster_id: "既に使われている ID です" });
  assert.equal(u?.requestId, "req-9");
  assert.equal(u?.status, 422);
  const text = userErrorText(u!);
  assert.ok(text.includes("monster_id: 既に使われている ID です") && text.includes("req-9"));
});

test("errors unrelated to the API are not converted (redirect() / notFound() / bugs must propagate)", async () => {
  assert.equal(toUserError(new Error("boom")), null);
  assert.equal(toUserError("NEXT_REDIRECT"), null);
  await assert.rejects(attempt(async () => { throw new Error("NEXT_REDIRECT"); }), /NEXT_REDIRECT/);
});

test("attempt returns a value or a serializable UserError", async () => {
  assert.deepEqual(await attempt(async () => 1), { ok: true, data: 1 });
  const r = await attempt(async () => { throw api(403); });
  assert.equal(r.ok, false);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { ok: false, error: { title: "このアカウントには権限がありません", detail: "許可リスト（ALLOWED_EMAILS / ALLOWED_SUBS）にないアカウントです。", status: 403 } });
});
