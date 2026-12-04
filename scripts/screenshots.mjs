// 画面確認用のスクリーンショットを docs/screenshots に出力する。
// 事前に、同じ AUTH_SECRET と ALLOWED_SUBS=screenshot-owner を環境変数に置いて `npm run dev -- -p 3100` を起動しておく。
// 全画面が認証必須のため、ログイン画面以外は、AUTH_SECRET で署名した検証用のセッション Cookie を付けて開く（実際の Google ログインは使わない）。
import { encode } from "next-auth/jwt";
import { chromium } from "playwright";

const BASE = process.env.BASE ?? "http://localhost:3100";
const OUT = new URL("../docs/screenshots/", import.meta.url).pathname;
const browser = await chromium.launch();
const SESSION_COOKIE = "authjs.session-token";
const sessionToken = await encode({
  token: { sub: "screenshot-owner", email: "owner@example.com", googleEmailVerified: true },
  secret: process.env.AUTH_SECRET,
  salt: SESSION_COOKIE,
  maxAge: 3600,
});

async function shot(name, path, { theme = "light", width = 1440, height = 900, full = false, anon = false, act } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
  if (!anon) await ctx.addCookies([{ name: SESSION_COOKIE, value: sessionToken, url: BASE }]);
  await ctx.addInitScript((t) => localStorage.setItem("mh-admin-prefs", JSON.stringify({ theme: t })), theme);
  const page = await ctx.newPage();
  await page.goto(BASE + path, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  if (act) await act(page);
  await page.screenshot({ path: `${OUT}${name}.png`, fullPage: full });
  await ctx.close();
  console.log("ok", name);
}

// ライト/ダーク × 主要 3 画面
for (const theme of ["light", "dark"]) {
  await shot(`${theme}-dashboard`, "/", { theme });
  await shot(`${theme}-data-monster`, "/data/monster", { theme });
  await shot(`${theme}-staging`, "/staging", { theme });
}

// その他の画面（ライト）
await shot("login", "/login", { anon: true });
await shot("login-denied", "/login?error=AccessDenied", { anon: true });
await shot("health", "/health", { full: true });
await shot("data-index", "/data");
await shot("data-edit-monster", "/data/monster/1", { full: true });
await shot("data-edit-diff-dialog", "/data/monster/1", {
  act: async (p) => {
    await p.fill("#f-another_name", "空の王者");
    await p.getByRole("button", { name: "差分を確認して保存" }).click();
    await p.waitForTimeout(400);
  },
});
await shot("data-delete-dialog", "/data/monster/2", {
  act: async (p) => {
    await p.getByRole("button", { name: "削除", exact: true }).click();
    await p.waitForTimeout(400);
  },
});
await shot("data-edit-validation", "/data/monster/new", {
  act: async (p) => {
    await p.getByRole("button", { name: "内容を確認して作成" }).click();
    await p.waitForTimeout(200);
  },
});
await shot("extract-upload", "/extract/upload");
await shot("extract-jobs", "/extract/jobs");
await shot("extract-review", "/extract/jobs/job-0412", { full: true });
await shot("staging-approve-dialog", "/staging", {
  act: async (p) => {
    await p.getByRole("button", { name: "リオレウス亜種 を承認" }).click();
    await p.waitForTimeout(400);
  },
});
await shot("state-empty", "/data/monster?state=empty");
await shot("state-no-match", "/data/monster?q=zzzz");
await shot("state-error", "/data/monster?state=error");
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(BASE + "/data/monster?state=loading", { waitUntil: "commit" });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}state-loading.png` });
  await ctx.close();
}
// タブレット幅
await shot("tablet-dashboard", "/", { width: 820, height: 1100 });
await shot("tablet-menu-open", "/data/monster", {
  width: 820,
  height: 1100,
  act: async (p) => {
    await p.getByRole("button", { name: "メニューを開く" }).click();
    await p.waitForTimeout(400);
  },
});
await browser.close();
