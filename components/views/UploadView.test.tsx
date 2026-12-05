import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { UploadView } from "./UploadView";

describe("UploadView", () => {
  test("アップロード前は抽出ボタンが無効で、手動登録 JSON 不正時はエラーになる", async () => {
    renderWithQuery(<UploadView />);

    await screen.findByRole("heading", { name: "素材アップロード" });
    const startBtn = screen.getByRole("button", { name: "抽出を開始" }) as HTMLButtonElement;
    expect(startBtn.disabled).toBe(true);

    // 手動登録の JSON 不正エラーを表示する
    const textarea = document.getElementById("staging-json") as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "{invalid json" } });
    fireEvent.click(screen.getByRole("button", { name: "承認待ちに登録" }));
    await screen.findByText("JSON として読み取れません。");

    // 正常な JSON を手動登録する
    fireEvent.change(textarea, { target: { value: '{"monster_id":"m-test","name":"テスト竜"}' } });
    fireEvent.click(screen.getByRole("button", { name: "承認待ちに登録" }));
    await screen.findByText(/承認待ちに登録しました/);
  });
});
