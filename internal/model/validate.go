package model

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"unicode/utf8"
)

// FieldError は 1 項目の検証エラー。
type FieldError struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

// Validate は入力（JSON をデコードした値）を型・必須・長さで検証し、DB に渡す値（API 名 → 値）へ正規化する。
//
//   - partial が false（作成）: 必須項目がすべてあること
//   - partial が true（更新）: 渡された項目だけを検証する。必須項目を null / 空にはできない
//
// 一意性・外部キーの存在・業務 ID の不変は DB を引く必要があるため、service 側で確認する。
func (r *Resource) Validate(in map[string]any, partial bool) (map[string]any, []FieldError) {
	var errs []FieldError
	out := make(map[string]any, len(in))

	for k := range in {
		if _, ok := r.Field(k); !ok {
			errs = append(errs, FieldError{k, "未知の項目です"})
		}
	}
	for i := range r.Fields {
		f := &r.Fields[i]
		raw, present := in[f.Name]
		if !present {
			if f.Required && !partial {
				errs = append(errs, FieldError{f.Name, "必須です"})
			}
			continue
		}
		v, err := f.normalize(raw)
		if err != "" {
			errs = append(errs, FieldError{f.Name, err})
			continue
		}
		out[f.Name] = v
	}
	return out, errs
}

func (f *Field) normalize(raw any) (any, string) {
	if raw == nil {
		if f.Required {
			return nil, "必須です"
		}
		return nil, ""
	}
	switch f.Kind {
	case KindInt:
		n, ok := toInt(raw)
		if !ok {
			return nil, "整数で入力してください"
		}
		if f.Min != nil && n < int64(*f.Min) {
			return nil, fmt.Sprintf("%d 以上で入力してください", *f.Min)
		}
		if n > math.MaxInt32 || n < math.MinInt32 {
			return nil, "値が範囲外です"
		}
		return n, ""
	default:
		str, ok := raw.(string)
		if !ok {
			return nil, "文字列で入力してください"
		}
		if f.Required && strings.TrimSpace(str) == "" {
			return nil, "必須です"
		}
		if n := utf8.RuneCountInString(str); f.MaxLen > 0 && n > f.MaxLen {
			return nil, fmt.Sprintf("%d 文字以内で入力してください（現在 %d 文字）", f.MaxLen, n)
		}
		if f.Digits && !allDigits(str) {
			return nil, "数字のみで入力してください"
		}
		return str, ""
	}
}

func allDigits(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func toInt(v any) (int64, bool) {
	switch n := v.(type) {
	case int:
		return int64(n), true
	case int32:
		return int64(n), true
	case int64:
		return n, true
	case float64:
		if n == math.Trunc(n) && math.Abs(n) < 1<<53 {
			return int64(n), true
		}
	case json.Number:
		if i, err := n.Int64(); err == nil {
			return i, true
		}
	}
	return 0, false
}
