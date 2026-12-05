import { screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { AuditView } from "./AuditView";

describe("AuditView", () => {
  test("監査ログの一覧と操作バッジ・経路を表示する", async () => {
    renderWithQuery(<AuditView table="" actor="" page={1} />);

    await screen.findByRole("heading", { name: "監査ログ" });
    await screen.findAllByText("手入力");
    expect(screen.getAllByText("owner@example.com").length).toBeGreaterThanOrEqual(1);
  });

  test("条件に一致する記録がない場合は空状態とクリア導線を表示する", async () => {
    renderWithQuery(<AuditView table="monster" actor="nobody@example.com" page={1} />);

    await screen.findByText("条件に一致する記録がありません");
    expect(screen.getByRole("link", { name: "条件をクリア" }).getAttribute("href")).toBe("/audit");
  });
});
