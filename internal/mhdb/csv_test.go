package mhdb

import (
	"bytes"
	"encoding/csv"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

func parse(t *testing.T, s string) [][]string {
	t.Helper()
	rows, err := csv.NewReader(strings.NewReader(s)).ReadAll()
	if err != nil {
		t.Fatalf("parse csv: %v\n%s", err, s)
	}
	return rows
}

func TestWriteCSV(t *testing.T) {
	res, _ := model.Lookup("skill_level")
	tests := []struct {
		name string
		rows []map[string]any
		want [][]string
	}{
		{
			"ヘッダは項目定義の順で、無い値は空セル",
			[]map[string]any{{"skill_level_id": "S1-1", "skill_id": "S1", "level": 1, "description": "攻撃+3"}},
			[][]string{{"skill_level_id", "skill_id", "level", "description"}, {"S1-1", "S1", "1", "攻撃+3"}},
		},
		{
			"カンマ・引用符・改行を含む値は引用して壊さない",
			[]map[string]any{{"skill_level_id": "S1-2", "skill_id": "S1", "level": 2, "description": "a,\"b\"\nc"}},
			[][]string{{"skill_level_id", "skill_id", "level", "description"}, {"S1-2", "S1", "2", "a,\"b\"\nc"}},
		},
		{
			"行がなくてもヘッダは出す",
			nil,
			[][]string{{"skill_level_id", "skill_id", "level", "description"}},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var buf bytes.Buffer
			if err := WriteCSV(&buf, res, tt.rows); err != nil {
				t.Fatal(err)
			}
			if got := parse(t, buf.String()); !reflect.DeepEqual(got, tt.want) {
				t.Errorf("got  %q\nwant %q", got, tt.want)
			}
		})
	}
}

func TestWriteCSV_UnknownField(t *testing.T) {
	res, _ := model.Lookup("skill")
	err := WriteCSV(&bytes.Buffer{}, res, []map[string]any{{"skill_id": "S1", "nope": "x"}})
	if err == nil || !strings.Contains(err.Error(), "nope") {
		t.Fatalf("err = %v, want unknown field", err)
	}
}

func TestWriteDir(t *testing.T) {
	r := convertFixture(t)
	dir := t.TempDir()
	counts, err := WriteDir(dir, r.Records)
	if err != nil {
		t.Fatal(err)
	}
	if counts["skill"] != 1 || counts["armor_skill"] != 1 || counts["weapon"] != 2 {
		t.Errorf("counts = %v", counts)
	}
	b, err := os.ReadFile(filepath.Join(dir, "skill.csv"))
	if err != nil {
		t.Fatal(err)
	}
	rows := parse(t, string(b))
	if len(rows) != 2 || rows[1][0] != "ZVSXKW" || rows[1][1] != "テスト耐性" {
		t.Errorf("skill.csv = %q", rows)
	}
	// モンスターなど、変換結果にない種別のファイルは作らない
	if _, err := os.Stat(filepath.Join(dir, "monster.csv")); !os.IsNotExist(err) {
		t.Errorf("monster.csv must not exist: %v", err)
	}
}

func TestWriteDir_RefusesOverwrite(t *testing.T) {
	r := convertFixture(t)
	dir := t.TempDir()
	if _, err := WriteDir(dir, r.Records); err != nil {
		t.Fatal(err)
	}
	if _, err := WriteDir(dir, r.Records); err == nil {
		t.Fatal("既存のファイルは上書きしない")
	}
}
