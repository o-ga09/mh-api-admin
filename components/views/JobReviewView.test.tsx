import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { JobReviewView } from "./JobReviewView";

describe("JobReviewView", () => {
  test("ジョブ #7 の候補を表示し、不備候補を修正して保存・承認できる", async () => {
    renderWithQuery(<JobReviewView jobId="7" />);

    await screen.findByRole("heading", { name: "抽出結果レビュー ジョブ #7" });
    await screen.findByText("リオレウス亜種");

    // 候補 #102 は必須エラーがあるため承認ボタンが無効
    const nameInput = document.getElementById("102-name") as HTMLInputElement;
    const idInput = document.getElementById("102-monster_id") as HTMLInputElement;
    expect(nameInput).toBeTruthy();

    fireEvent.change(idInput, { target: { value: "r-azure" } });
    fireEvent.change(nameInput, { target: { value: "リオレウス蒼" } });

    const saveButtons = screen.getAllByRole("button", { name: "修正を保存" });
    const enabledSave = saveButtons.find((b) => !(b as HTMLButtonElement).disabled)!;
    fireEvent.click(enabledSave);

    await screen.findByText("修正を保存しました。検証をやり直した結果を表示しています。");
    expect(screen.getByText("修正済み")).toBeTruthy();

    // 修正保存後は承認できる
    const approveBtns = screen.getAllByRole("button", { name: "承認して反映" });
    fireEvent.click(approveBtns[1]!);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "承認して反映する" }));
    await screen.findByText("承認して本番に反映しました");
  });
});
