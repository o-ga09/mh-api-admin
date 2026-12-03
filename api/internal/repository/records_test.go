package repository_test

import (
	"fmt"
	"testing"

	"github.com/o-ga09/mh-api-admin/api/internal/model"
	"github.com/o-ga09/mh-api-admin/api/internal/repository"
	"github.com/o-ga09/mh-api-admin/api/internal/testdb"
)

func TestRecordsCRUD(t *testing.T) {
	env := testdb.New(t)
	var repo repository.Records
	monster, _ := model.Lookup("monster")
	w, r := env.Conns.Write, env.Conns.Read

	id, err := repo.Insert(w, monster, map[string]any{"monster_id": "m1", "name": "リオレウス", "name_en": "Rathalos", "element": nil})
	if err != nil || id == 0 {
		t.Fatalf("insert: id=%d err=%v", id, err)
	}
	rec, err := repo.Get(r, monster, id, false)
	if err != nil {
		t.Fatal(err)
	}
	if rec.Values["name"] != "リオレウス" || rec.Values["element"] != nil || rec.CreatedAt == nil || rec.DeletedAt != nil {
		t.Fatalf("unexpected record: %+v", rec)
	}

	if n, err := repo.Update(w, monster, id, map[string]any{"name_en": "Rathalos Prime"}); err != nil || n != 1 {
		t.Fatalf("update: n=%d err=%v", n, err)
	}
	rec, _ = repo.Get(r, monster, id, false)
	if rec.Values["name_en"] != "Rathalos Prime" || rec.Values["name"] != "リオレウス" {
		t.Fatalf("partial update must keep other fields: %+v", rec.Values)
	}

	if n, err := repo.SoftDelete(w, monster, id); err != nil || n != 1 {
		t.Fatalf("delete: n=%d err=%v", n, err)
	}
	if _, err := repo.Get(r, monster, id, false); err == nil {
		t.Fatal("soft-deleted row must be hidden by default")
	}
	if rec, err := repo.Get(r, monster, id, true); err != nil || rec.DeletedAt == nil {
		t.Fatalf("includeDeleted: rec=%+v err=%v", rec, err)
	}
	if n, _ := repo.Update(w, monster, id, map[string]any{"name": "x"}); n != 0 {
		t.Fatal("update of soft-deleted row must affect nothing")
	}
	if n, _ := repo.SoftDelete(w, monster, id); n != 0 {
		t.Fatal("double delete must affect nothing")
	}
}

func TestRecordsTypedColumnsAndTypoMapping(t *testing.T) {
	env := testdb.New(t)
	var repo repository.Records
	w, r := env.Conns.Write, env.Conns.Read

	weapon, _ := model.Lookup("weapon")
	id, err := repo.Insert(w, weapon, map[string]any{"weapon_id": "w1", "name": "ホープブレイド", "rarity": "レア1", "sharpness": "赤"})
	if err != nil {
		t.Fatal(err)
	}
	var raw struct{ Rarerity, Shapness string }
	if err := env.Root.QueryRow("SELECT rarerity, shapness FROM `"+env.Config.DB.Name+"`.weapon WHERE id = ?", id).Scan(&raw.Rarerity, &raw.Shapness); err != nil {
		t.Fatal(err)
	}
	if raw.Rarerity != "レア1" || raw.Shapness != "赤" {
		t.Fatalf("typo columns were not written: %+v", raw)
	}
	rec, _ := repo.Get(r, weapon, id, false)
	if rec.Values["rarity"] != "レア1" || rec.Values["sharpness"] != "赤" {
		t.Fatalf("API names expected: %+v", rec.Values)
	}

	armor, _ := model.Lookup("armor")
	aid, err := repo.Insert(w, armor, map[string]any{"armor_id": "a1", "name": "レウスヘルム", "defense": int64(100), "fire_resistance": int64(-10)})
	if err != nil {
		t.Fatal(err)
	}
	arec, _ := repo.Get(r, armor, aid, false)
	if arec.Values["defense"] != int64(100) || arec.Values["fire_resistance"] != int64(-10) || arec.Values["ice_resistance"] != nil {
		t.Fatalf("int columns: %+v", arec.Values)
	}
}

func TestRecordsListSearchFilterPaging(t *testing.T) {
	env := testdb.New(t)
	var repo repository.Records
	monster, _ := model.Lookup("monster")
	w, r := env.Conns.Write, env.Conns.Read
	var firstID uint64
	for i := 1; i <= 25; i++ {
		el := "火"
		if i%2 == 0 {
			el = "水"
		}
		id, err := repo.Insert(w, monster, map[string]any{"monster_id": fmt.Sprintf("m%02d", i), "name": fmt.Sprintf("モンスター%02d", i), "element": el})
		if err != nil {
			t.Fatal(err)
		}
		if i == 1 {
			firstID = id
		}
	}
	if _, err := repo.Insert(w, monster, map[string]any{"monster_id": "pct", "name": "100%_special"}); err != nil {
		t.Fatal(err)
	}
	// 1 件論理削除
	if n, err := repo.SoftDelete(w, monster, firstID); err != nil || n != 1 {
		t.Fatalf("n=%d err=%v", n, err)
	}

	rows, total, err := repo.List(r, monster, repository.ListQuery{Page: 2, PageSize: 10})
	if err != nil || total != 25 || len(rows) != 10 {
		t.Fatalf("paging: total=%d rows=%d err=%v", total, len(rows), err)
	}
	if rows[0].ID != firstID+11 { // 論理削除した先頭を除いた 11 件目
		t.Errorf("page 2 should start at id %d, got %d", firstID+11, rows[0].ID)
	}
	if _, total, _ = repo.List(r, monster, repository.ListQuery{IncludeDeleted: true}); total != 26 {
		t.Errorf("includeDeleted total = %d", total)
	}
	if _, total, _ = repo.List(r, monster, repository.ListQuery{Q: "モンスター1"}); total != 10 { // 10..19（01 は削除済み）
		t.Errorf("search total = %d", total)
	}
	if _, total, _ = repo.List(r, monster, repository.ListQuery{Filters: map[string]string{"element": "水"}}); total != 12 {
		t.Errorf("filter total = %d", total)
	}
	if rows, total, _ = repo.List(r, monster, repository.ListQuery{Q: "0%_"}); total != 1 || rows[0].Values["monster_id"] != "pct" {
		t.Errorf("LIKE metacharacters must be escaped: total=%d", total)
	}
	if _, total, _ = repo.List(r, monster, repository.ListQuery{Q: "%"}); total != 1 {
		t.Errorf("'%%' must match literally: total=%d", total)
	}
	rows, _, _ = repo.List(r, monster, repository.ListQuery{Sort: "-monster_id", PageSize: 1})
	if rows[0].Values["monster_id"] != "pct" {
		t.Errorf("sort desc: %v", rows[0].Values["monster_id"])
	}
	if _, _, err = repo.List(r, monster, repository.ListQuery{Sort: "name; DROP TABLE monster"}); err == nil {
		t.Error("unknown sort field must be rejected")
	}
	if _, _, err = repo.List(r, monster, repository.ListQuery{Filters: map[string]string{"nope": "x"}}); err == nil {
		t.Error("unknown filter field must be rejected")
	}
}

func TestReadConnectionCannotWrite(t *testing.T) {
	env := testdb.New(t)
	var repo repository.Records
	monster, _ := model.Lookup("monster")
	if _, err := repo.Insert(env.Conns.Read, monster, map[string]any{"monster_id": "m1", "name": "x"}); err == nil {
		t.Fatal("Read connection must not be able to INSERT")
	}
	if err := env.Conns.Read.Exec("UPDATE monster SET name = 'x'").Error; err == nil {
		t.Fatal("Read connection must not be able to UPDATE")
	}
	// Write ユーザーは DDL も DELETE もできない
	if err := env.Conns.Write.Exec("DELETE FROM monster").Error; err == nil {
		t.Fatal("Write connection must not be able to DELETE")
	}
	if err := env.Conns.Write.Exec("DROP TABLE monster").Error; err == nil {
		t.Fatal("Write connection must not be able to run DDL")
	}
	if err := env.Conns.Ping(t.Context()); err != nil {
		t.Fatalf("ping: %v", err)
	}
}
