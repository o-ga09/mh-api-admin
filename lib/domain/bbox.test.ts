import assert from "node:assert/strict";
import { test } from "node:test";
import { cropRect, normalizeBBox, overlayStyle } from "./bbox.ts";

test("normalizeBBox validates range and ordering", () => {
  assert.deepEqual(normalizeBBox([80, 560, 920, 950]), [80, 560, 920, 950]);
  assert.equal(normalizeBBox([900, 100, 100, 200]), null);
  assert.equal(normalizeBBox([-1, 0, 100, 100]), null);
  assert.equal(normalizeBBox([0, 0, 1001, 500]), null);
  assert.equal(normalizeBBox([0, 0, 500]), null);
});

test("cropRect converts normalized bbox to clamped pixel rect with padding", () => {
  const rect = cropRect([100, 500, 900, 1000], 1000, 1000, 0);
  assert.deepEqual(rect, { sx: 500, sy: 100, sw: 500, sh: 800 });

  const padded = cropRect([0, 0, 1000, 1000], 640, 360, 0.05);
  assert.deepEqual(padded, { sx: 0, sy: 0, sw: 640, sh: 360 });
});

test("overlayStyle accounts for object-fit contain letterboxing", () => {
  // 16:10 コンテナ（160x100）に 16:9 映像（160x90）を contain 描画 → 上下 5px ずつ黒帯
  const st = overlayStyle([0, 500, 1000, 1000], 160, 100, 160, 90);
  assert.deepEqual(st, { top: "5.00%", left: "50.00%", width: "50.00%", height: "90.00%" });
});
