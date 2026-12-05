import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { LoginPanel } from "./LoginPanel";

const noopAction = async () => {};

describe("LoginPanel", () => {
  test("通常表示でタイトルとログインボタンを表示する", () => {
    render(<LoginPanel state={null} action={noopAction} />);
    expect(screen.getByRole("heading", { name: "MH-API Admin" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Google でログイン" })).toBeTruthy();
    expect(screen.queryByText("このアカウントは許可されていません")).toBeNull();
  });

  test("state=denied で許可リスト拒否メッセージを表示する", () => {
    render(<LoginPanel state="denied" action={noopAction} />);
    expect(screen.getByText("このアカウントは許可されていません")).toBeTruthy();
  });

  test("state=failed で認証失敗メッセージを表示する", () => {
    render(<LoginPanel state="failed" action={noopAction} />);
    expect(screen.getByText("ログインできませんでした")).toBeTruthy();
  });
});
