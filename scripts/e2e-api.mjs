// 管理画面 → 管理 API（Go）の結合確認（E2E）。実行前に、テスト用の MySQL（本番ではない）に接続した API 付きの dev サーバーを起動しておく:
//   DB_*（テスト用 DB）, AUTH_SHARED_SECRET, ALLOWED_SUBS=e2e-owner, AUTH_SECRET, ADMIN_API_BASE_URL=http://127.0.0.1:3100 を渡して `npm run dev -- -p 3100`
//   （Go 1.26 が PATH に必要。DB の用意は docs/api/README.md）
// 全画面が認証必須なので、AUTH_SECRET で署名した検証用のセッション Cookie を付けて開く（実際の Google ログインは使わない。認証のバイパスは無い）。
// 一覧・作成・更新・削除・検証エラー・承認・却下・監査ログ・ヘルスを、画面操作で通す。作成するデータには e2e- の接頭辞を付ける。
import assert from "node:assert/strict";
import { encode } from "next-auth/jwt";
import { chromium } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:3100";
const COOKIE = "authjs.session-token";
const token = await encode({ token: { sub: "e2e-owner", email: "owner@example.com", googleEmailVerified: true }, secret: process.env.AUTH_SECRET, salt: COOKIE, maxAge: 3600 });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await ctx.addCookies([{ name: COOKIE, value: token, url: BASE }]);
const page = await ctx.newPage();
const step = (name) => console.log("ok", name);
const id = `e2e-${Date.now().toString(36)}`.slice(0, 10); // monster_id は 10 文字まで

// ヘルス: データベースは実データ。R2 が未設定・クラスタ外なら、偽の値ではなく「未設定」「未接続」と示す（CI の環境では R2 を設定しない）
await page.goto(`${BASE}/health`);
await page.getByText("接続できます").first().waitFor();
assert.ok((await page.getByText("未接続", { exact: true }).count()) >= 1);
assert.equal(await page.getByText("モック値").count(), 0);
step("health: db live, r2/k8s not faked");

// 作成（確認ダイアログ → 作成 → 詳細へ）
await page.goto(`${BASE}/data/monster/new`);
await page.fill("#f-monster_id", id);
await page.fill("#f-name", "E2E モンスター");
await page.fill("#f-name_en", "E2E Monster");
await page.getByRole("button", { name: "内容を確認して作成" }).click();
await page.getByRole("button", { name: "作成する" }).click();
await page.waitForURL(/\/data\/monster\/\d+$/);
const rowId = page.url().split("/").pop();
await page.getByText(`業務 ID: ${id}`).first().waitFor();
step(`create -> /data/monster/${rowId}`);

// 一覧（検索・ページング）に出る
await page.goto(`${BASE}/data/monster?q=${encodeURIComponent("E2E モ")}`);
await page.getByRole("link", { name: id }).first().waitFor();
step("list + search");

// 重複の作成は 422（項目別メッセージ）
await page.goto(`${BASE}/data/monster/new`);
await page.fill("#f-monster_id", id);
await page.fill("#f-name", "重複");
await page.getByRole("button", { name: "内容を確認して作成" }).click();
await page.getByRole("button", { name: "作成する" }).click();
await page.getByText("既に使われている ID です").first().waitFor();
step("create duplicate -> 422 field error");

// 更新（差分ダイアログ → 保存）。画面に更新後の値が残る
await page.goto(`${BASE}/data/monster/${rowId}`);
await page.fill("#f-name", "E2E 更新後");
await page.fill("#f-name_en", "");
await page.getByRole("button", { name: "差分を確認して保存" }).click();
const dialog = page.getByRole("dialog");
await dialog.getByText("E2E モンスター").first().waitFor();
await dialog.getByText("E2E 更新後").first().waitFor();
await dialog.getByRole("button", { name: "保存する" }).click();
await page.getByText("変更を保存しました").waitFor();
await page.reload();
assert.equal(await page.inputValue("#f-name"), "E2E 更新後");
assert.equal(await page.inputValue("#f-name_en"), "");
step("update (diff dialog, saved, persisted)");

// 削除（論理削除）→ 一覧から消え、「削除済みを含める」で見える
await page.getByRole("button", { name: "削除", exact: true }).click();
await page.getByRole("button", { name: "論理削除する" }).click();
await page.waitForURL(/\/data\/monster$/);
await page.goto(`${BASE}/data/monster?q=${id}`);
await page.getByText("条件に一致するデータがありません").waitFor();
assert.equal(await page.getByRole("link", { name: id }).count(), 0);
await page.goto(`${BASE}/data/monster?q=${id}&deleted=1`);
await page.getByText("削除済").first().waitFor();
step("delete (soft) + includeDeleted");

// 監査ログ
await page.goto(`${BASE}/audit?table=monster`);
await page.getByText("手入力").first().waitFor();
assert.ok((await page.getByText("手入力").count()) >= 3);
step("audit log");

// ステージング: 候補を登録 → 承認（本番へ反映）/ 却下
const sid = `e2e-s${Date.now().toString(36)}`.slice(0, 10);
async function stage(json) {
  await page.goto(`${BASE}/extract/upload`);
  await page.selectOption("#target-table", "monster");
  await page.fill("#staging-json", JSON.stringify(json));
  await page.getByRole("button", { name: "承認待ちに登録" }).click();
  await page.getByText("承認待ちに登録しました").waitFor();
}
await stage({ monster_id: sid, name: "E2E 承認用" });
await stage({ monster_id: `${sid}x`.slice(0, 10), name: "E2E 却下用" });
await stage({ monster_id: "", name: "" }); // 検証エラー（承認できない）
await page.goto(`${BASE}/staging`);
await page.getByText("検証エラー").first().waitFor();
await page.getByRole("button", { name: "E2E 承認用 を承認" }).click();
await page.getByRole("dialog").getByRole("button", { name: "承認して反映する" }).click();
await page.getByText("1 件を承認（本番へ反映）しました").waitFor();
await page.getByRole("button", { name: "E2E 却下用 を却下" }).click();
await page.getByRole("dialog").getByLabel("却下の理由").fill("E2E で却下");
await page.getByRole("dialog").getByRole("button", { name: "却下する" }).click();
await page.getByText("1 件を却下しました").waitFor();
step("staging approve + reject");

await page.goto(`${BASE}/data/monster?q=${sid}`);
await page.getByRole("link", { name: sid }).first().waitFor();
await page.goto(`${BASE}/staging?status=rejected`);
await page.getByText("理由: E2E で却下").first().waitFor();
await page.goto(`${BASE}/audit?operation=create`);
await page.getByText(/承認 #\d+/).first().waitFor();
step("approved row is in production table; rejected has reason; audit shows approval");

await browser.close();
console.log("E2E OK");
