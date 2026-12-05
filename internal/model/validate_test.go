package model

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
)

func mustRes(t *testing.T, name string) *Resource {
	t.Helper()
	r, ok := Lookup(name)
	if !ok {
		t.Fatalf("resource %q not found", name)
	}
	return r
}

func fieldErrs(errs []FieldError) map[string]string {
	m := map[string]string{}
	for _, e := range errs {
		m[e.Field] = e.Message
	}
	return m
}

func TestValidateCreate(t *testing.T) {
	monster := mustRes(t, "monster")
	tests := []struct {
		name    string
		in      map[string]any
		wantErr map[string]bool // 期待するエラー項目
	}{
		{"ok", map[string]any{"monster_id": "m1", "name": "リオレウス"}, nil},
		{"missing required", map[string]any{"name": "x"}, map[string]bool{"monster_id": true}},
		{"empty required", map[string]any{"monster_id": "  ", "name": "x"}, map[string]bool{"monster_id": true}},
		{"null required", map[string]any{"monster_id": "m1", "name": nil}, map[string]bool{"name": true}},
		{"too long id", map[string]any{"monster_id": strings.Repeat("a", 11), "name": "x"}, map[string]bool{"monster_id": true}},
		{"length counts runes", map[string]any{"monster_id": strings.Repeat("あ", 10), "name": "x"}, nil},
		{"wrong type", map[string]any{"monster_id": 1, "name": "x"}, map[string]bool{"monster_id": true}},
		{"unknown field", map[string]any{"monster_id": "m1", "name": "x", "bogus": 1}, map[string]bool{"bogus": true}},
		{"nullable null", map[string]any{"monster_id": "m1", "name": "x", "element": nil}, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, errs := monster.Validate(tt.in, false)
			got := fieldErrs(errs)
			if len(got) != len(tt.wantErr) {
				t.Fatalf("errors = %v, want fields %v", got, tt.wantErr)
			}
			for f := range tt.wantErr {
				if _, ok := got[f]; !ok {
					t.Errorf("expected error on %q, got %v", f, got)
				}
			}
		})
	}
}

func TestValidatePartial(t *testing.T) {
	monster := mustRes(t, "monster")
	out, errs := monster.Validate(map[string]any{"name_en": "Rathalos"}, true)
	if len(errs) != 0 || out["name_en"] != "Rathalos" || len(out) != 1 {
		t.Fatalf("partial update: out=%v errs=%v", out, errs)
	}
	if _, errs := monster.Validate(map[string]any{"name": nil}, true); len(errs) != 1 {
		t.Errorf("setting a required field to null must fail, got %v", errs)
	}
}

func TestValidateInt(t *testing.T) {
	lvl := mustRes(t, "skill_level")
	base := func(level any) map[string]any {
		return map[string]any{"skill_level_id": "l1", "skill_id": "s1", "level": level, "description": "d"}
	}
	for _, ok := range []any{float64(2), int(3), json.Number("4")} {
		if _, errs := lvl.Validate(base(ok), false); len(errs) != 0 {
			t.Errorf("level %v should be valid: %v", ok, errs)
		}
	}
	for _, bad := range []any{float64(0), float64(-1), float64(1.5), "2", true, json.Number("1.5"), float64(math.MaxInt32) + 1, float64(math.MinInt32) - 1} {
		if _, errs := lvl.Validate(base(bad), false); len(errs) == 0 {
			t.Errorf("level %v should be invalid", bad)
		}
	}
	if _, errs := lvl.Validate(base(float64(1)), false); len(errs) != 0 {
		t.Errorf("level 1 (min boundary) should be valid: %v", errs)
	}
	if _, errs := lvl.Validate(base(float64(math.MaxInt32)), false); len(errs) != 0 {
		t.Errorf("MaxInt32 should be valid: %v", errs)
	}
}

func TestValidateDigitsAndText(t *testing.T) {
	r := mustRes(t, "ranking")
	ok := map[string]any{"monster_id": "m1", "ranking": "007", "vote_year": "2024"}
	if _, errs := r.Validate(ok, false); len(errs) != 0 {
		t.Fatalf("unexpected: %v", errs)
	}
	for _, bad := range []string{"", "7a", "１２", "-1", " 7"} {
		in := map[string]any{"monster_id": "m1", "ranking": bad}
		if _, errs := r.Validate(in, false); len(errs) == 0 {
			t.Errorf("ranking %q should be invalid", bad)
		}
	}

	monster := mustRes(t, "monster")
	if _, errs := monster.Validate(map[string]any{
		"monster_id":  "m1",
		"name":        "リオレウス",
		"description": strings.Repeat("火", 255),
	}, false); len(errs) != 0 {
		t.Errorf("255 rune text should be valid: %v", errs)
	}
	if _, errs := monster.Validate(map[string]any{
		"monster_id":  "m1",
		"name":        "リオレウス",
		"description": strings.Repeat("火", 256),
	}, false); len(errs) != 1 {
		t.Errorf("256 rune text should fail: %v", errs)
	}
}

func TestValidateMultipleErrorsAndPartialClear(t *testing.T) {
	monster := mustRes(t, "monster")
	_, errs := monster.Validate(map[string]any{
		"name":    123,
		"element": strings.Repeat("a", 256),
		"unknown": "x",
	}, false)
	got := fieldErrs(errs)
	for _, f := range []string{"monster_id", "name", "element", "unknown"} {
		if _, ok := got[f]; !ok {
			t.Errorf("expected error for %q, got %v", f, got)
		}
	}

	// 部分更新で nullable を null にでき、必須項目は空白も不可
	out, errs := monster.Validate(map[string]any{"element": nil}, true)
	if len(errs) != 0 || out["element"] != nil {
		t.Errorf("nullable null in partial update: out=%v errs=%v", out, errs)
	}
	if _, errs := monster.Validate(map[string]any{"name": "   "}, true); len(errs) != 1 {
		t.Errorf("whitespace required in partial update must fail, got %v", errs)
	}
}

// API 名は MH-API の列名の誤字を持ち込まず、列名は実スキーマのままであること。
func TestTypoColumnsAreMapped(t *testing.T) {
	cases := []struct{ res, api, col string }{
		{"weapon", "rarity", "rarerity"},
		{"weapon", "sharpness", "shapness"},
		{"part", "description", "decription"},
		{"weakness", "part_id", "aprt_id"},
	}
	for _, c := range cases {
		f, ok := mustRes(t, c.res).Field(c.api)
		if !ok || f.Column != c.col {
			t.Errorf("%s.%s should map to column %q, got %+v", c.res, c.api, c.col, f)
		}
	}
}

func TestDefinitionsAreConsistent(t *testing.T) {
	if len(Resources()) != 15 {
		t.Errorf("resources = %d, want 15", len(Resources()))
	}
	for _, r := range Resources() {
		seen := map[string]bool{}
		for _, f := range r.Fields {
			if seen[f.Name] {
				t.Errorf("%s: duplicate field %s", r.Name, f.Name)
			}
			seen[f.Name] = true
			if f.Ref != nil {
				tr, ok := Lookup(f.Ref.Resource)
				if !ok {
					t.Errorf("%s.%s: unknown ref resource %s", r.Name, f.Name, f.Ref.Resource)
				} else if _, ok := tr.Field(f.Ref.Field); !ok {
					t.Errorf("%s.%s: unknown ref field %s.%s", r.Name, f.Name, f.Ref.Resource, f.Ref.Field)
				}
			}
			if f.Kind != KindInt && f.MaxLen == 0 {
				t.Errorf("%s.%s: MaxLen is required", r.Name, f.Name)
			}
		}
		if r.BusinessID != "" {
			if _, ok := r.Field(r.BusinessID); !ok {
				t.Errorf("%s: business id %s is not a field", r.Name, r.BusinessID)
			}
		}
		if _, ok := r.Field(r.NameField); !ok {
			t.Errorf("%s: name field %s is not a field", r.Name, r.NameField)
		}
	}
}
