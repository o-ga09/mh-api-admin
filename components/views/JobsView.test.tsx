import { fireEvent, screen, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { describe, expect, test } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { mswServer } from "@/components/test-setup";
import { JobsView } from "./JobsView";

describe("JobsView", () => {
  test("抽出ジョブ一覧を表示し、失敗ジョブを再実行できる", async () => {
    renderWithQuery(<JobsView status="all" page={1} />);

    await screen.findByText("monster-select-rathalos.png");
    expect(screen.getByText(/モデルの出力を読み取れませんでした/)).toBeTruthy();

    const retryBtn = screen.getByRole("button", { name: "ジョブ #5 を再実行" });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "ジョブ #5 を再実行" })).toBeNull();
    });
  });

  test("該当ジョブがない場合は空表示になる", async () => {
    mswServer.use(
      http.get("http://localhost/api/proxy/extraction/jobs", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 20 }),
      ),
    );

    renderWithQuery(<JobsView status="failed" page={1} />);
    await screen.findByText("失敗のジョブはありません");
  });
});
