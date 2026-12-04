import { setupWorker } from "msw/browser";
import { createHandlers } from "./handlers.ts";

// ブラウザの Service Worker（public/mockServiceWorker.js）で API の呼び出しを横取りする。NEXT_PUBLIC_API_MOCKING=enabled のときだけ使う（components/providers/MockProvider.tsx）。
export const worker = setupWorker(...createHandlers());
