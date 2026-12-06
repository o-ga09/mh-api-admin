package mhdb

import (
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

func convertFixture(t *testing.T) *Result {
	t.Helper()
	src, err := Load(fixtureFS())
	if err != nil {
		t.Fatal(err)
	}
	return Convert(src)
}

func find(t *testing.T, r *Result, resource, key, want string) map[string]any {
	t.Helper()
	for _, rec := range r.Records {
		if rec.Resource == resource && rec.Values[key] == want {
			return rec.Values
		}
	}
	t.Fatalf("%s %s=%q not found", resource, key, want)
	return nil
}

func count(r *Result, resource string) int {
	n := 0
	for _, rec := range r.Records {
		if rec.Resource == resource {
			n++
		}
	}
	return n
}

func TestConvert_Skill(t *testing.T) {
	r := convertFixture(t)
	// game_id は符号つき 32bit。負の値は符号なしにして 36 進にする（skill_id は varchar(10)）。
	const skillID = "ZVSXKW"
	v := find(t, r, "skill", "skill_id", skillID)
	if v["name"] != "テスト耐性" {
		t.Errorf("name = %v", v["name"])
	}
	if v["description"] != "耐性を上げる。レベルで防御も上がる。" {
		t.Errorf("description = %q (改行を除く)", v["description"])
	}
	if n := count(r, "skill"); n != 1 {
		t.Errorf("無効な名前（#Rejected#）は取り込まない: skill = %d", n)
	}
	lv := find(t, r, "skill_level", "skill_level_id", skillID+"-2")
	if lv["skill_id"] != skillID || lv["level"] != 2 || lv["description"] != "テスト耐性＋１２" {
		t.Errorf("skill_level = %v", lv)
	}
}

func TestConvert_IDLength(t *testing.T) {
	r := convertFixture(t)
	for _, rec := range r.Records {
		switch rec.Resource {
		case "skill", "skill_level", "item":
			id := rec.Values[map[string]string{"skill": "skill_id", "skill_level": "skill_level_id", "item": "item_id"}[rec.Resource]].(string)
			if len(id) > 10 {
				t.Errorf("%s の ID %q は 10 文字を超える", rec.Resource, id)
			}
		}
	}
}

func TestConvert_Item(t *testing.T) {
	r := convertFixture(t)
	if n := count(r, "item"); n != 2 {
		t.Fatalf("item = %d（'---' は除く）", n)
	}
	v := find(t, r, "item", "item_id", "2")
	if v["name"] != "テスト薬" {
		t.Errorf("name = %v", v["name"])
	}
	if _, ok := v["monster_id"]; ok {
		t.Error("モンスターは取り込まない")
	}
}

func TestConvert_Armor(t *testing.T) {
	r := convertFixture(t)
	const armorID2 = "100L1C0-head"
	v := find(t, r, "armor", "armor_id", armorID2)
	want := map[string]any{
		"armor_id": armorID2, "name": "テストヘルムα", "slot": "③①", "defense": 36,
		"fire_resistance": -3, "water_resistance": 1, "lightning_resistance": 2, "ice_resistance": -1, "dragon_resistance": 0,
	}
	if !reflect.DeepEqual(v, want) {
		t.Errorf("armor = %v\nwant  %v", v, want)
	}

	as := find(t, r, "armor_skill", "armor_id", armorID2)
	if as["skill_name"] != "テスト耐性LV2" {
		t.Errorf("armor_skill = %v", as)
	}
	if n := count(r, "armor_skill"); n != 1 {
		t.Errorf("存在しないスキル(999)は除く: armor_skill = %d", n)
	}
	if n := count(r, "armor_required_item"); n != 2 {
		t.Errorf("存在しない素材(555)は除く: armor_required_item = %d", n)
	}
	if !hasWarning(r, "999") || !hasWarning(r, "555") {
		t.Errorf("参照切れは警告に残す: %v", r.Warnings)
	}
}

func TestConvert_Weapon(t *testing.T) {
	r := convertFixture(t)
	// 武器の game_id は武器種をまたいで重複するため、種類をつけてユニークにする。
	gs := find(t, r, "weapon", "weapon_id", "great-sword-6")
	want := map[string]any{
		"weapon_id": "great-sword-6", "name": "テスト大剣", "rarity": "レア5", "attack": "160",
		"element_attack": "雷 15", "sharpness": "赤50 橙70 黄40 緑120 青20", "critical": "15%",
		"description": "説明。二行目。", "skill_1": "テスト耐性LV2",
	}
	if !reflect.DeepEqual(gs, want) {
		t.Errorf("weapon = %v\nwant   %v", gs, want)
	}
	bow := find(t, r, "weapon", "weapon_id", "bow-6")
	if _, ok := bow["sharpness"]; ok {
		t.Errorf("斬れ味のない武器は sharpness を持たない: %v", bow)
	}
	if bow["critical"] != "-5%" {
		t.Errorf("critical = %v", bow["critical"])
	}
}

func TestConvert_Deterministic(t *testing.T) {
	a, b := convertFixture(t), convertFixture(t)
	if !reflect.DeepEqual(a.Records, b.Records) {
		t.Error("同じ入力から同じ順序の結果にする（再実行・差分確認のため）")
	}
}

func TestCleanText(t *testing.T) {
	tests := []struct{ name, in, want string }{
		{"CRLF を除く", "a\r\nb", "ab"},
		{"LF を除く", "a\nb", "ab"},
		{"前後の空白", "  a ", "a"},
		{"空", "", ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := cleanText(tt.in); got != tt.want {
				t.Errorf("cleanText(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

func TestValidName(t *testing.T) {
	for in, want := range map[string]bool{"回復薬": true, "": false, "-": false, "---": false, "#Rejected#": false, "  ": false} {
		if got := validName(in); got != want {
			t.Errorf("validName(%q) = %v, want %v", in, got, want)
		}
	}
}

func hasWarning(r *Result, sub string) bool {
	for _, w := range r.Warnings {
		if strings.Contains(w, sub) {
			return true
		}
	}
	return false
}

// 実データ（MHDB_DIR に output/merged 相当のディレクトリ）があるときだけ、変換結果が項目定義に通ることを確かめる。
// 実データはカプコンの著作物でリポジトリに置かないため、CI では実行されない。
func TestConvert_RealData(t *testing.T) {
	dir := os.Getenv("MHDB_DIR")
	if dir == "" {
		t.Skip("MHDB_DIR is not set; skipping real data check")
	}
	src, err := Load(os.DirFS(dir))
	if err != nil {
		t.Fatal(err)
	}
	r := Convert(src)
	if len(r.Warnings) > 0 {
		t.Errorf("warnings: %d (first: %s)", len(r.Warnings), r.Warnings[0])
	}
	seen := map[string]bool{}
	bad := 0
	for _, rec := range r.Records {
		res, ok := model.Lookup(rec.Resource)
		if !ok {
			t.Fatalf("unknown resource %q", rec.Resource)
		}
		if _, errs := res.Validate(rec.Values, false); len(errs) > 0 {
			if bad++; bad <= 5 {
				t.Errorf("%s %v: %v", rec.Resource, rec.Values, errs)
			}
		}
		key := rec.Resource + "/"
		if res.BusinessID != "" {
			key += rec.Values[res.BusinessID].(string)
		} else {
			key += fmt.Sprint(rec.Values)
		}
		if seen[key] {
			t.Errorf("duplicate %s", key)
		}
		seen[key] = true
	}
	if bad > 0 {
		t.Errorf("validation errors: %d / %d", bad, len(r.Records))
	}
}
