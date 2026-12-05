import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { mswServer } from "@/components/test-setup";
import { HealthView } from "./HealthView";

describe("HealthView", () => {
  test("4項目のヘルスカードと Deployment / Pod テーブルを表示する", async () => {
    renderWithQuery(<HealthView />);

    await screen.findByRole("heading", { name: "ヘルス" });
    await screen.findByText("Deployment");
    expect(screen.getByText("Pod")).toBeTruthy();
    expect(screen.getAllByText("正常").length).toBeGreaterThanOrEqual(4);
  });

  test("k8s が未接続のときは代替テキストと警告バナーを表示する", async () => {
    mswServer.use(
      http.get("http://localhost/api/proxy/health", () =>
        HttpResponse.json({
          api: { status: "ok", responseMs: 10, checkedAt: "2026-12-05T00:00:00Z" },
          db: { status: "ok", responseMs: 2, checkedAt: "2026-12-05T00:00:00Z" },
          r2: { status: "unconfigured", responseMs: null, checkedAt: "2026-12-05T00:00:00Z" },
          k8s: { status: "unavailable", responseMs: null, error: "クラスタ外のため取得できません", checkedAt: "2026-12-05T00:00:00Z", namespace: "mh-api", deployments: [], pods: [] },
        }),
      ),
    );

    renderWithQuery(<HealthView />);
    await screen.findByText("Deployment / Pod の一覧を取得していません");
  });
});
