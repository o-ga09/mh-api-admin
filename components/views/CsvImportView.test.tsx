import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { CsvImportView } from "./CsvImportView";

function csvFile(text: string) {
  return new File([text], "skill.csv", { type: "text/csv" });
}

describe("CsvImportView", () => {
  test("ファイルを選ぶまで登録できず、登録すると結果と一括承認が出る", async () => {
    renderWithQuery(<CsvImportView />);
    await screen.findByRole("heading", { name: "CSV 取り込み" });
    const submit = screen.getByRole("button", { name: "承認待ちに登録" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    const input = screen.getByLabelText("CSV ファイル") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [csvFile("skill_id,name,description\ncsv-t1,テスト攻撃,説明\ncsv-t2,テスト防御,説明\n")] } });
    await waitFor(() => expect((screen.getByRole("button", { name: "承認待ちに登録" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "承認待ちに登録" }));

    await screen.findByText("2 行のうち 2 件を承認待ちに登録しました。");

    // 確認ダイアログを挟んでから、本番へ反映する
    fireEvent.click(screen.getByRole("button", { name: "このジョブをすべて承認" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "すべて承認" }));
    await screen.findByText(/承認 2 件。/);
    expect((screen.getByRole("button", { name: "このジョブをすべて承認" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("形式の誤りは、1 件も登録されないことと理由を表示する", async () => {
    renderWithQuery(<CsvImportView />);
    await screen.findByRole("heading", { name: "CSV 取り込み" });
    fireEvent.change(screen.getByLabelText("CSV ファイル"), { target: { files: [csvFile("skill_id,nope\nx,y\n")] } });
    await waitFor(() => expect((screen.getByRole("button", { name: "承認待ちに登録" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "承認待ちに登録" }));
    await screen.findByText("登録できませんでした（1 件も登録していません）");
    expect(screen.getByRole("alert").textContent).toContain("nope");
  });

  test("承認できない候補は、失敗として一覧に出て承認待ちに残る", async () => {
    renderWithQuery(<CsvImportView />);
    await screen.findByRole("heading", { name: "CSV 取り込み" });
    fireEvent.change(screen.getByLabelText("CSV ファイル"), { target: { files: [csvFile("skill_id,name,description\ncsv-ok,正常,説明\ncsv-ng,,説明\n")] } });
    await waitFor(() => expect((screen.getByRole("button", { name: "承認待ちに登録" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "承認待ちに登録" }));
    await screen.findByText("2 行のうち 2 件を承認待ちに登録しました。");
    fireEvent.click(screen.getByRole("button", { name: "このジョブをすべて承認" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "すべて承認" }));
    await screen.findByText(/承認 1 件、承認できなかった候補 1 件/);
    const failures = screen.getByRole("list", { name: "承認できなかった候補" });
    expect(within(failures).getAllByRole("listitem")).toHaveLength(1);
  });

  test("データ種別を変えると、選んだファイルの表示と登録対象をリセットする", async () => {
    renderWithQuery(<CsvImportView />);
    await screen.findByRole("heading", { name: "CSV 取り込み" });
    fireEvent.change(screen.getByLabelText("CSV ファイル"), { target: { files: [csvFile("skill_id,name\ns1,a\n")] } });
    await screen.findByRole("list", { name: "選択したファイル" });
    fireEvent.change(screen.getByLabelText("データ種別"), { target: { value: "item" } });
    expect(screen.queryByRole("list", { name: "選択したファイル" })).toBeNull();
    expect((screen.getByRole("button", { name: "承認待ちに登録" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("CSV 以外のファイルは受け付けない", async () => {
    renderWithQuery(<CsvImportView />);
    await screen.findByRole("heading", { name: "CSV 取り込み" });
    fireEvent.change(screen.getByLabelText("CSV ファイル"), { target: { files: [new File(["x"], "photo.png", { type: "image/png" })] } });
    expect(screen.queryByRole("list", { name: "選択したファイル" })).toBeNull();
  });
});
