package testdb

import (
	"sort"
	"testing"

	gormmysql "gorm.io/driver/mysql"
	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

func columnsOf(t *testing.T, g *gorm.DB, schema, table string) []string {
	t.Helper()
	var cols []string
	err := g.Raw("SELECT column_name FROM information_schema.columns WHERE table_schema = ? AND table_name = ?", schema, table).Scan(&cols).Error
	if err != nil {
		t.Fatal(err)
	}
	sort.Strings(cols)
	return cols
}

func contains(ss []string, s string) bool {
	for _, x := range ss {
		if x == s {
			return true
		}
	}
	return false
}

// AutoMigrate が、MH-API の実スキーマの列名（誤字を含む）と同じ列を作ること。
func TestAutoMigrateCreatesMHAPIColumnNames(t *testing.T) {
	env := New(t)
	g, schema := env.Conns.Read, env.Config.DB.Name

	// 実スキーマの綴り（誤字）がある。モデルが正しい綴りに「直されて」いないこと。
	for _, c := range []struct{ table, real, fixed string }{
		{"weapon", "rarerity", "rarity"},
		{"weapon", "shapness", "sharpness"},
		{"part", "decription", "description"},
		{"weakness", "aprt_id", "part_id"},
	} {
		cols := columnsOf(t, g, schema, c.table)
		if !contains(cols, c.real) {
			t.Errorf("%s.%s がない（MH-API の実スキーマの列名）", c.table, c.real)
		}
		if contains(cols, c.fixed) {
			t.Errorf("%s.%s がある（実スキーマにない綴り）", c.table, c.fixed)
		}
	}

	// 全データ種別について、列の集合が「基本 4 列 + 定義の Column」と一致する。
	for _, r := range model.Resources() {
		want := []string{"id", "created_at", "updated_at", "deleted_at"}
		for _, f := range r.Fields {
			want = append(want, f.Column)
		}
		sort.Strings(want)
		got := columnsOf(t, g, schema, r.Table)
		if len(got) != len(want) {
			t.Errorf("%s: columns = %v, want %v", r.Table, got, want)
			continue
		}
		for i := range got {
			if got[i] != want[i] {
				t.Errorf("%s: columns = %v, want %v", r.Table, got, want)
				break
			}
		}
	}
}

// テスト用・ローカル用の名前でない DB（本番の DB 名など）には、何も作らず拒否する。
func TestAutoMigrateRefusesNonTestDatabase(t *testing.T) {
	env := New(t)
	name := "mh_api_guard_" + randHex(4)
	if _, err := env.Root.Exec("CREATE DATABASE `" + name + "`"); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = env.Root.Exec("DROP DATABASE IF EXISTS `" + name + "`") })

	cfg := env.RootCfg.Clone()
	cfg.DBName = name
	g, err := gorm.Open(gormmysql.Open(cfg.FormatDSN()), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if sqlDB, err := g.DB(); err == nil {
		t.Cleanup(func() { _ = sqlDB.Close() })
	}
	if err := AutoMigrateMHAPI(g); err == nil {
		t.Fatal("AutoMigrateMHAPI succeeded on a non-test database")
	}
	var n int64
	if err := g.Raw("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = ?", name).Scan(&n).Error; err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Errorf("tables created in refused database: %d", n)
	}
}
