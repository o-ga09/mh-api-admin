import { screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { mswServer } from "@/components/test-setup";
import { TableListView } from "./TableListView";

describe("TableListView", () => {
  test("モンスター一覧を取得して表示する", async () => {
    renderWithQuery(<TableListView table="monster" q="" includeDeleted={false} filters={{}} page={1} search={{}} />);

    await screen.findByText("リオレウス");
    expect(screen.getByRole("link", { name: "新規作成" }).getAttribute("href")).toBe("/data/monster/new");
    expect(screen.getByText("リオレイア")).toBeTruthy();
  });

  test("検索に一致しない場合は空状態とクリア導線を表示する", async () => {
    renderWithQuery(<TableListView table="monster" q="zzzz" includeDeleted={false} filters={{}} page={1} search={{ q: "zzzz" }} />);

    await screen.findByText("条件に一致するデータがありません");
    expect(screen.getByRole("link", { name: "条件をクリア" }).getAttribute("href")).toBe("/data/monster");
  });

  test("削除済みを含めると削除済バッジが表示される", async () => {
    renderWithQuery(<TableListView table="monster" q="test-dummy" includeDeleted={true} filters={{}} page={1} search={{ q: "test-dummy", deleted: "1" }} />);

    await screen.findByText("テスト用（削除済み）");
    expect(screen.getByText("削除済")).toBeTruthy();
  });

  test("API エラー時は再読み込み可能なエラー表示を出す", async () => {
    mswServer.use(
      http.get("http://localhost/api/proxy/data/monster", () =>
        HttpResponse.json({ error: { code: "internal", message: "db error" } }, { status: 500 }),
      ),
    );

    renderWithQuery(<TableListView table="monster" q="" includeDeleted={false} filters={{}} page={1} search={{}} />);
    await screen.findByRole("button", { name: "再読み込み" });
  });
});
