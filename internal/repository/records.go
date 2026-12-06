// Package repository は GORM でのテーブル操作。接続（Read / Write / トランザクション）は呼び出し側が渡す。
package repository

import (
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

const (
	DefaultPageSize = 20
	MaxPageSize     = 100
)

// ListQuery は一覧の条件。Filters / Sort のキーは API 名。
type ListQuery struct {
	Q              string
	Filters        map[string]string
	IncludeDeleted bool
	Sort           string // 項目名。先頭 "-" で降順。空なら id 昇順
	Page           int
	PageSize       int
}

func (q ListQuery) normalized() ListQuery {
	if q.Page < 1 {
		q.Page = 1
	}
	if q.PageSize < 1 {
		q.PageSize = DefaultPageSize
	}
	if q.PageSize > MaxPageSize {
		q.PageSize = MaxPageSize
	}
	return q
}

// Records は本番テーブルへの汎用アクセス。
type Records struct{}

func (Records) columns(res *model.Resource) []string {
	cols := []string{"id", "created_at", "updated_at", "deleted_at"}
	for _, f := range res.Fields {
		cols = append(cols, f.Column)
	}
	return cols
}

// List は条件に合う行とその総数を返す。
func (r Records) List(db *gorm.DB, res *model.Resource, q ListQuery) ([]model.Record, int64, error) {
	q = q.normalized()
	tx := db.Table(res.Table)
	if !q.IncludeDeleted {
		tx = tx.Where("deleted_at IS NULL")
	}
	for name, v := range q.Filters {
		f, ok := res.Field(name)
		if !ok {
			return nil, 0, fmt.Errorf("unknown filter field %q", name)
		}
		tx = tx.Where("`"+f.Column+"` = ?", v)
	}
	if q.Q != "" {
		var conds []string
		var args []any
		like := "%" + escapeLike(q.Q) + "%"
		for _, f := range res.Fields {
			if f.Searchable {
				conds = append(conds, "`"+f.Column+"` LIKE ?")
				args = append(args, like)
			}
		}
		if len(conds) > 0 {
			tx = tx.Where("("+strings.Join(conds, " OR ")+")", args...)
		}
	}

	var total int64
	if err := tx.Count(&total).Error; err != nil {
		return nil, 0, err
	}

	order := "id ASC"
	if q.Sort != "" {
		name, dir := strings.TrimPrefix(q.Sort, "-"), "ASC"
		if strings.HasPrefix(q.Sort, "-") {
			dir = "DESC"
		}
		if name == "id" {
			order = "id " + dir
		} else if f, ok := res.Field(name); ok {
			order = "`" + f.Column + "` " + dir + ", id ASC"
		} else {
			return nil, 0, fmt.Errorf("unknown sort field %q", name)
		}
	}

	var rows []map[string]any
	err := tx.Select(r.columns(res)).Order(order).
		Limit(q.PageSize).Offset((q.Page - 1) * q.PageSize).Find(&rows).Error
	if err != nil {
		return nil, 0, err
	}
	out := make([]model.Record, 0, len(rows))
	for _, row := range rows {
		out = append(out, toRecord(res, row))
	}
	return out, total, nil
}

// Get は id で 1 行引く。論理削除済みは includeDeleted のときだけ返す。見つからなければ gorm.ErrRecordNotFound。
func (r Records) Get(db *gorm.DB, res *model.Resource, id uint64, includeDeleted bool) (*model.Record, error) {
	tx := db.Table(res.Table).Select(r.columns(res)).Where("id = ?", id)
	if !includeDeleted {
		tx = tx.Where("deleted_at IS NULL")
	}
	var rows []map[string]any
	if err := tx.Limit(1).Find(&rows).Error; err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, gorm.ErrRecordNotFound
	}
	rec := toRecord(res, rows[0])
	return &rec, nil
}

// Insert は 1 行追加し、採番された id を返す。vals のキーは API 名。
func (Records) Insert(tx *gorm.DB, res *model.Resource, vals map[string]any) (uint64, error) {
	now := time.Now().UTC()
	row := map[string]any{"created_at": now, "updated_at": now}
	for name, v := range vals {
		f, ok := res.Field(name)
		if !ok {
			return 0, fmt.Errorf("unknown field %q", name)
		}
		row[f.Column] = v
	}
	if err := tx.Table(res.Table).Create(row).Error; err != nil {
		return 0, err
	}
	var id uint64
	if err := tx.Raw("SELECT LAST_INSERT_ID()").Scan(&id).Error; err != nil {
		return 0, err
	}
	return id, nil
}

// Update は渡された項目だけを更新する。論理削除済みの行は更新しない。更新した行数を返す。
func (Records) Update(tx *gorm.DB, res *model.Resource, id uint64, vals map[string]any) (int64, error) {
	row := map[string]any{"updated_at": time.Now().UTC()}
	for name, v := range vals {
		f, ok := res.Field(name)
		if !ok {
			return 0, fmt.Errorf("unknown field %q", name)
		}
		row[f.Column] = v
	}
	r := tx.Table(res.Table).Where("id = ? AND deleted_at IS NULL", id).Updates(row)
	return r.RowsAffected, r.Error
}

// SoftDelete は deleted_at を設定する（物理削除はしない。ADR-0003）。
func (Records) SoftDelete(tx *gorm.DB, res *model.Resource, id uint64) (int64, error) {
	now := time.Now().UTC()
	r := tx.Table(res.Table).Where("id = ? AND deleted_at IS NULL", id).
		Updates(map[string]any{"deleted_at": now, "updated_at": now})
	return r.RowsAffected, r.Error
}

// Exists は未削除の行に field = value があるかを返す。excludeID が 0 でなければその行は除く。
// 排他が要る確認（一意性）は、書き込みトランザクションの中の tx で呼ぶこと。
func (Records) Exists(db *gorm.DB, res *model.Resource, field string, value any, excludeID uint64) (bool, error) {
	f, ok := res.Field(field)
	if !ok {
		return false, fmt.Errorf("unknown field %q", field)
	}
	tx := db.Table(res.Table).Where("deleted_at IS NULL").Where("`"+f.Column+"` = ?", value)
	if excludeID != 0 {
		tx = tx.Where("id <> ?", excludeID)
	}
	var n int64
	if err := tx.Limit(1).Count(&n).Error; err != nil {
		return false, err
	}
	return n > 0, nil
}

// FindBy は、未削除の行のうち field = value の 1 行を返す。なければ nil（エラーではない）。
func (r Records) FindBy(db *gorm.DB, res *model.Resource, field string, value any) (*model.Record, error) {
	f, ok := res.Field(field)
	if !ok {
		return nil, fmt.Errorf("unknown field %q", field)
	}
	var rows []map[string]any
	err := db.Table(res.Table).Select(r.columns(res)).Where("deleted_at IS NULL").Where("`"+f.Column+"` = ?", value).Order("id").Limit(1).Find(&rows).Error
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	rec := toRecord(res, rows[0])
	return &rec, nil
}

// ExistsRow は、vals の全項目（API 名 → 値）が一致する未削除の行があるかを返す。
// 業務 ID を持たない関連テーブルで、同じ行の二重登録を避けるために使う。vals が空なら false。
func (Records) ExistsRow(db *gorm.DB, res *model.Resource, vals map[string]any) (bool, error) {
	if len(vals) == 0 {
		return false, nil
	}
	tx := db.Table(res.Table).Where("deleted_at IS NULL")
	for name, v := range vals {
		f, ok := res.Field(name)
		if !ok {
			return false, fmt.Errorf("unknown field %q", name)
		}
		tx = tx.Where("`"+f.Column+"` = ?", v)
	}
	var n int64
	if err := tx.Limit(1).Count(&n).Error; err != nil {
		return false, err
	}
	return n > 0, nil
}

func toRecord(res *model.Resource, row map[string]any) model.Record {
	rec := model.Record{Values: make(map[string]any, len(res.Fields))}
	if v, ok := asInt64(row["id"]); ok {
		rec.ID = uint64(v)
	}
	rec.CreatedAt = asTime(row["created_at"])
	rec.UpdatedAt = asTime(row["updated_at"])
	rec.DeletedAt = asTime(row["deleted_at"])
	for _, f := range res.Fields {
		rec.Values[f.Name] = normalizeValue(f.Kind, row[f.Column])
	}
	return rec
}

func normalizeValue(kind model.Kind, v any) any {
	switch x := v.(type) {
	case nil:
		return nil
	case []byte:
		if kind == model.KindInt {
			if n, ok := asInt64(x); ok {
				return n
			}
		}
		return string(x)
	default:
		if kind == model.KindInt {
			if n, ok := asInt64(v); ok {
				return n
			}
		}
		return x
	}
}

func asInt64(v any) (int64, bool) {
	switch n := v.(type) {
	case int64:
		return n, true
	case int32:
		return int64(n), true
	case int:
		return int64(n), true
	case uint64:
		return int64(n), true
	case uint32:
		return int64(n), true
	case []byte:
		var i int64
		if _, err := fmt.Sscan(string(n), &i); err == nil {
			return i, true
		}
	}
	return 0, false
}

func asTime(v any) *time.Time {
	switch t := v.(type) {
	case time.Time:
		u := t.UTC()
		return &u
	case *time.Time:
		if t == nil {
			return nil
		}
		u := t.UTC()
		return &u
	}
	return nil
}

func escapeLike(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}
