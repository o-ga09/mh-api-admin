import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

// OpenAPI（docs/api/openapi.yaml）のパス × メソッドと、実装のファイル配置が過不足なく一致すること。
//   /api/admin/**（Go）: app/api/admin/**/route.go の `func GET(` など
//   /api/proxy/**（中継）: app/api/proxy/**/route.ts の `export ... GET`
// ファイルルーティングに任せているので、置き忘れ・catch-all（[...x]）の再導入はここで検出する。

const root = path.resolve(import.meta.dirname, "../..");
const METHODS = ["GET", "POST", "PUT", "DELETE"];

function openapiEndpoints(): Set<string> {
  const out = new Set<string>();
  let current = "";
  for (const line of fs.readFileSync(path.join(root, "docs/api/openapi.yaml"), "utf8").split("\n")) {
    const p = /^ {2}(\/api\/admin\/\S+?):\s*$/.exec(line);
    if (p) current = p[1].replace(/\{(\w+)\}/g, "[$1]").slice("/api/admin".length);
    const m = /^ {4}(get|post|put|delete):\s*$/.exec(line);
    if (m && current) out.add(`${m[1].toUpperCase()} ${current}`);
  }
  return out;
}

function routeFileEndpoints(dir: string, file: string, exportPattern: (method: string) => RegExp): Set<string> {
  const out = new Set<string>();
  const base = path.join(root, dir);
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else {
        const rel = "/" + path.relative(base, path.dirname(full)).split(path.sep).filter(Boolean).join("/");
        assert.ok(e.name === file && !rel.includes("..."), `${path.relative(root, full)}: only ${file} under static or [param] directories is allowed`);
        const src = fs.readFileSync(full, "utf8");
        for (const method of METHODS) if (exportPattern(method).test(src)) out.add(`${method} ${rel === "/" ? "" : rel}`);
      }
    }
  };
  walk(base);
  return out;
}

const sorted = (s: Set<string>) => [...s].sort();

test("app/api/admin の route.go が OpenAPI のエンドポイントと一致する", () => {
  const got = routeFileEndpoints("app/api/admin", "route.go", (m) => new RegExp(`^func ${m}\\(`, "m"));
  assert.deepEqual(sorted(got), sorted(openapiEndpoints()));
});

test("app/api/proxy の route.ts が OpenAPI のエンドポイントと一致する", () => {
  const got = routeFileEndpoints("app/api/proxy", "route.ts", (m) => new RegExp(`^export (?:async function|const) ${m}\\b`, "m"));
  assert.deepEqual(sorted(got), sorted(openapiEndpoints()));
});

test("OpenAPI のエンドポイントを読み取れている", () => {
  assert.equal(openapiEndpoints().size, 24);
});
