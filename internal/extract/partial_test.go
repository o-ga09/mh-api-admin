package extract

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestParsePartial(t *testing.T) {
	f := func(v float64) *float64 { return &v }
	box := func(a, b, c, d int) *[4]int { v := [4]int{a, b, c, d}; return &v }
	tests := []struct {
		name string
		in   string
		want []PartialCandidate
	}{
		{"空", ``, nil},
		{"配列の前", `{"candi`, nil},
		{"候補の開始だけ", `{"candidates":[{`, []PartialCandidate{{Fields: map[string]any{}}}},
		{"閉じた項目だけ（途中の文字列は含めない）", `{"candidates":[{"name":"ネフィ","part":"頭`,
			[]PartialCandidate{{Fields: map[string]any{"name": "ネフィ"}}}},
		{"数値は区切りが見えてから", `{"candidates":[{"name":"a","rare":8`,
			[]PartialCandidate{{Fields: map[string]any{"name": "a"}}}},
		{"数値の確定", `{"candidates":[{"name":"a","rare":8,`,
			[]PartialCandidate{{Fields: map[string]any{"name": "a", "rare": jn("8")}}}},
		{"閉じた候補と次の候補", `{"candidates":[{"name":"a","timestampSec":1.5},{"name":"b"`,
			[]PartialCandidate{
				{Fields: map[string]any{"name": "a"}, Closed: true, Sec: f(1.5)},
				{Fields: map[string]any{"name": "b"}},
			}},
		{"bbox の読み取りと不正値の無視", `{"candidates":[{"name":"a","bbox":[80,560,920,950],"timestampSec":2.0},{"name":"b","bbox":[900,100,100,200]},{"name":"c","bbox":[10,20`,
			[]PartialCandidate{
				{Fields: map[string]any{"name": "a"}, Closed: true, Sec: f(2.0), BBox: box(80, 560, 920, 950)},
				{Fields: map[string]any{"name": "b"}, Closed: true},
				{Fields: map[string]any{"name": "c"}},
			}},
		{"エスケープ", `{"candidates":[{"name":"a\"b","x":1}]}`,
			[]PartialCandidate{{Fields: map[string]any{"name": `a"b`, "x": jn("1")}, Closed: true}}},
		{"空の配列", `{"candidates":[]}`, nil},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ParsePartial(tt.in)
			if !reflect.DeepEqual(got, tt.want) {
				t.Errorf("got %#v, want %#v", got, tt.want)
			}
		})
	}
}

func TestLastSec(t *testing.T) {
	a, b := 1.0, 2.0
	if got := LastSec([]PartialCandidate{{Sec: &a}, {}, {Sec: &b}, {}}); got == nil || *got != 2 {
		t.Errorf("got %v", got)
	}
	if LastSec(nil) != nil {
		t.Error("want nil")
	}
}

func jn(s string) json.Number { return json.Number(s) }
