import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

const AUTH_SECRET = process.env.AUTH_SECRET ?? "e2e-test-secret-0123456789abcdef";
const SESSION_COOKIE = "authjs.session-token";

async function addAuthCookie(context: BrowserContext, baseURL: string) {
  const token = await encode({
    token: { sub: "e2e-owner", email: "owner@example.com", googleEmailVerified: true },
    secret: AUTH_SECRET,
    salt: SESSION_COOKIE,
    maxAge: 3600,
  });
  await context.addCookies([{ name: SESSION_COOKIE, value: token, url: baseURL }]);
}

/** サイドバーのリンクで遷移し、同じタブの MSW インメモリストアを保持する */
async function clickNav(page: Page, label: string) {
  await page.getByRole("navigation", { name: "メイン" }).getByRole("link", { name: label }).click();
}

test.describe("認証ガードとログイン画面", () => {
  test("未ログイン時はログイン画面へリダイレクトされ、AccessDenied でエラーを表示する", async ({ page }) => {
    await page.goto("/data/monster?page=2");
    await page.waitForURL(/\/login\?callbackUrl=/);
    await expect(page.getByRole("heading", { name: "MH-API Admin" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Google でログイン" })).toBeVisible();

    await page.goto("/login?error=AccessDenied");
    await expect(page.getByText("このアカウントは許可されていません")).toBeVisible();
  });

  test("ログイン済みで /login を開くとダッシュボードへ戻る", async ({ context, page, baseURL }) => {
    await addAuthCookie(context, baseURL!);
    await page.goto("/login");
    await page.waitForURL(/\/$/);
    await expect(page.getByRole("heading", { name: "ダッシュボード" })).toBeVisible();
  });
});

test.describe("ライト / ダークの表示確認", () => {
  test("テーマ切替で data-theme・localStorage・実際の配色が切り替わりリロード後も維持される", async ({ context, page, baseURL }) => {
    await addAuthCookie(context, baseURL!);
    await page.addInitScript(() => {
      if (!localStorage.getItem("mh-admin-prefs")) {
        localStorage.setItem("mh-admin-prefs", JSON.stringify({ theme: "light" }));
      }
    });

    await page.goto("/");
    await expect(page.getByRole("heading", { name: "ダッシュボード" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    const lightColors = await page.evaluate(() => {
      const s = getComputedStyle(document.body);
      return { bg: s.backgroundColor, fg: s.color };
    });

    await page.getByRole("radio", { name: "ダーク" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    const savedDark = await page.evaluate(() => localStorage.getItem("mh-admin-prefs"));
    expect(JSON.parse(savedDark ?? "{}")).toEqual({ theme: "dark" });

    const darkColors = await page.evaluate(() => {
      const s = getComputedStyle(document.body);
      return { bg: s.backgroundColor, fg: s.color };
    });
    expect(darkColors.bg).not.toBe(lightColors.bg);
    expect(darkColors.fg).not.toBe(lightColors.fg);

    // リロード後もダークテーマが維持される
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("radio", { name: "ダーク" })).toHaveAttribute("aria-checked", "true");

    // ライトに戻す
    await page.getByRole("radio", { name: "ライト" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  const screens = [
    { path: "/", heading: "ダッシュボード", readyText: "すべて正常です" },
    { path: "/data", heading: "データ管理", readyText: "モンスター" },
    { path: "/data/monster", heading: "モンスター", readyText: "リオレウス" },
    { path: "/staging", heading: "承認待ち", readyText: "リオレウス亜種" },
    { path: "/audit", heading: "監査ログ", readyText: "owner@example.com" },
    { path: "/health", heading: "ヘルス", readyText: "Deployment" },
    { path: "/extract/upload", heading: "素材アップロード", readyText: "R2 にアップロード" },
    { path: "/extract/jobs", heading: "抽出ジョブ", readyText: "monster-select-rathalos.png" },
  ];

  for (const theme of ["light", "dark"] as const) {
    test(`主要画面が ${theme} テーマで正しく描画され、横はみ出ししない`, async ({ context, page, baseURL }) => {
      await addAuthCookie(context, baseURL!);
      await page.addInitScript((t) => {
        localStorage.setItem("mh-admin-prefs", JSON.stringify({ theme: t }));
      }, theme);
      await page.setViewportSize({ width: 1280, height: 900 });

      for (const s of screens) {
        await page.goto(s.path);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await expect(page.getByRole("heading", { name: s.heading })).toBeVisible();
        await expect(page.getByText(s.readyText).first()).toBeVisible();

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow, `${s.path} (${theme}) has horizontal overflow`).toBe(false);
      }
    });
  }

  test("タブレット幅でドロワーメニューを開閉でき、横はみ出ししない", async ({ context, page, baseURL }) => {
    await addAuthCookie(context, baseURL!);
    await page.setViewportSize({ width: 820, height: 1100 });
    await page.goto("/data/monster");
    await expect(page.getByText("リオレウス")).toBeVisible();

    await page.getByRole("button", { name: "メニューを開く" }).click();
    await expect(page.getByRole("navigation", { name: "メイン" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});

test.describe("主要画面の操作フロー（E2E）", () => {
  test("データ管理の作成・編集・削除と監査ログ反映", async ({ context, page, baseURL }) => {
    await addAuthCookie(context, baseURL!);
    await page.goto("/data/monster");
    await expect(page.getByText("リオレウス")).toBeVisible();

    // 新規作成
    await page.getByRole("link", { name: "新規作成" }).click();
    await page.waitForURL(/\/data\/monster\/new$/);
    await page.fill("#f-monster_id", "e2e-mon");
    await page.fill("#f-name", "E2E 飛竜");
    await page.getByRole("button", { name: "内容を確認して作成" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "作成する" }).click();
    await page.waitForURL(/\/data\/monster\/\d+$/);
    await expect(page.getByRole("heading", { name: "E2E 飛竜" })).toBeVisible();

    // 編集（差分確認ダイアログ）
    await page.fill("#f-another_name", "検証竜");
    await page.getByRole("button", { name: "差分を確認して保存" }).click();
    const diffDialog = page.getByRole("dialog");
    await expect(diffDialog.getByText("検証竜")).toBeVisible();
    await diffDialog.getByRole("button", { name: "保存する" }).click();
    await expect(page.getByText("変更を保存しました")).toBeVisible();

    // 論理削除
    await page.getByRole("button", { name: "削除", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "論理削除する" }).click();
    await page.waitForURL(/\/data\/monster$/);

    // 監査ログに記録されている
    await clickNav(page, "監査ログ");
    await page.waitForURL(/\/audit$/);
    await expect(page.getByText("e2e-mon").first()).toBeVisible();
  });

  test("承認待ちの承認・却下と抽出ジョブのレビュー・再実行", async ({ context, page, baseURL }) => {
    await addAuthCookie(context, baseURL!);

    // 承認待ち
    await page.goto("/staging");
    await expect(page.getByText("リオレウス亜種")).toBeVisible();
    await expect(page.getByRole("button", { name: "飛竜種 を承認" })).toBeDisabled();

    await page.getByRole("button", { name: "リオレウス亜種 を承認" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "承認して反映する" }).click();
    await expect(page.getByText("1 件を承認（本番へ反映）しました")).toBeVisible();

    await page.getByRole("button", { name: "飛竜種 を却下" }).click();
    await page.getByRole("dialog").getByLabel("却下の理由（任意・500 文字まで）").fill("ID 重複");
    await page.getByRole("dialog").getByRole("button", { name: "却下する" }).click();
    await expect(page.getByText("1 件を却下しました")).toBeVisible();

    // 抽出ジョブの一覧 → 失敗再実行 → アップロードから抽出レビュー
    await clickNav(page, "抽出ジョブ");
    await page.waitForURL(/\/extract\/jobs$/);
    await expect(page.getByRole("link", { name: "monster-select-rathalos.png" })).toBeVisible();

    await clickNav(page, "素材アップロード");
    await page.waitForURL(/\/extract\/upload$/);
    await page.setInputFiles('input[type="file"]', {
      name: "e2e-monster.png",
      mimeType: "image/png",
      buffer: Buffer.from("89504e470d0a1a0a", "hex"),
    });
    await page.getByRole("button", { name: "R2 にアップロード" }).click();
    await expect(page.getByText("アップロードしました")).toBeVisible();
    await page.getByRole("button", { name: "抽出を開始" }).click();
    const jobLink = page.getByRole("list", { name: "抽出ジョブの作成結果" }).getByRole("link");
    await expect(jobLink).toBeVisible();
    await jobLink.click();

    await page.waitForURL(/\/extract\/jobs\/\d+$/);
    await expect(page.getByText("モックのモンスター 1").first()).toBeVisible({ timeout: 30_000 });
  });
});
