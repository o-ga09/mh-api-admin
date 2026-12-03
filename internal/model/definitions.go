package model

// 長さと必須は MH-API の db/migrations（varchar(n)、NOT NULL）に合わせ、
// 本番に NULL 可でも管理画面の入力として必須にしているものは「管理画面側の規則」。
// 外部キーのある列は Ref を持ち、書き込み時に参照先の存在を確認する。

func s(name, column, label string, maxLen int) Field {
	return Field{Name: name, Column: column, Label: label, Kind: KindString, MaxLen: maxLen}
}

func (f Field) req() Field    { f.Required = true; return f }
func (f Field) search() Field { f.Searchable = true; return f }
func (f Field) text() Field   { f.Kind = KindText; return f }
func (f Field) digits() Field { f.Digits = true; return f }
func (f Field) ref(res, field string) Field {
	f.Ref = &Ref{Resource: res, Field: field}
	return f
}

func i(name, column, label string) Field {
	return Field{Name: name, Column: column, Label: label, Kind: KindInt}
}

func min1(f Field) Field { one := 1; f.Min = &one; return f }

func monsterRef(required bool) Field {
	f := s("monster_id", "monster_id", "モンスター ID", 10).ref("monster", "monster_id")
	if required {
		f = f.req()
	}
	return f
}

var defs = []Resource{
	{
		Name: "monster", Table: "monster", Label: "モンスター", BusinessID: "monster_id", NameField: "name",
		Fields: []Field{
			s("monster_id", "monster_id", "モンスター ID", 10).req().search(),
			s("name", "name", "名前", 255).req().search(),
			s("name_en", "name_en", "名前（英語）", 255).search(),
			s("another_name", "another_name", "別名", 255).search(),
			s("element", "element", "属性", 255),
			s("description", "description", "説明", 255).text(),
		},
	},
	{
		Name: "item", Table: "item", Label: "アイテム", BusinessID: "item_id", NameField: "name",
		Fields: []Field{
			s("item_id", "item_id", "アイテム ID", 10).req().search(),
			s("name", "name", "名称", 255).req().search(),
			s("image_url", "image_url", "画像 URL", 255),
			monsterRef(false),
		},
	},
	{
		Name: "field", Table: "field", Label: "フィールド", BusinessID: "field_id", NameField: "name",
		Fields: []Field{
			s("field_id", "field_id", "フィールド ID", 10).req().search(),
			s("name", "name", "名称", 255).req().search(),
			s("image_url", "image_url", "画像 URL", 255),
			monsterRef(true),
		},
	},
	{
		Name: "product", Table: "product", Label: "作品", BusinessID: "product_id", NameField: "name",
		Fields: []Field{
			s("product_id", "product_id", "作品 ID", 255).req().search(),
			s("name", "name", "名称", 255).req().search(),
			s("publish_year", "publish_year", "発売年", 20),
			s("total_sales", "total_sales", "累計販売数", 255),
			monsterRef(true),
		},
	},
	{
		Name: "part", Table: "part", Label: "部位", BusinessID: "part_id", NameField: "part_id",
		Fields: []Field{
			s("part_id", "part_id", "部位 ID", 10).req().search(),
			monsterRef(true),
			// 列名は decription（MH-API 側の綴り）
			s("description", "decription", "説明", 255).text().search(),
		},
	},
	{
		Name: "music", Table: "music", Label: "楽曲", BusinessID: "music_id", NameField: "name",
		Fields: []Field{
			s("music_id", "music_id", "楽曲 ID", 10).req().search(),
			monsterRef(true),
			s("name", "name", "名称", 255).req().search(),
			s("url", "url", "URL", 255),
		},
	},
	{
		Name: "tribe", Table: "tribe", Label: "種族", BusinessID: "tribe_id", NameField: "name_ja",
		Fields: []Field{
			s("tribe_id", "tribe_id", "種族 ID", 10).req().search(),
			s("name_ja", "name_ja", "名称（日本語）", 255).req().search(),
			s("name_en", "name_en", "名称（英語）", 255).req().search(),
			s("description", "description", "説明", 255).text(),
			monsterRef(true),
		},
	},
	{
		Name: "weakness", Table: "weakness", Label: "弱点", NameField: "monster_id",
		Fields: []Field{
			monsterRef(true),
			// 列名は aprt_id（MH-API 側の綴り）
			s("part_id", "aprt_id", "部位 ID", 255).req(),
			s("fire", "fire", "火", 255),
			s("water", "water", "水", 255),
			s("lightning", "lightning", "雷", 255),
			s("ice", "ice", "氷", 255),
			s("dragon", "dragon", "龍", 255),
			s("slashing", "slashing", "斬", 255),
			s("blow", "blow", "打", 255),
			s("bullet", "bullet", "弾", 255),
			s("first_weak_attack", "first_weak_attack", "第 1 弱点（物理）", 255),
			s("second_weak_attack", "second_weak_attack", "第 2 弱点（物理）", 255),
			s("first_weak_element", "first_weak_element", "第 1 弱点（属性）", 255),
			s("second_weak_element", "second_weak_element", "第 2 弱点（属性）", 255),
		},
	},
	{
		Name: "ranking", Table: "ranking", Label: "人気投票", NameField: "monster_id",
		Fields: []Field{
			monsterRef(true),
			s("ranking", "ranking", "順位", 10).req().digits(),
			s("vote_year", "vote_year", "投票年", 20).req().digits(),
		},
	},
	{
		Name: "weapon", Table: "weapon", Label: "武器", BusinessID: "weapon_id", NameField: "name",
		Fields: []Field{
			s("weapon_id", "weapon_id", "武器 ID", 255).req().search(),
			s("name", "name", "名称", 255).req().search(),
			s("image_url", "image_url", "画像 URL", 255),
			// 列名は rarerity（MH-API 側の綴り）。値は「レア8」のような自由形式の文字列
			s("rarity", "rarerity", "レア度", 255),
			s("attack", "attack", "攻撃力", 255),
			s("element_attack", "element_attack", "属性値", 255),
			// 列名は shapness（MH-API 側の綴り）
			s("sharpness", "shapness", "斬れ味", 255),
			s("critical", "critical", "会心率", 255),
			s("description", "description", "説明", 255).text(),
			s("skill_1", "skill_1", "スキル 1", 255),
			s("skill_2", "skill_2", "スキル 2", 255),
		},
	},
	{
		Name: "skill", Table: "skill", Label: "スキル", BusinessID: "skill_id", NameField: "name",
		Fields: []Field{
			s("skill_id", "skill_id", "スキル ID", 10).req().search(),
			s("name", "name", "名称", 255).req().search(),
			s("description", "description", "説明", 500).text().search(),
		},
	},
	{
		Name: "skill_level", Table: "skill_level", Label: "スキルレベル", BusinessID: "skill_level_id", NameField: "skill_level_id",
		Fields: []Field{
			s("skill_level_id", "skill_level_id", "スキルレベル ID", 10).req().search(),
			s("skill_id", "skill_id", "スキル ID", 10).req().ref("skill", "skill_id"),
			min1(i("level", "level", "レベル").req()),
			s("description", "description", "説明", 500).req().text().search(),
		},
	},
	{
		Name: "armor", Table: "armor", Label: "防具", BusinessID: "armor_id", NameField: "name",
		Fields: []Field{
			s("armor_id", "armor_id", "防具 ID", 255).req().search(),
			s("name", "name", "名称", 255).req().search(),
			s("slot", "slot", "スロット", 255),
			i("defense", "defense", "防御力"),
			i("fire_resistance", "fire_resistance", "火耐性"),
			i("water_resistance", "water_resistance", "水耐性"),
			i("lightning_resistance", "lightning_resistance", "雷耐性"),
			i("ice_resistance", "ice_resistance", "氷耐性"),
			i("dragon_resistance", "dragon_resistance", "龍耐性"),
		},
	},
	{
		Name: "armor_skill", Table: "armor_skill", Label: "防具スキル", NameField: "skill_name",
		Fields: []Field{
			s("armor_id", "armor_id", "防具 ID", 255).req().ref("armor", "armor_id"),
			s("skill_id", "skill_id", "スキル ID", 255).req().ref("skill", "skill_id"),
			s("skill_name", "skill_name", "スキル名", 255).req().search(),
		},
	},
	{
		Name: "armor_required_item", Table: "armor_required_item", Label: "防具の必要素材", NameField: "item_name",
		Fields: []Field{
			s("armor_id", "armor_id", "防具 ID", 255).req().ref("armor", "armor_id"),
			s("item_id", "item_id", "アイテム ID", 255).req().ref("item", "item_id"),
			s("item_name", "item_name", "アイテム名", 255).req().search(),
		},
	},
}
