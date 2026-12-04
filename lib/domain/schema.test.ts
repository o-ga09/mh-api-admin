import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TABLES } from "./schema.ts";
import { getTableRows } from "../../mocks/db.ts";

// 画面の項目定義（schema.ts）が API の定義（Go の internal/model/definitions.go）と食い違っていないか検査する。
// Go のソースを読むので、definitions.go の書式を変えたらここも直す（検査が 0 件になったら失敗する）。

type GoField = { name: string; kind: "string" | "int"; maxLen?: number; required: boolean };
const src = readFileSync(new URL("../../internal/model/definitions.go", import.meta.url), "utf8");

function parseGo(): Map<string, GoField[]> {
  const out = new Map<string, GoField[]>();
  let cur: GoField[] | null = null;
  for (const line of src.split("\n")) {
    const res = line.match(/Name: "([a-z_]+)", Table: /);
    if (res) {
      cur = [];
      out.set(res[1], cur);
      continue;
    }
    if (!cur) continue;
    const required = /\.req\(\)/.test(line);
    let m = line.match(/^\s*s\("([a-z_0-9]+)", "[a-z_0-9]+", "[^"]*", (\d+)\)/);
    if (m) cur.push({ name: m[1], kind: "string", maxLen: Number(m[2]), required });
    else if ((m = line.match(/^\s*(?:min1\()?i\("([a-z_0-9]+)", "[a-z_0-9]+", "[^"]*"\)/))) cur.push({ name: m[1], kind: "int", required });
    else if ((m = line.match(/^\s*monsterRef\((true|false)\),/))) cur.push({ name: "monster_id", kind: "string", maxLen: 10, required: m[1] === "true" });
  }
  return out;
}

const go = parseGo();

test("the Go definitions were parsed (15 resources)", () => {
  assert.equal(go.size, 15);
  assert.ok([...go.values()].every((f) => f.length > 0));
});

test("every table in the UI exists in the API, and vice versa", () => {
  assert.deepEqual(TABLES.map((t) => t.key).sort(), [...go.keys()].sort());
});

for (const t of TABLES) {
  test(`${t.key}: field names, types, required and max length match the API`, () => {
    const api = go.get(t.key)!;
    assert.deepEqual(t.fields.map((f) => f.key).sort(), api.map((f) => f.name).sort());
    for (const f of t.fields) {
      const a = api.find((x) => x.name === f.key)!;
      assert.equal(f.type === "number" ? "int" : "string", a.kind, `${f.key} の型`);
      assert.equal(Boolean(f.required), a.required, `${f.key} の必須`);
      if (a.kind === "string") assert.equal(f.maxLength, a.maxLen, `${f.key} の最大長`);
    }
  });

  test(`${t.key}: business id, name field and relations point to existing fields`, () => {
    const keys = t.fields.map((f) => f.key);
    if (t.businessIdKey) assert.ok(keys.includes(t.businessIdKey));
    assert.ok(keys.includes(t.nameKey));
    for (const r of t.relations ?? []) {
      const child = TABLES.find((x) => x.key === r.table)!;
      assert.ok(child.fields.some((f) => f.key === r.fk), `${r.table}.${r.fk}`);
    }
  });

  test(`${t.key}: mock rows only use API field names, with values of the API's types`, () => {
    for (const row of getTableRows(t.key)) {
      for (const [k, v] of Object.entries(row.values)) {
        const f = t.fields.find((x) => x.key === k);
        assert.ok(f, `${t.key}.${k} は API にない項目`);
        if (v === null) continue;
        assert.equal(typeof v, f.type === "number" ? "number" : "string", `${t.key}.${k}`);
      }
    }
  });
}
