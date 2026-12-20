import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { mockStore } from "@/components/test-setup";
import type { TableKey } from "@/lib/domain/types";
import { ExtractReaderModal } from "./ExtractReaderModal";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static readonly CLOSED = 2;
  readyState = 1;
  private listeners = new Map<string, ((e: Event) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(name: string, fn: (e: Event) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), fn]);
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
  emit(name: string, data: unknown) {
    for (const fn of this.listeners.get(name) ?? []) fn(new MessageEvent(name, { data: JSON.stringify(data) }));
  }
}

const snapshot = (candidates: { fields: Record<string, unknown>; closed?: boolean; sec?: number | null; bbox?: [number, number, number, number] | null }[], over: Record<string, unknown> = {}) => ({
  status: "extracting",
  attempts: 1,
  progressSec: candidates.at(-1)?.sec ?? null,
  total: 0,
  failureReason: null,
  candidates: candidates.map((c) => ({ closed: false, sec: null, bbox: null, ...c })),
  ...over,
});

function seedStaging(jobId: number, resource: TableKey, payloads: Record<string, unknown>[]) {
  payloads.forEach((payload, i) => {
    mockStore.staging.unshift({
      id: 9000 + i,
      jobId: String(jobId),
      mediaId: 1,
      resource,
      operation: "create",
      targetId: null,
      extracted: payload,
      corrected: null,
      payload,
      validationErrors: [],
      status: "pending",
      rejectReason: null,
      reviewedBy: null,
      reviewedAt: null,
      appliedId: null,
      createdAt: "2026-12-20T00:00:00Z",
    });
  });
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test", revokeObjectURL: () => {} }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ExtractReaderModal", () => {
  test("ファイル投入だけで種別を自動判定し、解析中の割り込み編集・除外・承認待ち保存ができる", async () => {
    renderWithQuery(<ExtractReaderModal open onClose={vi.fn()} fallbackResource="monster" />);
    expect(screen.getByText("動画・画像をドロップ、または選択")).toBeTruthy();

    // ファイル名に weapon を含む画像 → 自動判定で weapon が選ばれる
    const file = new File([new Uint8Array([137, 80, 78, 71])], "MH_Wilds_weapon.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("読み取る素材ファイルを選択"), { target: { files: [file] } });

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const es = FakeEventSource.instances[0]!;
    const job = mockStore.jobs[0]!;
    expect(job.resource).toBe("weapon");

    const select = screen.getByLabelText("判定されたデータ種別（変更すると再解析）") as HTMLSelectElement;
    expect(select.value).toBe("weapon");

    // 1 件目が届く
    act(() => es.emit("progress", snapshot([{ fields: { weapon_id: "w-1", name: "レッドウィング" }, closed: true, sec: 4.2 }])));
    await screen.findByText("1件を読み取りました");

    // 解析中にカードをクリックして「内容の確認」子モーダルを開いて編集
    fireEvent.click(screen.getByLabelText("レッドウィング を確認・編集"));
    await screen.findByRole("heading", { name: "内容の確認" });
    expect(screen.getByText("1 / 1")).toBeTruthy();

    const nameInput = screen.getByLabelText("名称", { exact: false }) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: "炎剣リオレウス" } });

    // 子モーダルを開いたまま裏で 2 件目が届くと、分母が 1 / 2 に増え、手入力した値は上書きされない
    act(() =>
      es.emit(
        "progress",
        snapshot([
          { fields: { weapon_id: "w-1", name: "上書きされないはず" }, closed: true, sec: 4.2 },
          { fields: { weapon_id: "w-2", name: "煌雷剣レ・ダウ" }, closed: true, sec: 9.5 },
        ]),
      ),
    );
    expect(screen.getByText("1 / 2")).toBeTruthy();
    expect(nameInput.value).toBe("炎剣リオレウス");

    const detailDialog = screen.getByRole("dialog", { name: "内容の確認" });
    fireEvent.click(within(detailDialog).getAllByRole("button", { name: "閉じる" }).at(-1)!);

    // 2 件目を除外する
    fireEvent.click(screen.getByRole("button", { name: "煌雷剣レ・ダウ を除外" }));
    expect(screen.getByText("1件を読み取りました")).toBeTruthy();

    // 抽出完了（ステージング行を用意して done イベントを発火）
    seedStaging(job.id, "weapon", [
      { weapon_id: "w-1", name: "レッドウィング" },
      { weapon_id: "w-2", name: "煌雷剣レ・ダウ" },
    ]);
    act(() => es.emit("done", snapshot([], { status: "extracted", total: 2 })));

    const saveBtn = await screen.findByRole("button", { name: "1件を承認待ちに保存" });
    await waitFor(() => expect((saveBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(saveBtn);

    await screen.findByText("1 件を承認待ちに保存しました");
    const items = mockStore.staging.filter((s) => s.jobId === String(job.id));
    expect(items.some((s) => s.status === "pending" && s.payload.name === "炎剣リオレウス")).toBe(true);
    expect(items.some((s) => s.status === "rejected" && s.rejectReason === "読み取り時に除外")).toBe(true);
  });

  test("全件バリデーション通過時は確認ダイアログ付きで本番一括反映できる（案 B）", async () => {
    renderWithQuery(<ExtractReaderModal open onClose={vi.fn()} fallbackResource="monster" />);

    const file = new File([new Uint8Array([137, 80, 78, 71])], "MH_Wilds_armor.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("読み取る素材ファイルを選択"), { target: { files: [file] } });

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const es = FakeEventSource.instances[0]!;
    const job = mockStore.jobs[0]!;
    expect(job.resource).toBe("armor");

    seedStaging(job.id, "armor", [{ armor_id: "rath-helm-a", name: "レウスヘルムα", slot: "頭", defense: 62 }]);
    act(() => es.emit("progress", snapshot([{ fields: { armor_id: "rath-helm-a", name: "レウスヘルムα", slot: "頭", defense: 62 }, closed: true, sec: 3.1 }])));
    act(() => es.emit("done", snapshot([], { status: "extracted", total: 1 })));

    const approveBtn = await screen.findByRole("button", { name: "1件を承認して本番へ反映" });
    await waitFor(() => expect((approveBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(approveBtn);

    await screen.findByText("本番データベースへ反映しますか？");
    fireEvent.click(screen.getByRole("button", { name: "1件を反映する" }));

    await screen.findByText("1 件を本番データベースへ反映しました");
    await waitFor(() => {
      expect(mockStore.rows.armor.some((r) => r.values.armor_id === "rath-helm-a")).toBe(true);
    });
  });

  test("ヘッダーの種別セレクトを変更すると同じ mediaId で再解析ジョブが作られる", async () => {
    renderWithQuery(<ExtractReaderModal open onClose={vi.fn()} fallbackResource="armor" />);

    const file = new File([new Uint8Array([137, 80, 78, 71])], "MH_Wilds_armor.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("読み取る素材ファイルを選択"), { target: { files: [file] } });

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const firstJob = mockStore.jobs[0]!;
    expect(firstJob.resource).toBe("armor");

    // 誤判定だった想定で weapon に切り替える
    const select = screen.getByLabelText("判定されたデータ種別（変更すると再解析）") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "weapon" } });

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(2));
    const secondJob = mockStore.jobs[0]!;
    expect(secondJob.resource).toBe("weapon");
    expect(secondJob.mediaId).toBe(firstJob.mediaId);
  });

  test("bbox を受信すると ROI 枠が表示され、中止ボタンでジョブ停止＆途中候補が破棄される", async () => {
    renderWithQuery(<ExtractReaderModal open onClose={vi.fn()} fallbackResource="armor" />);

    const file = new File([new Uint8Array([137, 80, 78, 71])], "MH_Wilds_armor.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("読み取る素材ファイルを選択"), { target: { files: [file] } });

    await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
    const es = FakeEventSource.instances[0]!;
    const job = mockStore.jobs[0]!;

    // bbox 付き候補が届くと ROI オーバーレイが表示される
    act(() => es.emit("progress", snapshot([{ fields: { name: "レウスヘルムα" }, closed: true, sec: 4.2, bbox: [80, 560, 920, 950] }])));
    await screen.findByText("1件を読み取りました");
    expect(screen.getByTestId("roi-overlay")).toBeTruthy();

    // 中止ボタンを押すとキャンセル API が呼ばれ、途中候補が破棄される
    fireEvent.click(screen.getByRole("button", { name: "中止" }));
    await screen.findByText(/途中まで読み取った候補は破棄しました/);
    expect(screen.getByText("0件を読み取りました")).toBeTruthy();
    expect(mockStore.jobs.find((j) => j.id === job.id)?.status).toBe("failed");
    expect(mockStore.jobs.find((j) => j.id === job.id)?.failureReason).toBe("操作者により中止されました");
  });
});
