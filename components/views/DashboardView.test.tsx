import { fireEvent, screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { mswServer } from "@/components/test-setup";
import { DashboardView } from "./DashboardView";

describe("DashboardView", () => {
  test("正常時はヘルス概要・直近ジョブ・統計・監査ログを表示する", async () => {
    renderWithQuery(<DashboardView />);

    await screen.findByText("すべて正常です");
    expect(screen.getByRole("heading", { name: "ダッシュボード" })).toBeTruthy();
    expect(screen.getByText("承認待ち")).toBeTruthy();
    expect(screen.getByText("失敗したジョブ")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "直近の抽出ジョブ" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "最近の書き込み" })).toBeTruthy();
  });

  test("未取得項目がある場合は警告バナーを表示する", async () => {
    mswServer.use(
      http.get("http://localhost/api/proxy/health", () =>
        HttpResponse.json({
          api: { status: "ok", responseMs: 12, checkedAt: "2026-12-05T00:00:00Z" },
          db: { status: "ok", responseMs: 3, checkedAt: "2026-12-05T00:00:00Z" },
          r2: { status: "unconfigured", responseMs: null, checkedAt: "2026-12-05T00:00:00Z" },
          k8s: { status: "unavailable", responseMs: null, checkedAt: "2026-12-05T00:00:00Z", namespace: "mh-api", deployments: [], pods: [] },
        }),
      ),
    );

    renderWithQuery(<DashboardView />);
    await screen.findByText("取得していない項目があります");
  });

  test("異常検知時は危険バナーを表示する", async () => {
    mswServer.use(
      http.get("http://localhost/api/proxy/health", () =>
        HttpResponse.json({
          api: { status: "ok", responseMs: 12, checkedAt: "2026-12-05T00:00:00Z" },
          db: { status: "error", responseMs: null, error: "connection refused", checkedAt: "2026-12-05T00:00:00Z" },
          r2: { status: "ok", responseMs: 10, checkedAt: "2026-12-05T00:00:00Z" },
          k8s: { status: "ok", responseMs: 5, checkedAt: "2026-12-05T00:00:00Z", namespace: "mh-api", deployments: [], pods: [] },
        }),
      ),
    );

    renderWithQuery(<DashboardView />);
    await screen.findByText("異常を 1 件検知しています");
  });

  test("ヘルス取得失敗時はエラー表示になり、再試行で回復する", async () => {
    let fail = true;
    mswServer.use(
      http.get("http://localhost/api/proxy/health", () => {
        if (fail) {
          return HttpResponse.json({ error: { code: "internal", message: "boom" } }, { status: 500 });
        }
        return HttpResponse.json({
          api: { status: "ok", responseMs: 12, checkedAt: "2026-12-05T00:00:00Z" },
          db: { status: "ok", responseMs: 3, checkedAt: "2026-12-05T00:00:00Z" },
          r2: { status: "ok", responseMs: 8, checkedAt: "2026-12-05T00:00:00Z" },
          k8s: { status: "ok", responseMs: 5, checkedAt: "2026-12-05T00:00:00Z", namespace: "mh-api", deployments: [], pods: [] },
        });
      }),
    );

    renderWithQuery(<DashboardView />);
    const retryBtn = await screen.findByRole("button", { name: "再読み込み" });
    fail = false;
    fireEvent.click(retryBtn);
    await screen.findByText("すべて正常です");
  });
});
