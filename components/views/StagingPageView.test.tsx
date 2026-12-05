import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { StagingPageView } from "./StagingPageView";

describe("StagingPageView", () => {
  test("承認待ち一覧で検証エラー候補は承認できず、正常候補は承認・却下できる", async () => {
    renderWithQuery(<StagingPageView status="pending" page={1} />);

    await screen.findByText("リオレウス亜種");

    // 検証エラーのある候補は承認ボタンが無効化される
    const badApprove = screen.getByRole("button", { name: "飛竜種 を承認" }) as HTMLButtonElement;
    expect(badApprove.disabled).toBe(true);
    expect(screen.getAllByText("検証エラー").length).toBeGreaterThanOrEqual(1);

    // 正常候補を承認する
    fireEvent.click(screen.getByRole("button", { name: "リオレウス亜種 を承認" }));
    const approveDialog = screen.getByRole("dialog");
    fireEvent.click(within(approveDialog).getByRole("button", { name: "承認して反映する" }));
    await screen.findByText("1 件を承認（本番へ反映）しました");

    // 別候補を理由付きで却下する
    fireEvent.click(screen.getByRole("button", { name: "飛竜種 を却下" }));
    const rejectDialog = screen.getByRole("dialog");
    fireEvent.change(within(rejectDialog).getByLabelText("却下の理由（任意・500 文字まで）"), { target: { value: "重複データ" } });
    fireEvent.click(within(rejectDialog).getByRole("button", { name: "却下する" }));
    await screen.findByText("1 件を却下しました");
  });
});
