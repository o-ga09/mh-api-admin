package mhdb

import (
	"testing"
	"testing/fstest"
)

// テスト用の最小データ。実データ（カプコンの著作物）はリポジトリに置かないため、形だけ合わせた架空の値を使う。
func fixtureFS() fstest.MapFS {
	return fstest.MapFS{
		"Skill.json": {Data: []byte(`[
  {"game_id": -2125233152, "names": {"ja": "テスト耐性", "en": "Test Resistance"},
   "descriptions": {"ja": "耐性を上げる。\r\nレベルで防御も上がる。"},
   "ranks": [{"level": 1, "descriptions": {"ja": "テスト耐性＋６"}}, {"level": 2, "descriptions": {"ja": "テスト耐性＋１２"}}]},
  {"game_id": 7, "names": {"ja": "#Rejected#"}, "descriptions": {"ja": "x"}, "ranks": []}
]`)},
		"Item.json": {Data: []byte(`[
  {"game_id": 2, "names": {"ja": "テスト薬"}, "descriptions": {"ja": "体力を回復する。"}},
  {"game_id": 3, "names": {"ja": "---"}},
  {"game_id": 26, "names": {"ja": "テスト草"}}
]`)},
		"Armor.json": {Data: []byte(`[
  {"game_id": -2117203456, "names": {"ja": "テストα"}, "rarity": 5, "pieces": [
    {"kind": "head", "names": {"ja": "テストヘルムα"}, "defense": {"base": 36, "max": 76},
     "resistances": {"fire": -3, "water": 1, "thunder": 2, "ice": -1, "dragon": 0}, "slots": [3, 1],
     "skills": {"-2125233152": 2, "999": 1}, "crafting": {"price": 3000, "inputs": {"26": 2, "2": 1, "555": 1}}}
  ]}
]`)},
		"weapons/GreatSword.json": {Data: []byte(`[
  {"game_id": 6, "kind": "great-sword", "names": {"ja": "テスト大剣"}, "descriptions": {"ja": "説明。\r\n二行目。"},
   "sharpness": {"red": 50, "orange": 70, "yellow": 40, "green": 120, "blue": 20, "white": 0, "purple": 0},
   "rarity": 5, "attack_raw": 160, "affinity": 15,
   "specials": [{"kind": "element", "element": "thunder", "raw": 15, "hidden": false}, {"kind": "status", "status": "poison", "raw": 14, "hidden": true}],
   "skills": {"-2125233152": 2}}
]`)},
		"weapons/Bow.json": {Data: []byte(`[
  {"game_id": 6, "kind": "bow", "names": {"ja": "テスト弓"}, "sharpness": null, "rarity": 3, "attack_raw": 100, "affinity": -5, "specials": [], "skills": {}}
]`)},
	}
}

func TestLoad_ReadsAllKinds(t *testing.T) {
	src, err := Load(fixtureFS())
	if err != nil {
		t.Fatal(err)
	}
	if len(src.Skills) != 2 || len(src.Items) != 3 || len(src.Armors) != 1 || len(src.Weapons) != 2 {
		t.Fatalf("counts: skills=%d items=%d armors=%d weapons=%d", len(src.Skills), len(src.Items), len(src.Armors), len(src.Weapons))
	}
	if got := src.Skills[0].Names.JA(); got != "テスト耐性" {
		t.Errorf("skill name = %q", got)
	}
}

func TestLoad_Errors(t *testing.T) {
	tests := []struct {
		name string
		fsys fstest.MapFS
	}{
		{"必須ファイルがない", fstest.MapFS{"Skill.json": {Data: []byte(`[]`)}}},
		{"JSON が壊れている", func() fstest.MapFS {
			f := fixtureFS()
			f["Item.json"] = &fstest.MapFile{Data: []byte(`{`)}
			return f
		}()},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if _, err := Load(tt.fsys); err == nil {
				t.Fatal("error expected")
			}
		})
	}
}
