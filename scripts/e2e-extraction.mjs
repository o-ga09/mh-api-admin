// 抽出まわりの画面操作の確認（Playwright）。Vertex AI はフェイク（MSW の mocks/handlers.ts が、作成したジョブを 待機 → 抽出中 → レビュー待ち と進め、候補を登録する）。
// 事前に、AUTH_SECRET、ALLOWED_SUBS=e2e-owner、NEXT_PUBLIC_API_MOCKING=enabled を環境変数に置いて `npm run dev -- -p 3100` を起動しておく（DB・API・R2 は要らない）。
// 全画面が認証必須なので、AUTH_SECRET で署名した検証用のセッション Cookie を付けて開く（実際の Google ログインは使わない。認証のバイパスは無い）。
// 通す操作: 素材のアップロード（署名付き URL へ PUT）→ 抽出を開始 → ジョブの進行（自動更新）→ 候補の修正の保存 → 承認 / 却下 → ジョブが登録済になる
//          → 失敗したジョブの再実行 → 抽出ジョブ一覧の絞り込み・初期データの表示
import assert from "node:assert/strict";
import { encode } from "next-auth/jwt";
import { chromium } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:3100";
const COOKIE = "authjs.session-token";
const token = await encode({ token: { sub: "e2e-owner", email: "owner@example.com", googleEmailVerified: true }, secret: process.env.AUTH_SECRET, salt: COOKIE, maxAge: 3600 });
const step = (name) => console.log("ok", name);
// MSW のデータはタブのメモリにあり、ページの読み込みし直し（goto）で初期データに戻る。同じ操作の続きは、クライアント遷移（Next.js のルーター）で移動する
const nav = (page, path) => page.evaluate((p) => window.next.router.push(p), path);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
await ctx.addCookies([{ name: COOKIE, value: token, url: BASE }]);
const page = await ctx.newPage();
const png = { name: "rathalos.png", mimeType: "image/png", buffer: Buffer.from("89504e470d0a1a0a", "hex") };

// 1. 初期データ: 一覧は API（モック）の値で、「未接続」の表示はない
await page.goto(`${BASE}/extract/jobs`);
await page.getByRole("link", { name: "monster-select-rathalos.png" }).waitFor();
assert.equal(await page.getByText("未接続").count(), 0);
await page.getByText("モデルの出力を読み取れませんでした").first().waitFor();
step("jobs list is API-backed (no 未接続 badge), failed job shows its reason");

await page.getByRole("link", { name: "失敗", exact: true }).click();
await page.waitForURL(/status=failed/);
await page.getByRole("link", { name: "armor-set-zinogre.jpg" }).waitFor();
await page.getByRole("link", { name: "monster-select-rathalos.png" }).waitFor({ state: "detached" }); // 絞り込みの結果に切り替わるまで待つ
step("status filter");

// 2. アップロード → 抽出を開始
await page.goto(`${BASE}/extract/upload`);
assert.equal(await page.getByRole("button", { name: "抽出を開始" }).isDisabled(), true); // 先にアップロードが要る
await page.setInputFiles('input[type="file"]', png);
await page.selectOption("#target-table", "monster");
await page.getByRole("button", { name: "R2 にアップロード" }).click();
await page.getByText("アップロードしました").waitFor();
await page.fill("#job-note", "火属性の飛竜");
await page.getByRole("button", { name: "抽出を開始" }).click();
const created = page.getByRole("list", { name: "抽出ジョブの作成結果" }).getByRole("link");
await created.waitFor();
const jobId = (await created.innerText()).replace("#", "");
step(`upload -> job #${jobId} created`);

// 3. ジョブの画面: 待機 → 抽出中 → レビュー待ち（自動更新）。候補が 2 件並ぶ
await created.click();
await page.waitForURL(new RegExp(`/extract/jobs/${jobId}$`));
await page.getByRole("heading", { name: new RegExp(`ジョブ #${jobId}`) }).waitFor();
await page.getByText("モックのモンスター 1", { exact: false }).first().waitFor({ timeout: 30_000 });
const cards = page.locator("h3");
assert.equal(await cards.count(), 2);
step("job progressed on its own; 2 candidates appeared");

// 4. 検証エラーのある候補（2 件目: 名前が空）は承認できない → 値を直して「修正を保存」→ 検証 OK → 承認
await page.locator("h3", { hasText: "（名称なし）" }).waitFor();
const nameInputs = page.locator('input[id$="-name"]');
const approveBtns = page.getByRole("button", { name: "承認して反映", exact: true });
// 候補は新しい順に並ぶ。名前が空の候補（検証エラー）を探す
const bad = await nameInputs.evaluateAll((els) => els.findIndex((e) => e.value === ""));
const good = bad === 0 ? 1 : 0;
assert.ok(bad >= 0);
assert.equal(await approveBtns.nth(bad).isDisabled(), true); // 検証エラーの候補は承認できない
await nameInputs.nth(bad).fill("E2E 直したモンスター");
await page.getByText("未保存の修正があります").first().waitFor();
assert.equal(await approveBtns.nth(bad).isDisabled(), true); // 保存するまで承認できない
await page.getByRole("button", { name: "修正を保存" }).nth(bad).click();
await page.getByText("修正を保存しました").waitFor();
await page.getByText("修正済み").first().waitFor();
assert.equal(await approveBtns.nth(bad).isDisabled(), false);
step("edit -> save corrected -> validation re-run -> approve enabled");

// （MSW のデータはタブのメモリにあり、再読み込みで消える。再読み込み後も修正が残ることは、実 API の結合確認 scripts/e2e-api.mjs で見る）

// 修正の取り消し（確認つき）→ 再び検証エラー → もう一度直す
await page.getByRole("button", { name: "修正を取り消す" }).click();
await page.getByRole("dialog").getByRole("button", { name: "取り消す" }).click();
await page.getByText("修正を取り消して、抽出した値に戻しました").waitFor();
assert.equal(await nameInputs.nth(bad).inputValue(), "");
await nameInputs.nth(bad).fill("E2E 直したモンスター");
await page.getByRole("button", { name: "修正を保存" }).nth(bad).click();
await page.getByText("修正を保存しました").waitFor();
step("revert corrected (confirm dialog) and save again");

// 承認（本番へ反映）と却下
await approveBtns.nth(bad).click();
await page.getByRole("dialog").getByRole("button", { name: "承認して反映する" }).click();
await page.getByText("承認して本番に反映しました").waitFor();
await page.getByRole("button", { name: "却下", exact: true }).nth(good).click();
await page.getByRole("dialog").getByLabel("却下の理由").fill("E2E で却下");
await page.getByRole("dialog").getByRole("button", { name: "却下する" }).click();
await page.getByText("却下しました").waitFor();
step("approve (corrected values) + reject");

// 本番テーブル（モック）に、修正後の値で入っている
await nav(page, `/data/monster?q=${encodeURIComponent("E2E 直したモンスター")}`);
await page.getByText("E2E 直したモンスター").first().waitFor();
step("approved row has the corrected values");

// ジョブは全候補がレビュー済みになったので「登録済」
await nav(page, "/extract/jobs?status=registered");
await page.getByRole("link", { name: "rathalos.png" }).waitFor();
step("job is derived as 登録済");

// 5. 失敗 → 再実行（ヒントに fail を含めると、1 回目は失敗するモック）
await page.goto(`${BASE}/extract/upload`);
await page.setInputFiles('input[type="file"]', { ...png, name: "retry.png" });
await page.getByRole("button", { name: "R2 にアップロード" }).click();
await page.getByText("アップロードしました").waitFor();
await page.fill("#job-note", "fail please");
await page.getByRole("button", { name: "抽出を開始" }).click();
const created2 = page.getByRole("list", { name: "抽出ジョブの作成結果" }).getByRole("link");
await created2.waitFor();
const failJobId = (await created2.innerText()).replace("#", "");
await created2.click();
await page.getByText("抽出に失敗しました").waitFor({ timeout: 30_000 });
await page.getByText("Vertex AI のクォータ超過").waitFor();
await page.getByRole("button", { name: `ジョブ #${failJobId} を再実行` }).click();
await page.getByText("モックのモンスター 1", { exact: false }).first().waitFor({ timeout: 30_000 });
step("failed job shows reason; retry re-queues it and it completes");

// 一覧の「再実行」ボタンも同じ（初期データの失敗ジョブ）
await page.goto(`${BASE}/extract/jobs?status=failed`);
await page.getByRole("button", { name: "ジョブ #5 を再実行" }).click();
await page.waitForURL(/status=failed/);
await page.getByRole("link", { name: "armor-set-zinogre.jpg" }).waitFor({ state: "detached", timeout: 15_000 });
step("retry from the jobs list");

// 6. ダッシュボードの「失敗したジョブ」は API の件数（未接続の表示がない）
await page.goto(`${BASE}/`);
await page.getByText("失敗したジョブ").first().waitFor();
assert.equal(await page.getByText("未接続").count(), 0);
step("dashboard shows API-backed job numbers");

await browser.close();
console.log("E2E (extraction, mock) OK");
