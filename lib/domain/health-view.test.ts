import assert from "node:assert/strict";
import { test } from "node:test";
import type { HealthDto } from "../api/schemas.ts";
import { isNotChecked, toHealthDetail } from "./health-view.ts";

const dep = (name: string, desired: number, ready: number, status: "ok" | "error", note?: string) => ({ name, desired, ready, status, note });
const T = "2026-12-05T00:00:00Z";
const ok = { status: "ok" as const, responseMs: 12, checkedAt: T, error: null };

function dto(over: Partial<HealthDto> = {}): HealthDto {
  return {
    api: ok,
    db: ok,
    r2: ok,
    k8s: { ...ok, namespace: "mh-api", deployments: [dep("mh-api", 2, 2, "ok")], pods: [] },
    ...over,
  };
}

test("すべて正常なら 4 項目が ok で、実行基盤の一覧を持つ", () => {
  const d = toHealthDetail(dto());
  assert.deepEqual(d.checks.map((c) => [c.key, c.status]), [["api", "ok"], ["db", "ok"], ["r2", "ok"], ["k8s", "ok"]]);
  assert.equal(d.checks[3].summary, "1 件の Deployment がすべて稼働中");
  assert.equal(d.cluster?.deployments.length, 1);
});

test("R2 が未設定なら「未設定」と示し、応答時間は持たない", () => {
  const d = toHealthDetail(dto({ r2: { status: "unconfigured", responseMs: null, checkedAt: T, error: "R2 の接続情報が未設定です" } }));
  const r2 = d.checks[2];
  assert.equal(r2.status, "unconfigured");
  assert.equal(r2.summary, "未設定");
  assert.equal(r2.responseMs, null);
  assert.ok(isNotChecked(r2.status));
});

test("クラスタ外なら実行基盤は「未接続」で、Deployment / Pod の一覧は作らない", () => {
  const d = toHealthDetail(dto({ k8s: { status: "unavailable", responseMs: null, checkedAt: T, error: "クラスタ外", namespace: "mh-api", deployments: [], pods: [] } }));
  assert.equal(d.checks[3].summary, "未接続");
  assert.equal(d.cluster, null);
});

test("異常な Deployment があれば件数を要約し、一覧も残す", () => {
  const d = toHealthDetail(
    dto({
      k8s: {
        status: "error",
        responseMs: 30,
        checkedAt: T,
        error: "異常な Deployment: mh-agent",
        namespace: "mh-api",
        deployments: [
          dep("mh-api", 2, 2, "ok"),
          dep("mh-agent", 1, 0, "error", "Ready な Pod が 0 / 1 です"),
        ],
        pods: [],
      },
    }),
  );
  assert.equal(d.checks[3].status, "error");
  assert.equal(d.checks[3].summary, "2 件中 1 件の Deployment が異常");
  assert.equal(d.cluster?.deployments[1].note, "Ready な Pod が 0 / 1 です");
});

test("Kubernetes API の取得失敗（一覧なし）は異常で、一覧は持たない", () => {
  const d = toHealthDetail(dto({ k8s: { status: "error", responseMs: null, checkedAt: T, error: "HTTP 403", namespace: "mh-api", deployments: [], pods: [] } }));
  assert.equal(d.checks[3].summary, "取得できませんでした");
  assert.equal(d.checks[3].error, "HTTP 403");
  assert.equal(d.cluster, null);
});
