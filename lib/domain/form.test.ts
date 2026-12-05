import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCorrected, changedKeys, payloadText, toFieldValue, toPayload, toText, validate } from "./form.ts";
import { getTableDef } from "./schema.ts";

const monster = getTableDef("monster")!.fields;
const armor = getTableDef("armor")!.fields;
const ranking = getTableDef("ranking")!.fields;
const skillLevel = getTableDef("skill_level")!.fields;

test("validate: required, max length (counted in characters), integer, minimum, digits", () => {
  assert.deepEqual(Object.keys(validate(monster, { monster_id: " ", name: "" })).sort(), ["monster_id", "name"]);
  assert.ok(validate(monster, { monster_id: "x".repeat(11), name: "a" }).monster_id.includes("10 文字以内"));
  assert.deepEqual(validate(monster, { monster_id: "𠮷".repeat(10), name: "a" }), {}); // サロゲートペアも 1 文字
  assert.equal(validate(armor, { armor_id: "a", name: "n", defense: "1.5" }).defense, "整数で入力してください");
  assert.equal(validate(armor, { armor_id: "a", name: "n", defense: "-3" }).defense, undefined);
  assert.equal(validate(skillLevel, { skill_level_id: "s", skill_id: "s", level: "0", description: "d" }).level, "1 以上で入力してください");
  assert.equal(validate(ranking, { monster_id: "m", ranking: "1位", vote_year: "2024" }).ranking, "数字のみで入力してください");
});

test("toPayload (create): only filled fields; integers as numbers", () => {
  assert.deepEqual(toPayload(monster, { monster_id: "m1", name: "リオ", name_en: "", element: "火" }, {}, "create"), { monster_id: "m1", name: "リオ", element: "火" });
  assert.deepEqual(toPayload(armor, { armor_id: "a1", name: "n", defense: "60", fire_resistance: "-1" }, {}, "create"), { armor_id: "a1", name: "n", defense: 60, fire_resistance: -1 });
});

test("toPayload (edit): only changed fields; clearing an optional field sends null", () => {
  const baseline = { monster_id: "m1", name: "リオ", name_en: "Rath", element: "火", another_name: null };
  const values = { monster_id: "m1", name: "リオレウス", name_en: "", element: "火", another_name: "" };
  assert.deepEqual(toPayload(monster, values, baseline, "edit"), { name: "リオレウス", name_en: null });
  assert.deepEqual(toPayload(monster, { ...values, name: "リオ", name_en: "Rath" }, baseline, "edit"), {});
});

test("toPayload (edit): integer fields are compared as text and sent as numbers", () => {
  assert.deepEqual(toPayload(armor, { armor_id: "a", name: "n", defense: "70" }, { armor_id: "a", name: "n", defense: 60 }, "edit"), { defense: 70 });
  assert.deepEqual(toPayload(armor, { armor_id: "a", name: "n", defense: "60" }, { armor_id: "a", name: "n", defense: 60 }, "edit"), {});
});

test("toText", () => {
  assert.deepEqual([toText(null), toText(undefined), toText(0), toText("x")], ["", "", "0", "x"]);
});

test("buildCorrected: replaces only edited fields, keeps the rest of the payload (including unknown keys)", () => {
  const payload = { monster_id: "m1", name: "", element: "火", extra: "モデルが出した余分な項目" };
  assert.deepEqual(buildCorrected(monster, payload, { name: "リオレウス" }), { monster_id: "m1", name: "リオレウス", element: "火", extra: "モデルが出した余分な項目" });
  assert.deepEqual(buildCorrected(monster, payload, { element: "" }), { ...payload, element: null }); // 空にした任意項目は null
});

test("toFieldValue: integers become numbers, a non-integer is sent as text so the API can report it", () => {
  assert.equal(toFieldValue({ type: "number" }, "60"), 60);
  assert.equal(toFieldValue({ type: "number" }, "-3"), -3);
  assert.equal(toFieldValue({ type: "number" }, "1.5"), "1.5");
  assert.equal(toFieldValue({ type: "number" }, "abc"), "abc");
  assert.equal(toFieldValue({ type: "number" }, " "), null);
  assert.equal(toFieldValue({ type: "text" }, "60"), "60");
});

test("changedKeys / payloadText: compare against the payload as shown in the input", () => {
  const payload = { monster_id: "m1", name: "リオ", element: null, defense: 60 };
  assert.equal(payloadText(null), "");
  assert.equal(payloadText(60), "60");
  assert.deepEqual(changedKeys(monster, payload, { name: "リオ", element: "" }), []); // 見た目が同じなら変更なし
  assert.deepEqual(changedKeys(monster, payload, { name: "リオレウス", element: "火" }), ["name", "element"]);
  assert.deepEqual(changedKeys(armor, payload, { defense: "60" }), []);
  assert.deepEqual(changedKeys(armor, payload, { defense: "61" }), ["defense"]);
});
