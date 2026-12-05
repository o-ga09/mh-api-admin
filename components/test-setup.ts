import { cleanup } from "@testing-library/react";
import { setupServer } from "msw/node";
import { createElement, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, vi } from "vitest";
import { createHandlers, createMockStore } from "@/mocks/handlers";

export const mockRouter = {
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  prefetch: vi.fn(),
};

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode; [key: string]: unknown }) =>
    createElement("a", { href, ...rest }, children),
}));

// jsdom の <dialog> は showModal/close を実装していないため、open 属性と close イベントを模擬する
if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
}

export const mockStore = createMockStore();
export const mswServer = setupServer(...createHandlers(mockStore, "http://localhost/api/proxy"));

beforeAll(() => {
  mswServer.listen({ onUnhandledFrame: "error" });
});

afterEach(() => {
  cleanup();
  mswServer.resetHandlers();
  Object.assign(mockStore, createMockStore());
  vi.clearAllMocks();
  localStorage.clear();
  document.documentElement.dataset.theme = "light";
});

afterAll(() => {
  mswServer.close();
});
