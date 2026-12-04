import type { FieldDef, TableDef, TableKey } from "./types.ts";

// 項目名・必須・最大長・型は docs/api/openapi.yaml と Go の internal/model/definitions.go（API 上の名前）に合わせる。
// 食い違いは schema.test.ts が definitions.go を読んで検出する。ラベル・絵文字・関連・選択肢は画面側の定義。

const ELEMENTS = ["火", "水", "雷", "氷", "龍", "毒", "麻痺", "睡眠", "爆破", "なし"] as const;
const SLOTS = ["頭", "胴", "腕", "腰", "脚"] as const;
const ATTACKS = ["斬", "打", "弾"] as const;
const WEAK_ELEMENTS = ["火", "水", "雷", "氷", "龍"] as const;
const BUSINESS_ID_HELP = "業務 ID。一意（作成後は変更できません）";

const name = (label = "名称"): FieldDef => ({ key: "name", label, type: "text", required: true, maxLength: 255, list: true });
const imageUrl: FieldDef = { key: "image_url", label: "画像 URL", type: "text", maxLength: 255, help: "R2 上の画像から選択・アップロード（実装時）" };
const monsterId = (required: boolean, list = false): FieldDef => ({ key: "monster_id", label: "モンスター ID", type: "text", required, maxLength: 10, list, help: "存在するモンスターの業務 ID" });
// 弱点の倍率などは varchar（文字列）で持つ
const weak = (key: string, label: string): FieldDef => ({ key, label, type: "text", maxLength: 255, help: "0〜3" });

export const TABLES: readonly TableDef[] = [
  {
    key: "monster",
    label: "モンスター",
    emoji: "🐉",
    description: "モンスター本体。弱点・種族・フィールドなどの親",
    businessIdKey: "monster_id",
    nameKey: "name",
    primary: true,
    fields: [
      { key: "monster_id", label: "モンスター ID", type: "text", required: true, maxLength: 10, list: true, help: "業務 ID。一意（作成後は変更できません）" },
      name("名前"),
      { key: "name_en", label: "名前（英語）", type: "text", maxLength: 255, list: true },
      { key: "another_name", label: "別名", type: "text", maxLength: 255 },
      { key: "element", label: "属性", type: "select", options: ELEMENTS, maxLength: 255, list: true },
      { key: "description", label: "説明", type: "textarea", maxLength: 255 },
    ],
    relations: [
      { table: "weakness", fk: "monster_id", label: "弱点" },
      { table: "item", fk: "monster_id", label: "素材アイテム" },
      { table: "field", fk: "monster_id", label: "フィールド" },
      { table: "music", fk: "monster_id", label: "楽曲" },
      { table: "tribe", fk: "monster_id", label: "種族" },
    ],
  },
  {
    key: "item",
    label: "アイテム",
    emoji: "🎒",
    description: "素材・消耗品。モンスターに紐づく",
    businessIdKey: "item_id",
    nameKey: "name",
    primary: true,
    fields: [{ key: "item_id", label: "アイテム ID", type: "text", required: true, maxLength: 10, list: true, help: BUSINESS_ID_HELP }, name(), imageUrl, monsterId(false, true)],
  },
  {
    key: "weapon",
    label: "武器",
    emoji: "⚔️",
    description: "武器の性能",
    businessIdKey: "weapon_id",
    nameKey: "name",
    primary: true,
    fields: [
      { key: "weapon_id", label: "武器 ID", type: "text", required: true, maxLength: 255, list: true, help: BUSINESS_ID_HELP },
      name(),
      imageUrl,
      { key: "rarity", label: "レア度", type: "text", maxLength: 255, list: true, help: "「レア8」のような文字列" },
      { key: "attack", label: "攻撃力", type: "text", maxLength: 255, list: true },
      { key: "element_attack", label: "属性値", type: "text", maxLength: 255 },
      { key: "sharpness", label: "斬れ味", type: "text", maxLength: 255 },
      { key: "critical", label: "会心率", type: "text", maxLength: 255 },
      { key: "skill_1", label: "スキル 1", type: "text", maxLength: 255 },
      { key: "skill_2", label: "スキル 2", type: "text", maxLength: 255 },
      { key: "description", label: "説明", type: "textarea", maxLength: 255 },
    ],
  },
  {
    key: "armor",
    label: "防具",
    emoji: "🛡️",
    description: "防具。スキル・必要素材を子に持つ",
    businessIdKey: "armor_id",
    nameKey: "name",
    primary: true,
    fields: [
      { key: "armor_id", label: "防具 ID", type: "text", required: true, maxLength: 255, list: true, help: BUSINESS_ID_HELP },
      name(),
      { key: "slot", label: "スロット", type: "select", options: SLOTS, maxLength: 255, list: true },
      { key: "defense", label: "防御力", type: "number", list: true },
      { key: "fire_resistance", label: "火耐性", type: "number" },
      { key: "water_resistance", label: "水耐性", type: "number" },
      { key: "lightning_resistance", label: "雷耐性", type: "number" },
      { key: "ice_resistance", label: "氷耐性", type: "number" },
      { key: "dragon_resistance", label: "龍耐性", type: "number" },
    ],
    relations: [
      { table: "armor_skill", fk: "armor_id", label: "スキル" },
      { table: "armor_required_item", fk: "armor_id", label: "必要素材" },
    ],
  },
  {
    key: "skill",
    label: "スキル",
    emoji: "✨",
    description: "スキル本体。レベルを子に持つ",
    businessIdKey: "skill_id",
    nameKey: "name",
    primary: true,
    fields: [
      { key: "skill_id", label: "スキル ID", type: "text", required: true, maxLength: 10, list: true, help: BUSINESS_ID_HELP },
      name(),
      { key: "description", label: "説明", type: "textarea", maxLength: 500, list: true },
    ],
    relations: [{ table: "skill_level", fk: "skill_id", label: "スキルレベル" }],
  },
  {
    key: "weakness",
    label: "弱点",
    emoji: "🎯",
    description: "モンスターの部位ごとの弱点（属性・物理）",
    businessIdKey: null,
    nameKey: "monster_id",
    fields: [
      monsterId(true, true),
      { key: "part_id", label: "部位 ID", type: "text", required: true, maxLength: 255, list: true },
      weak("fire", "火"),
      weak("water", "水"),
      weak("lightning", "雷"),
      weak("ice", "氷"),
      weak("dragon", "龍"),
      weak("slashing", "斬"),
      weak("blow", "打"),
      weak("bullet", "弾"),
      { key: "first_weak_attack", label: "第 1 弱点（物理）", type: "select", options: ATTACKS, maxLength: 255, list: true },
      { key: "second_weak_attack", label: "第 2 弱点（物理）", type: "select", options: ATTACKS, maxLength: 255 },
      { key: "first_weak_element", label: "第 1 弱点（属性）", type: "select", options: WEAK_ELEMENTS, maxLength: 255, list: true },
      { key: "second_weak_element", label: "第 2 弱点（属性）", type: "select", options: WEAK_ELEMENTS, maxLength: 255 },
    ],
  },
  {
    key: "field",
    label: "フィールド",
    emoji: "🗺️",
    description: "生息地",
    businessIdKey: "field_id",
    nameKey: "name",
    fields: [{ key: "field_id", label: "フィールド ID", type: "text", required: true, maxLength: 10, list: true, help: BUSINESS_ID_HELP }, name(), imageUrl, monsterId(true, true)],
  },
  {
    key: "product",
    label: "作品",
    emoji: "💿",
    description: "登場作品",
    businessIdKey: "product_id",
    nameKey: "name",
    fields: [
      { key: "product_id", label: "作品 ID", type: "text", required: true, maxLength: 255, list: true, help: BUSINESS_ID_HELP },
      name(),
      { key: "publish_year", label: "発売年", type: "text", maxLength: 20, list: true },
      { key: "total_sales", label: "累計販売数", type: "text", maxLength: 255, list: true },
      monsterId(true),
    ],
  },
  {
    key: "part",
    label: "部位",
    emoji: "🦴",
    description: "モンスターの部位",
    businessIdKey: "part_id",
    nameKey: "part_id",
    fields: [
      { key: "part_id", label: "部位 ID", type: "text", required: true, maxLength: 10, list: true, help: BUSINESS_ID_HELP },
      monsterId(true, true),
      { key: "description", label: "説明", type: "textarea", maxLength: 255, list: true },
    ],
  },
  {
    key: "music",
    label: "楽曲",
    emoji: "🎵",
    description: "モンスターのテーマ曲",
    businessIdKey: "music_id",
    nameKey: "name",
    fields: [{ key: "music_id", label: "楽曲 ID", type: "text", required: true, maxLength: 10, list: true, help: BUSINESS_ID_HELP }, monsterId(true, true), name(), { key: "url", label: "URL", type: "text", maxLength: 255 }],
  },
  {
    key: "tribe",
    label: "種族",
    emoji: "🧬",
    description: "分類（飛竜種など）",
    businessIdKey: "tribe_id",
    nameKey: "name_ja",
    fields: [
      { key: "tribe_id", label: "種族 ID", type: "text", required: true, maxLength: 10, list: true, help: BUSINESS_ID_HELP },
      { key: "name_ja", label: "名称（日本語）", type: "text", required: true, maxLength: 255, list: true },
      { key: "name_en", label: "名称（英語）", type: "text", required: true, maxLength: 255, list: true },
      { key: "description", label: "説明", type: "textarea", maxLength: 255 },
      monsterId(true),
    ],
  },
  {
    key: "ranking",
    label: "人気投票",
    emoji: "🏆",
    description: "人気投票の順位",
    businessIdKey: null,
    nameKey: "monster_id",
    fields: [
      monsterId(true, true),
      { key: "ranking", label: "順位", type: "text", required: true, maxLength: 10, digits: true, list: true, help: "数字のみ" },
      { key: "vote_year", label: "投票年", type: "text", required: true, maxLength: 20, digits: true, list: true, help: "数字のみ" },
    ],
  },
  {
    key: "skill_level",
    label: "スキルレベル",
    emoji: "📶",
    description: "スキルの段階ごとの効果",
    businessIdKey: "skill_level_id",
    nameKey: "skill_level_id",
    fields: [
      { key: "skill_level_id", label: "スキルレベル ID", type: "text", required: true, maxLength: 10, list: true, help: BUSINESS_ID_HELP },
      { key: "skill_id", label: "スキル ID", type: "text", required: true, maxLength: 10, list: true },
      { key: "level", label: "レベル", type: "number", required: true, min: 1, list: true },
      { key: "description", label: "説明", type: "textarea", required: true, maxLength: 500, list: true },
    ],
  },
  {
    key: "armor_skill",
    label: "防具スキル",
    emoji: "🧩",
    description: "防具に付くスキル",
    businessIdKey: null,
    nameKey: "skill_name",
    fields: [
      { key: "armor_id", label: "防具 ID", type: "text", required: true, maxLength: 255, list: true },
      { key: "skill_id", label: "スキル ID", type: "text", required: true, maxLength: 255, list: true },
      { key: "skill_name", label: "スキル名", type: "text", required: true, maxLength: 255, list: true },
    ],
  },
  {
    key: "armor_required_item",
    label: "防具の必要素材",
    emoji: "🔧",
    description: "防具の生産に必要な素材",
    businessIdKey: null,
    nameKey: "item_name",
    fields: [
      { key: "armor_id", label: "防具 ID", type: "text", required: true, maxLength: 255, list: true },
      { key: "item_id", label: "アイテム ID", type: "text", required: true, maxLength: 255, list: true },
      { key: "item_name", label: "アイテム名", type: "text", required: true, maxLength: 255, list: true },
    ],
  },
];

const BY_KEY = new Map<string, TableDef>(TABLES.map((t) => [t.key, t]));

export function getTableDef(key: string): TableDef | undefined {
  return BY_KEY.get(key);
}

export function isTableKey(key: string): key is TableKey {
  return BY_KEY.has(key);
}
