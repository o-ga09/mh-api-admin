import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { RecordForm } from "@/components/data/RecordForm";
import { renderWithQuery } from "@/components/test-helpers";
import { mockRouter } from "@/components/test-setup";
import { getTableDef } from "@/lib/domain/schema";
import { RecordView } from "./RecordView";

describe("RecordView", () => {
  test("編集画面を読み込み、変更して差分ダイアログ経由で保存できる", async () => {
    renderWithQuery(<RecordView table="monster" id={1} />);

    await screen.findByRole("heading", { name: "リオレウス" });

    // 未変更で送信するとダイアログを出さず通知する
    fireEvent.click(screen.getByRole("button", { name: "差分を確認して保存" }));
    await screen.findByText("変更はありません。");

    // 別名を変更して差分ダイアログを開き保存する
    const anotherInput = document.getElementById("f-another_name") as HTMLInputElement;
    fireEvent.change(anotherInput, { target: { value: "空の王者" } });
    fireEvent.click(screen.getByRole("button", { name: "差分を確認して保存" }));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("空の王者")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "保存する" }));

    await screen.findByText("変更を保存しました");
  });

  test("削除確認ダイアログから論理削除すると一覧へ戻る", async () => {
    renderWithQuery(<RecordView table="monster" id={2} />);
    await screen.findByRole("heading", { name: "リオレイア" });

    fireEvent.click(screen.getByRole("button", { name: "削除" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "論理削除する" }));

    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith("/data/monster");
    });
  });

  test("新規作成時のクライアント検証と API 422 エラーを項目別に表示する", async () => {
    const def = getTableDef("monster")!;
    renderWithQuery(<RecordForm tableKey="monster" fields={def.fields} initial={{}} mode="create" confirmKey="" deleted={false} />);

    // 必須項目が空の状態で送信するとクライアント検証エラーが出る
    fireEvent.click(screen.getByRole("button", { name: "内容を確認して作成" }));
    await screen.findByText("モンスター IDは必須です");
    expect(screen.getByText("名前は必須です")).toBeTruthy();

    // 既存と同じ monster_id を入力して作成すると 422 が返り項目別エラーになる
    fireEvent.change(document.getElementById("f-monster_id")!, { target: { value: "rathalos" } });
    fireEvent.change(document.getElementById("f-name")!, { target: { value: "重複テスト" } });
    fireEvent.click(screen.getByRole("button", { name: "内容を確認して作成" }));

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "作成する" }));
    await screen.findByText("既に使われている ID です");
  });
});
