// 固定のダミーデータ（実在のゲームデータの正確さは保証しない）。
// このファイルは lib/data 内だけから参照する。画面・コンポーネントは直接 import しない。
import type { AuditEntry, DataRecord, ExtractionJob, FieldValue, HealthSample, StagingItem, TableKey } from "./types";

/** モックの「現在時刻」。表示が毎回変わらないよう固定する */
export const MOCK_NOW = "2026-12-03T21:30:00+09:00";

type Row = Record<string, FieldValue>;
let seq = 0;
const rec = (values: Row, createdAt = "2026-10-01T10:00:00+09:00", deleted = false): DataRecord => ({
  id: ++seq,
  values,
  createdAt,
  updatedAt: "2026-11-20T18:30:00+09:00",
  deletedAt: deleted ? "2026-11-28T09:12:00+09:00" : null,
});

const MONSTERS: Row[] = [
  { monster_id: "rathalos", name: "リオレウス", name_en: "Rathalos", another_name: "火竜", element: "火", description: "空の王者と呼ばれる飛竜。" },
  { monster_id: "rathian", name: "リオレイア", name_en: "Rathian", another_name: "雌火竜", element: "毒", description: "地上戦を得意とする飛竜。" },
  { monster_id: "tigrex", name: "ティガレックス", name_en: "Tigrex", another_name: "轟竜", element: "なし", description: "咆哮と突進が特徴の飛竜。" },
  { monster_id: "nargacuga", name: "ナルガクルガ", name_en: "Nargacuga", another_name: "迅竜", element: "なし", description: "俊敏に動く飛竜。" },
  { monster_id: "zinogre", name: "ジンオウガ", name_en: "Zinogre", another_name: "雷狼竜", element: "雷", description: "雷光虫を従える牙竜種。" },
  { monster_id: "lagiacrus", name: "ラギアクルス", name_en: "Lagiacrus", another_name: "海竜", element: "雷", description: "水辺を主戦場にする海竜種。" },
  { monster_id: "diablos", name: "ディアブロス", name_en: "Diablos", another_name: "角竜", element: "なし", description: "砂漠に潜る角竜。" },
  { monster_id: "brachydios", name: "ブラキディオス", name_en: "Brachydios", another_name: "獰猛化", element: "爆破", description: "粘菌を拳にまとう。" },
  { monster_id: "nergigante", name: "ネルギガンテ", name_en: "Nergigante", another_name: "滅尽龍", element: "なし", description: "棘を再生させる古龍。" },
  { monster_id: "teostra", name: "テオ・テスカトル", name_en: "Teostra", another_name: "炎王龍", element: "爆破", description: "爆炎をまとう古龍。" },
  { monster_id: "kushala", name: "クシャルダオラ", name_en: "Kushala Daora", another_name: "鋼龍", element: "なし", description: "風を操る古龍。" },
  { monster_id: "deviljho", name: "イビルジョー", name_en: "Deviljho", another_name: "恐暴竜", element: "龍", description: "何でも食らう暴竜。" },
  { monster_id: "gore", name: "ゴア・マガラ", name_en: "Gore Magala", another_name: "黒蝕竜", element: "なし", description: "狂竜ウイルスを撒く。" },
  { monster_id: "mizutsune", name: "タマミツネ", name_en: "Mizutsune", another_name: "泡狐竜", element: "水", description: "泡を操る牙獣のような竜。" },
];

const TABLE_ROWS: Record<TableKey, DataRecord[]> = {
  monster: [...MONSTERS.map((m) => rec(m)), rec({ monster_id: "test-dummy", name: "テスト用（削除済み）", name_en: "Dummy", another_name: null, element: "なし", description: "動作確認用の行" }, "2026-09-01T10:00:00+09:00", true)],
  item: [
    rec({ item_id: "i-001", name: "火竜の鱗", image_url: "https://r2.example/items/i-001.png", monster_id: "rathalos" }),
    rec({ item_id: "i-002", name: "火竜の翼爪", image_url: null, monster_id: "rathalos" }),
    rec({ item_id: "i-003", name: "雌火竜の棘", image_url: "https://r2.example/items/i-003.png", monster_id: "rathian" }),
    rec({ item_id: "i-004", name: "轟竜の牙", image_url: null, monster_id: "tigrex" }),
    rec({ item_id: "i-005", name: "迅竜の尻尾", image_url: null, monster_id: "nargacuga" }),
    rec({ item_id: "i-006", name: "雷狼竜の碧玉", image_url: null, monster_id: "zinogre" }),
    rec({ item_id: "i-007", name: "滅尽龍の角", image_url: null, monster_id: "nergigante" }),
  ],
  field: [
    rec({ field_id: "f-forest", name: "古代樹の森", image_url: null, monster_id: "rathalos" }),
    rec({ field_id: "f-desert", name: "大砂漠", image_url: null, monster_id: "diablos" }),
    rec({ field_id: "f-volcano", name: "火山", image_url: null, monster_id: "teostra" }),
  ],
  product: [
    rec({ product_id: "p-world", name: "ワールド", publish_year: 2018, total_sales: 2100, monster_id: "nergigante" }),
    rec({ product_id: "p-rise", name: "ライズ", publish_year: 2021, total_sales: 1400, monster_id: "mizutsune" }),
    rec({ product_id: "p-4g", name: "4G", publish_year: 2014, total_sales: 400, monster_id: "brachydios" }),
  ],
  part: [
    rec({ part_id: "pt-head", decription: "頭部。怯みやすい", monster_id: "rathalos" }),
    rec({ part_id: "pt-wing", decription: "翼。破壊可能", monster_id: "rathalos" }),
    rec({ part_id: "pt-tail", decription: "尻尾。切断可能", monster_id: "rathian" }),
  ],
  music: [
    rec({ music_id: "m-001", name: "火竜リオレウス", url: "https://example.com/m/001", monster_id: "rathalos" }),
    rec({ music_id: "m-002", name: "雷狼竜ジンオウガ", url: "https://example.com/m/002", monster_id: "zinogre" }),
  ],
  tribe: [
    rec({ tribe_id: "t-wyvern", name_ja: "飛竜種", name_en: "Flying Wyvern", description: "翼を持つ竜", monster_id: "rathalos" }),
    rec({ tribe_id: "t-elder", name_ja: "古龍種", name_en: "Elder Dragon", description: "強大な龍", monster_id: "nergigante" }),
  ],
  weakness: [
    rec({ monster_id: "rathalos", fire: 0, water: 2, lightning: 1, ice: 3, dragon: 3, slashing: 2, blow: 2, bullet: 2, first_weak_attack: "斬", first_weak_element: "氷" }),
    rec({ monster_id: "rathian", fire: 1, water: 2, lightning: 3, ice: 2, dragon: 3, slashing: 2, blow: 2, bullet: 2, first_weak_attack: "斬", first_weak_element: "雷" }),
    rec({ monster_id: "zinogre", fire: 2, water: 3, lightning: 0, ice: 2, dragon: 3, slashing: 2, blow: 3, bullet: 2, first_weak_attack: "打", first_weak_element: "水" }),
  ],
  ranking: [
    rec({ monster_id: "rathalos", ranking: 1, vote_year: 2024 }),
    rec({ monster_id: "zinogre", ranking: 2, vote_year: 2024 }),
    rec({ monster_id: "nergigante", ranking: 3, vote_year: 2024 }),
  ],
  weapon: [
    rec({ weapon_id: "w-001", name: "火竜刀【紅】", image_url: null, rarerity: 6, attack: 168, element_attack: 24, shapness: "青", critical: 0, skill_1: "火属性攻撃強化", skill_2: null, description: "火竜の素材から作る太刀。" }),
    rec({ weapon_id: "w-002", name: "雷狼竜の大剣", image_url: null, rarerity: 8, attack: 200, element_attack: 30, shapness: "白", critical: 10, skill_1: "雷属性攻撃強化", skill_2: "攻撃", description: "雷光を帯びた大剣。" }),
    rec({ weapon_id: "w-003", name: "ボーンククリ", image_url: null, rarerity: 2, attack: 90, element_attack: 0, shapness: "黄", critical: 0, skill_1: null, skill_2: null, description: "初期の片手剣。" }),
    rec({ weapon_id: "w-004", name: "滅尽龍の双剣", image_url: null, rarerity: 10, attack: 230, element_attack: 0, shapness: "白", critical: 15, skill_1: "超会心", skill_2: null, description: "棘を模した双剣。" }),
    rec({ weapon_id: "w-005", name: "氷結ランス", image_url: null, rarerity: 7, attack: 180, element_attack: 28, shapness: "青", critical: 0, skill_1: "氷属性攻撃強化", skill_2: null, description: "氷をまとう槍。" }),
  ],
  skill: [
    rec({ skill_id: "s-attack", name: "攻撃", description: "攻撃力が上がる" }),
    rec({ skill_id: "s-crit-eye", name: "見切り", description: "会心率が上がる" }),
    rec({ skill_id: "s-guard", name: "ガード性能", description: "ガード時の削りダメージを軽減する" }),
    rec({ skill_id: "s-speed", name: "体術", description: "スタミナ消費を抑える" }),
  ],
  skill_level: [
    rec({ skill_level_id: "sl-attack-1", skill_id: "s-attack", level: 1, description: "攻撃力 +3" }),
    rec({ skill_level_id: "sl-attack-2", skill_id: "s-attack", level: 2, description: "攻撃力 +6" }),
    rec({ skill_level_id: "sl-attack-3", skill_id: "s-attack", level: 3, description: "攻撃力 +9" }),
    rec({ skill_level_id: "sl-crit-1", skill_id: "s-crit-eye", level: 1, description: "会心率 +5%" }),
  ],
  armor: [
    rec({ armor_id: "a-001", name: "レウスヘルム", slot: "頭", defense: 60, fire_res: 2, water_res: -1, thunder_res: -2, ice_res: 0, dragon_res: 0 }),
    rec({ armor_id: "a-002", name: "レウスメイル", slot: "胴", defense: 64, fire_res: 2, water_res: -1, thunder_res: -2, ice_res: 0, dragon_res: 0 }),
    rec({ armor_id: "a-003", name: "ジンオウSアーム", slot: "腕", defense: 72, fire_res: 0, water_res: -2, thunder_res: 3, ice_res: 0, dragon_res: -1 }),
    rec({ armor_id: "a-004", name: "ネルギSコイル", slot: "腰", defense: 80, fire_res: 1, water_res: 1, thunder_res: 1, ice_res: 1, dragon_res: 1 }),
    rec({ armor_id: "a-005", name: "ナルガSグリーヴ", slot: "脚", defense: 70, fire_res: 0, water_res: 0, thunder_res: -1, ice_res: 1, dragon_res: 2 }),
  ],
  armor_skill: [
    rec({ armor_id: "a-001", skill_id: "s-attack", skill_name: "攻撃" }),
    rec({ armor_id: "a-001", skill_id: "s-guard", skill_name: "ガード性能" }),
    rec({ armor_id: "a-003", skill_id: "s-crit-eye", skill_name: "見切り" }),
  ],
  armor_required_item: [
    rec({ armor_id: "a-001", item_id: "i-001", item_name: "火竜の鱗" }),
    rec({ armor_id: "a-001", item_id: "i-002", item_name: "火竜の翼爪" }),
    rec({ armor_id: "a-003", item_id: "i-006", item_name: "雷狼竜の碧玉" }),
  ],
};

export function getTableRows(table: TableKey): DataRecord[] {
  return TABLE_ROWS[table];
}

export const JOBS: ExtractionJob[] = [
  { id: "job-0412", sourceName: "monster-select-rathalos.png", sourceKind: "image", sourceKey: "uploads/2026/12/job-0412/monster-select-rathalos.png", targetTable: "monster", status: "extracted", model: "gemini-4-hydrogen", createdAt: "2026-12-03T20:48:00+09:00", candidates: 2 },
  { id: "job-0411", sourceName: "weapon-tree-longsword.mp4", sourceKind: "video", sourceKey: "uploads/2026/12/job-0411/weapon-tree-longsword.mp4", targetTable: "weapon", status: "extracting", model: "gemini-4-hydrogen", createdAt: "2026-12-03T20:30:00+09:00", candidates: 0 },
  { id: "job-0410", sourceName: "armor-set-zinogre.jpg", sourceKind: "image", sourceKey: "uploads/2026/12/job-0410/armor-set-zinogre.jpg", targetTable: "armor", status: "failed", model: "gemini-4-hydrogen", createdAt: "2026-12-03T19:15:00+09:00", candidates: 0, failureReason: "抽出結果が出力スキーマに合いません（slot が空）。素材の画質を上げて再実行してください" },
  { id: "job-0409", sourceName: "skill-list.png", sourceKind: "image", sourceKey: "uploads/2026/12/job-0409/skill-list.png", targetTable: "skill", status: "registered", model: "gemini-4-hydrogen", createdAt: "2026-12-02T22:05:00+09:00", candidates: 4 },
  { id: "job-0408", sourceName: "tribe-table.png", sourceKind: "image", sourceKey: "uploads/2026/12/job-0408/tribe-table.png", targetTable: "tribe", status: "approved", model: "gemini-4-hydrogen", createdAt: "2026-12-02T21:40:00+09:00", candidates: 3 },
  { id: "job-0407", sourceName: "blurry-capture.png", sourceKind: "image", sourceKey: "uploads/2026/12/job-0407/blurry-capture.png", targetTable: "item", status: "rejected", model: "gemini-4-hydrogen", createdAt: "2026-12-01T23:10:00+09:00", candidates: 1 },
  { id: "job-0406", sourceName: "intro-movie.mp4", sourceKind: "video", sourceKey: "uploads/2026/12/job-0406/intro-movie.mp4", targetTable: "monster", status: "uploaded", model: "gemini-4-hydrogen", createdAt: "2026-12-01T22:00:00+09:00", candidates: 0 },
];

export const STAGING: StagingItem[] = [
  { id: "stg-101", jobId: "job-0412", table: "monster", label: "リオレウス亜種", payload: { monster_id: "rathalos-silver", name: "リオレウス亜種", name_en: "Silver Rathalos", another_name: "銀火竜", element: "火", description: "銀色の鱗をもつ。" }, validation: { level: "warning", messages: ["同名に近いデータがあります: リオレウス（rathalos）"] }, status: "pending", createdAt: "2026-12-03T20:52:00+09:00" },
  { id: "stg-102", jobId: "job-0412", table: "monster", label: "（名称なし）", payload: { monster_id: "", name: "", name_en: "Azure Rathalos", another_name: "蒼火竜", element: "火", description: null }, validation: { level: "error", messages: ["名前は必須です", "モンスター ID は必須です"] }, status: "pending", createdAt: "2026-12-03T20:52:00+09:00" },
  { id: "stg-099", jobId: "job-0408", table: "tribe", label: "牙獣種", payload: { tribe_id: "t-fanged", name_ja: "牙獣種", name_en: "Fanged Beast", description: "四足の獣", monster_id: null }, validation: { level: "ok", messages: [] }, status: "approved", createdAt: "2026-12-02T21:45:00+09:00" },
  { id: "stg-098", jobId: "job-0408", table: "tribe", label: "海竜種", payload: { tribe_id: "t-leviathan", name_ja: "海竜種", name_en: "Leviathan", description: "水中に適応した竜", monster_id: null }, validation: { level: "ok", messages: [] }, status: "approved", createdAt: "2026-12-02T21:45:00+09:00" },
  { id: "stg-097", jobId: "job-0408", table: "tribe", label: "飛竜種", payload: { tribe_id: "t-wyvern", name_ja: "飛竜種", name_en: "Flying Wyvern", description: "翼を持つ竜", monster_id: null }, validation: { level: "warning", messages: ["tribe_id が既存データと重複しています（t-wyvern）"] }, status: "pending", createdAt: "2026-12-02T21:45:00+09:00" },
  { id: "stg-090", jobId: "job-0407", table: "item", label: "不明な素材", payload: { item_id: "i-xxx", name: "不明な素材", image_url: null, monster_id: null }, validation: { level: "warning", messages: ["抽出の確度が低い項目があります"] }, status: "rejected", createdAt: "2026-12-01T23:12:00+09:00" },
];

export const AUDIT: AuditEntry[] = [
  { id: 8, at: "2026-12-03T20:10:00+09:00", actor: "o-ga09", table: "monster", primaryKey: "rathalos", operation: "update" },
  { id: 7, at: "2026-12-03T20:08:00+09:00", actor: "o-ga09", table: "weakness", primaryKey: "1", operation: "update" },
  { id: 6, at: "2026-12-02T22:30:00+09:00", actor: "o-ga09", table: "skill", primaryKey: "s-guard", operation: "create" },
  { id: 5, at: "2026-12-02T22:30:00+09:00", actor: "o-ga09", table: "skill", primaryKey: "s-speed", operation: "create" },
  { id: 4, at: "2026-11-28T09:12:00+09:00", actor: "o-ga09", table: "monster", primaryKey: "test-dummy", operation: "delete" },
  { id: 3, at: "2026-11-20T18:30:00+09:00", actor: "o-ga09", table: "armor", primaryKey: "a-004", operation: "update" },
  { id: 2, at: "2026-11-18T12:00:00+09:00", actor: "o-ga09", table: "weapon", primaryKey: "w-005", operation: "create" },
  { id: 1, at: "2026-11-18T11:50:00+09:00", actor: "o-ga09", table: "item", primaryKey: "i-007", operation: "create" },
];

/** API の応答時間（5 分間隔の取得を 2 時間ごとに間引いた 24 点） */
export function apiHistory(): HealthSample[] {
  const ms = [182, 176, 190, 201, 188, 175, 169, 172, 180, 195, 410, 380, 220, 198, 186, 179, 183, 177, 171, 185, 192, 188, 181, 178];
  const base = new Date("2026-12-03T21:30:00+09:00").getTime();
  return ms.map((v, i) => ({ at: new Date(base - (ms.length - 1 - i) * 2 * 3600_000).toISOString(), status: "ok" as const, responseMs: v }));
}
