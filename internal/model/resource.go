// Package model は管理画面が扱うデータ種別の定義と、管理画面専用スキーマのテーブルを持つ。
//
// 本番テーブル（MH-API のスキーマ）は 15 テーブルあり、列の形が揃っているため、
// 構造体を 15 個書かずに Resource の宣言で表す。API 上の名前（Name）と実際の列名（Column）を
// 分けて、MH-API の列名の誤字（rarerity / shapness / decription / aprt_id）を API には出さない。
package model

// Kind は列の型。
type Kind string

const (
	KindString Kind = "string"
	KindText   Kind = "text" // 長めの文章。検証上は string と同じ
	KindInt    Kind = "int"
)

// Ref は他のデータ種別の業務 ID への参照（外部キー相当）。
type Ref struct {
	Resource string // 参照先の Resource.Name
	Field    string // 参照先の Field.Name
}

// Field は 1 つの列の定義。
type Field struct {
	Name       string // API 上の名前
	Column     string // 実際の列名
	Label      string
	Kind       Kind
	Required   bool
	MaxLen     int  // 文字数（varchar(n) の n）
	Min        *int // KindInt の下限
	Digits     bool // 文字列だが数字のみを許す（ranking / vote_year）
	Searchable bool // q の部分一致の対象
	Ref        *Ref
}

// Resource は 1 つのデータ種別（= 本番テーブル 1 つ）。
type Resource struct {
	Name       string // URL 上の名前。テーブル名と同じ
	Table      string
	Label      string
	BusinessID string // 業務 ID の Field.Name。なければ空
	NameField  string // 一覧の表示名に使う Field.Name
	Fields     []Field
}

// Field は API 名から Field を引く。
func (r *Resource) Field(name string) (*Field, bool) {
	for i := range r.Fields {
		if r.Fields[i].Name == name {
			return &r.Fields[i], true
		}
	}
	return nil, false
}

// FieldByColumn は列名から Field を引く。
func (r *Resource) FieldByColumn(col string) (*Field, bool) {
	for i := range r.Fields {
		if r.Fields[i].Column == col {
			return &r.Fields[i], true
		}
	}
	return nil, false
}

var byName = func() map[string]*Resource {
	m := make(map[string]*Resource, len(defs))
	for i := range defs {
		m[defs[i].Name] = &defs[i]
	}
	return m
}()

// Lookup は URL 上の名前から Resource を引く。
func Lookup(name string) (*Resource, bool) {
	r, ok := byName[name]
	return r, ok
}

// Resources は全データ種別を定義順で返す。
func Resources() []*Resource {
	out := make([]*Resource, len(defs))
	for i := range defs {
		out[i] = &defs[i]
	}
	return out
}
