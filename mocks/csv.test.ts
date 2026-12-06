import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { parseCsv } from "./csv.ts";

describe("parseCsv", () => {
  test("ヘッダとデータ行、空セル", () => {
    assert.deepEqual(parseCsv("a,b,c\n1,,3\n"), [["a", "b", "c"], ["1", "", "3"]]);
  });
  test("引用符・カンマ・セル内の改行", () => {
    assert.deepEqual(parseCsv('a,b\n"x,""y""\nz",2\n'), [["a", "b"], ['x,"y"\nz', "2"]]);
  });
  test("BOM と CRLF、末尾の改行なし", () => {
    assert.deepEqual(parseCsv("﻿a,b\r\n1,2"), [["a", "b"], ["1", "2"]]);
  });
  test("空行は無視する", () => {
    assert.deepEqual(parseCsv("a\n\n1\n"), [["a"], ["1"]]);
  });
});
