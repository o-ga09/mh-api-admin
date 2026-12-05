package extract

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

func itemSchema(t *testing.T, res *model.Resource) (props map[string]map[string]any, required []string) {
	t.Helper()
	sch := SchemaFor(res)
	cands := sch["properties"].(map[string]any)["candidates"].(map[string]any)
	item := cands["items"].(map[string]any)
	props = map[string]map[string]any{}
	for k, v := range item["properties"].(map[string]any) {
		props[k] = v.(map[string]any)
	}
	if r, ok := item["required"].([]string); ok {
		required = r
	}
	return props, required
}

// 全データ種別について、スキーマの項目・型が model の定義（= DB のテーブル定義の写し）と一致すること。
func TestSchemaFor_MatchesEveryResourceDefinition(t *testing.T) {
	for _, res := range model.Resources() {
		t.Run(res.Name, func(t *testing.T) {
			props, required := itemSchema(t, res)
			if len(props) != len(res.Fields) {
				t.Fatalf("properties = %d, fields = %d", len(props), len(res.Fields))
			}
			for _, f := range res.Fields {
				p, ok := props[f.Name]
				if !ok {
					t.Fatalf("field %s is missing from the schema", f.Name)
				}
				wantType := "string"
				if f.Kind == model.KindInt {
					wantType = "integer"
				}
				if p["type"] != wantType {
					t.Errorf("%s: type = %v, want %s", f.Name, p["type"], wantType)
				}
				if f.Kind == model.KindInt && f.Min != nil && p["minimum"] != *f.Min {
					t.Errorf("%s: minimum = %v, want %d", f.Name, p["minimum"], *f.Min)
				}
				if f.MaxLen > 0 && !strings.Contains(p["description"].(string), "文字以内") {
					t.Errorf("%s: description should mention the length limit", f.Name)
				}
			}
			// 必須は、素材から分かるはずの項目（業務 ID・参照を除く）だけ
			for _, name := range required {
				f, _ := res.Field(name)
				if !f.Required || f.Ref != nil || f.Name == res.BusinessID {
					t.Errorf("%s must not be required in the output schema", name)
				}
			}
			for _, f := range res.Fields {
				if f.Required && f.Ref == nil && f.Name != res.BusinessID && !contains(required, f.Name) {
					t.Errorf("%s should be required in the output schema", f.Name)
				}
			}
		})
	}
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

func TestSchemaFor_IsJSONAndHasEnvelope(t *testing.T) {
	res, _ := model.Lookup("monster")
	b, err := json.Marshal(SchemaFor(res))
	if err != nil {
		t.Fatal(err)
	}
	var back map[string]any
	if err := json.Unmarshal(b, &back); err != nil {
		t.Fatal(err)
	}
	if back["type"] != "object" || back["required"].([]any)[0] != "candidates" {
		t.Fatalf("envelope: %s", b)
	}
}

func TestPrompt_IncludesFieldsAndNote(t *testing.T) {
	res, _ := model.Lookup("weapon")
	p := Prompt(res, " 大剣の一覧です ")
	for _, want := range []string{"weapon", "sharpness", "補足（操作者より）: 大剣の一覧です"} {
		if !strings.Contains(p, want) {
			t.Errorf("prompt lacks %q:\n%s", want, p)
		}
	}
	if strings.Contains(Prompt(res, "  "), "補足") {
		t.Error("an empty note must not add a section")
	}
}

func TestParse(t *testing.T) {
	cases := []struct {
		name    string
		in      string
		want    int
		wantErr bool
	}{
		{"1 件", `{"candidates":[{"name":"リオレウス"}]}`, 1, false},
		{"0 件", `{"candidates":[]}`, 0, false},
		{"複数件", `{"candidates":[{"name":"a"},{"name":"b"}]}`, 2, false},
		{"JSON でない", `これは JSON ではありません`, 0, true},
		{"candidates がない", `{"items":[]}`, 0, true},
		{"candidates が null", `{"candidates":null}`, 0, true},
		{"要素がオブジェクトでない", `{"candidates":["x"]}`, 0, true},
		{"要素が null", `{"candidates":[null]}`, 0, true},
		{"末尾に余計なデータ", `{"candidates":[]} {"candidates":[]}`, 0, true},
		{"途中で切れた出力", `{"candidates":[{"name":"リオ`, 0, true},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got, err := Parse(c.in)
			if (err != nil) != c.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, c.wantErr)
			}
			if len(got) != c.want {
				t.Fatalf("len = %d, want %d", len(got), c.want)
			}
		})
	}
}

func TestParse_KeepsLargeIntegers(t *testing.T) {
	got, err := Parse(`{"candidates":[{"defense":9007199254740993}]}`)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := marshalCandidate(got[0])
	if !strings.Contains(b, "9007199254740993") {
		t.Fatalf("precision lost: %s", b)
	}
}

func TestParse_RejectsTooManyCandidates(t *testing.T) {
	items := strings.Repeat(`{},`, maxCandidates+1)
	if _, err := Parse(`{"candidates":[` + strings.TrimSuffix(items, ",") + `]}`); err == nil {
		t.Fatal("too many candidates must be rejected")
	}
}

// gemini-4-hydrogen は、配列に maxItems を付けた response schema を、項目が 3 つ以上のオブジェクトと組み合わせると
// 「Request contains an invalid argument.」（400）で拒否する（実機で確認）。件数の上限は Parse で守る。
func TestSchemaFor_NoMaxItems(t *testing.T) {
	for _, res := range model.Resources() {
		t.Run(res.Name, func(t *testing.T) {
			cands := SchemaFor(res)["properties"].(map[string]any)["candidates"].(map[string]any)
			if _, ok := cands["maxItems"]; ok {
				t.Errorf("candidates に maxItems を付けてはいけない: %v", cands)
			}
		})
	}
}
