package csvimport

import (
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

func res(t *testing.T, name string) *model.Resource {
	t.Helper()
	r, ok := model.Lookup(name)
	if !ok {
		t.Fatalf("unknown resource %q", name)
	}
	return r
}

func TestParse_OK(t *testing.T) {
	tests := []struct {
		name     string
		resource string
		csv      string
		want     []map[string]any
	}{
		{
			"ヘッダの順は問わず、空セルは値なし",
			"skill",
			"name,skill_id,description\n攻撃,S1,\n防御,S2,防御力が上がる\n",
			[]map[string]any{{"skill_id": "S1", "name": "攻撃"}, {"skill_id": "S2", "name": "防御", "description": "防御力が上がる"}},
		},
		{
			"整数項目は数値にする",
			"skill_level",
			"skill_level_id,skill_id,level,description\nS1-2,S1,2,攻撃+6\n",
			[]map[string]any{{"skill_level_id": "S1-2", "skill_id": "S1", "level": 2, "description": "攻撃+6"}},
		},
		{
			"引用符・カンマ・セル内の改行",
			"skill",
			"skill_id,name,description\nS1,攻撃,\"a,\"\"b\"\"\nc\"\n",
			[]map[string]any{{"skill_id": "S1", "name": "攻撃", "description": "a,\"b\"\nc"}},
		},
		{
			"Excel の BOM と CRLF",
			"skill",
			"\ufeffskill_id,name\r\nS1,攻撃\r\n",
			[]map[string]any{{"skill_id": "S1", "name": "攻撃"}},
		},
		{
			"一部の項目だけの列でもよい（必須が揃っていれば）",
			"item",
			"item_id,name\nI1,回復薬\n",
			[]map[string]any{{"item_id": "I1", "name": "回復薬"}},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := Parse(res(t, tt.resource), strings.NewReader(tt.csv))
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, tt.want) {
				t.Errorf("got  %v\nwant %v", got, tt.want)
			}
		})
	}
}

func TestParse_Errors(t *testing.T) {
	tests := []struct {
		name     string
		resource string
		csv      string
		want     string // 項目名またはメッセージに含まれる文字列
	}{
		{"空のファイル", "skill", "", "ヘッダ"},
		{"データ行がない", "skill", "skill_id,name\n", "データ行"},
		{"未知の列", "skill", "skill_id,name,nope\nS1,攻撃,x\n", "nope"},
		{"列の重複", "skill", "skill_id,name,name\nS1,a,b\n", "name"},
		{"必須の列がない", "skill", "skill_id,description\nS1,x\n", "name"},
		{"整数でない", "skill_level", "skill_level_id,skill_id,level,description\nS1-1,S1,abc,x\n", "level"},
		{"列数が違う", "skill", "skill_id,name\nS1\n", "行 2"},
		{"閉じていない引用符", "skill", "skill_id,name\nS1,\"攻撃\n", "行"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := Parse(res(t, tt.resource), strings.NewReader(tt.csv))
			var ve *service.ValidationError
			if !errors.As(err, &ve) {
				t.Fatalf("err = %v, want *service.ValidationError", err)
			}
			var all []string
			for _, f := range ve.Fields {
				all = append(all, f.Field+" "+f.Message)
			}
			if !strings.Contains(strings.Join(all, "\n"), tt.want) {
				t.Errorf("errors %q lack %q", all, tt.want)
			}
		})
	}
}

func TestParse_RowErrorsAreCapped(t *testing.T) {
	var b strings.Builder
	b.WriteString("skill_level_id,skill_id,level,description\n")
	for range 100 {
		b.WriteString("a,b,x,d\n")
	}
	_, err := Parse(res(t, "skill_level"), strings.NewReader(b.String()))
	var ve *service.ValidationError
	if !errors.As(err, &ve) {
		t.Fatalf("err = %v", err)
	}
	if len(ve.Fields) > maxErrors+1 { // 打ち切りを知らせる 1 件を含む
		t.Errorf("errors = %d, want <= %d", len(ve.Fields), maxErrors+1)
	}
}

func TestParse_TooManyRows(t *testing.T) {
	var b strings.Builder
	b.WriteString("skill_id,name\n")
	for i := range MaxRows + 1 {
		b.WriteString("S" + strings.Repeat("x", 1) + string(rune('a'+i%26)) + ",n\n")
	}
	_, err := Parse(res(t, "skill"), strings.NewReader(b.String()))
	var ve *service.ValidationError
	if !errors.As(err, &ve) {
		t.Fatalf("err = %v, want too many rows", err)
	}
}

// CSV_DIR に、cmd/mhdb-import が書いた CSV（<データ種別>.csv）があるときだけ、全件が取り込める形式で、項目定義にも通ることを確かめる。
// 実データはカプコンの著作物でリポジトリに置かないため、CI では実行されない。
func TestParse_RealCSV(t *testing.T) {
	dir := os.Getenv("CSV_DIR")
	if dir == "" {
		t.Skip("CSV_DIR is not set; skipping real CSV check")
	}
	files, err := filepath.Glob(filepath.Join(dir, "*.csv"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no csv files in %s: %v", dir, err)
	}
	for _, f := range files {
		name := strings.TrimSuffix(filepath.Base(f), ".csv")
		t.Run(name, func(t *testing.T) {
			fh, err := os.Open(f)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = fh.Close() }()
			rows, err := Parse(res(t, name), fh)
			if err != nil {
				t.Fatal(err)
			}
			bad := 0
			for _, row := range rows {
				if _, errs := res(t, name).Validate(row, false); len(errs) > 0 {
					if bad++; bad <= 3 {
						t.Errorf("%v: %v", row, errs)
					}
				}
			}
			t.Logf("%s: %d rows, %d invalid", name, len(rows), bad)
		})
	}
}
