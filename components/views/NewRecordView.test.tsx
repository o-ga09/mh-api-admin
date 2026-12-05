import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { renderWithQuery } from "@/components/test-helpers";
import { NewRecordView } from "./NewRecordView";

/** EventSource の代わり。テストから emit でイベントを流す */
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

const snapshot = (candidates: { fields: Record<string, unknown>; closed?: boolean }[], over: Record<string, unknown> = {}) => ({
  status: "extracting", attempts: 1, progressSec: null, total: 0, failureReason: null,
  candidates: candidates.map((c) => ({ closed: false, sec: null, ...c })), ...over,
});

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:test", revokeObjectURL: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

async function startReading() {
  renderWithQuery(<NewRecordView tableKey="monster" />);
  const input = document.querySelector("input[type=file]") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [new File(["x"], "a.png", { type: "image/png" })] } });
  await waitFor(() => expect(FakeEventSource.instances).toHaveLength(1));
  return FakeEventSource.instances[0]!;
}

describe("NewRecordView", () => {
  test("読み取り中、届いた項目からフォームの欄が埋まり、手入力した欄は上書きされない", async () => {
    const es = await startReading();
    expect(es.url).toMatch(/\/api\/proxy\/extraction\/jobs\/\d+\/events$/);

    act(() => es.emit("progress", snapshot([{ fields: { monster_id: "m1" } }])));
    expect((document.getElementById("f-monster_id") as HTMLInputElement).value).toBe("m1");
    // 読み取り中は保存できない
    expect((screen.getByRole("button", { name: "読み取り中は保存できません" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(document.getElementById("f-name") as HTMLInputElement, { target: { value: "手入力" } });
    act(() => es.emit("progress", snapshot([{ fields: { monster_id: "m1", name: "抽出の値" } }])));
    expect((document.getElementById("f-name") as HTMLInputElement).value).toBe("手入力");
  });

  test("候補が増えると「候補 1/N」のタブが増え、切り替えると別の候補の値が出る", async () => {
    const es = await startReading();
    act(() => es.emit("progress", snapshot([{ fields: { monster_id: "m1", name: "一件目" }, closed: true }, { fields: { monster_id: "m2" } }])));
    await screen.findByRole("tab", { name: "候補 2/2" });
    expect((document.getElementById("f-monster_id") as HTMLInputElement).value).toBe("m2");

    fireEvent.click(screen.getByRole("tab", { name: "候補 1/2" }));
    await waitFor(() => expect((document.getElementById("f-name") as HTMLInputElement).value).toBe("一件目"));
  });

  test("失敗のイベントで理由を表示する", async () => {
    const es = await startReading();
    act(() => es.emit("failed", snapshot([], { status: "failed", failureReason: "Vertex AI のクォータ超過です" })));
    await screen.findByText("Vertex AI のクォータ超過です");
  });
});
