import type { FieldDef, TableDef, TableKey } from "./types";

const ELEMENTS = ["火", "水", "雷", "氷", "龍", "毒", "麻痺", "睡眠", "爆破", "なし"] as const;
const SLOTS = ["頭", "胴", "腕", "腰", "脚"] as const;

const name = (label = "名称"): FieldDef => ({ key: "name", label, type: "text", required: true, maxLength: 100, list: true });
const imageUrl: FieldDef = { key: "image_url", label: "画像 URL", type: "text", maxLength: 255, help: "R2 上の画像から選択・アップロード（実装時）" };
const weak = (key: string, label: string): FieldDef => ({ key, label, type: "number", help: "0〜3" });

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
      { key: "monster_id", label: "モンスター ID", type: "text", required: true, maxLength: 50, list: true, help: "業務 ID。一意" },
      name("名前"),
      { key: "name_en", label: "名前（英語）", type: "text", maxLength: 100, list: true },
      { key: "another_name", label: "別名", type: "text", maxLength: 100 },
      { key: "element", label: "属性", type: "select", options: ELEMENTS, list: true },
      { key: "description", label: "説明", type: "textarea", maxLength: 1000 },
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
    fields: [
      { key: "item_id", label: "アイテム ID", type: "text", required: true, maxLength: 50, list: true },
      name(),
      imageUrl,
      { key: "monster_id", label: "モンスター ID", type: "text", maxLength: 50, list: true },
    ],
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
      { key: "weapon_id", label: "武器 ID", type: "text", required: true, maxLength: 50, list: true },
      name(),
      imageUrl,
      { key: "rarerity", label: "レア度", type: "number", list: true, help: "カラム名は現行のまま（rarerity）" },
      { key: "attack", label: "攻撃力", type: "number", list: true },
      { key: "element_attack", label: "属性値", type: "number" },
      { key: "shapness", label: "斬れ味", type: "text", maxLength: 50, help: "カラム名は現行のまま（shapness）" },
      { key: "critical", label: "会心率（%）", type: "number" },
      { key: "skill_1", label: "スキル 1", type: "text", maxLength: 100 },
      { key: "skill_2", label: "スキル 2", type: "text", maxLength: 100 },
      { key: "description", label: "説明", type: "textarea", maxLength: 500 },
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
      { key: "armor_id", label: "防具 ID", type: "text", required: true, maxLength: 50, list: true },
      name(),
      { key: "slot", label: "部位", type: "select", options: SLOTS, required: true, list: true },
      { key: "defense", label: "防御力", type: "number", list: true },
      { key: "fire_res", label: "火耐性", type: "number" },
      { key: "water_res", label: "水耐性", type: "number" },
      { key: "thunder_res", label: "雷耐性", type: "number" },
      { key: "ice_res", label: "氷耐性", type: "number" },
      { key: "dragon_res", label: "龍耐性", type: "number" },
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
      { key: "skill_id", label: "スキル ID", type: "text", required: true, maxLength: 50, list: true },
      name(),
      { key: "description", label: "説明", type: "textarea", maxLength: 500, list: true },
    ],
    relations: [{ table: "skill_level", fk: "skill_id", label: "スキルレベル" }],
  },
  {
    key: "weakness",
    label: "弱点",
    emoji: "🎯",
    description: "モンスターごとの弱点（属性・物理）",
    businessIdKey: null,
    nameKey: "monster_id",
    fields: [
      { key: "monster_id", label: "モンスター ID", type: "text", required: true, maxLength: 50, list: true },
      weak("fire", "火"),
      weak("water", "水"),
      weak("lightning", "雷"),
      weak("ice", "氷"),
      weak("dragon", "龍"),
      weak("slashing", "斬"),
      weak("blow", "打"),
      weak("bullet", "弾"),
      { key: "first_weak_attack", label: "第 1 弱点（物理）", type: "select", options: ["斬", "打", "弾"], list: true },
      { key: "first_weak_element", label: "第 1 弱点（属性）", type: "select", options: ["火", "水", "雷", "氷", "龍"], list: true },
    ],
  },
  {
    key: "field",
    label: "フィールド",
    emoji: "🗺️",
    description: "生息地",
    businessIdKey: "field_id",
    nameKey: "name",
    fields: [{ key: "field_id", label: "フィールド ID", type: "text", required: true, maxLength: 50, list: true }, name(), imageUrl, { key: "monster_id", label: "モンスター ID", type: "text", maxLength: 50, list: true }],
  },
  {
    key: "product",
    label: "作品",
    emoji: "💿",
    description: "登場作品",
    businessIdKey: "product_id",
    nameKey: "name",
    fields: [
      { key: "product_id", label: "作品 ID", type: "text", required: true, maxLength: 50, list: true },
      name(),
      { key: "publish_year", label: "発売年", type: "number", list: true },
      { key: "total_sales", label: "累計販売数", type: "number", list: true },
      { key: "monster_id", label: "モンスター ID", type: "text", maxLength: 50 },
    ],
  },
  {
    key: "part",
    label: "部位",
    emoji: "🦴",
    description: "モンスターの部位（カラム名 decription は現行のまま）",
    businessIdKey: "part_id",
    nameKey: "part_id",
    fields: [
      { key: "part_id", label: "部位 ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "decription", label: "説明", type: "textarea", maxLength: 500, list: true },
      { key: "monster_id", label: "モンスター ID", type: "text", maxLength: 50, list: true },
    ],
  },
  {
    key: "music",
    label: "楽曲",
    emoji: "🎵",
    description: "モンスターのテーマ曲",
    businessIdKey: "music_id",
    nameKey: "name",
    fields: [{ key: "music_id", label: "楽曲 ID", type: "text", required: true, maxLength: 50, list: true }, name(), { key: "url", label: "URL", type: "text", maxLength: 255 }, { key: "monster_id", label: "モンスター ID", type: "text", maxLength: 50, list: true }],
  },
  {
    key: "tribe",
    label: "種族",
    emoji: "🧬",
    description: "分類（飛竜種など）",
    businessIdKey: "tribe_id",
    nameKey: "name_ja",
    fields: [
      { key: "tribe_id", label: "種族 ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "name_ja", label: "名称（日本語）", type: "text", required: true, maxLength: 100, list: true },
      { key: "name_en", label: "名称（英語）", type: "text", maxLength: 100, list: true },
      { key: "description", label: "説明", type: "textarea", maxLength: 500 },
      { key: "monster_id", label: "モンスター ID", type: "text", maxLength: 50 },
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
      { key: "monster_id", label: "モンスター ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "ranking", label: "順位", type: "number", required: true, list: true },
      { key: "vote_year", label: "投票年", type: "number", required: true, list: true },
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
      { key: "skill_level_id", label: "スキルレベル ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "skill_id", label: "スキル ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "level", label: "レベル", type: "number", required: true, list: true },
      { key: "description", label: "説明", type: "textarea", maxLength: 500, list: true },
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
      { key: "armor_id", label: "防具 ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "skill_id", label: "スキル ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "skill_name", label: "スキル名", type: "text", required: true, maxLength: 100, list: true },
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
      { key: "armor_id", label: "防具 ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "item_id", label: "アイテム ID", type: "text", required: true, maxLength: 50, list: true },
      { key: "item_name", label: "アイテム名", type: "text", required: true, maxLength: 100, list: true },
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
