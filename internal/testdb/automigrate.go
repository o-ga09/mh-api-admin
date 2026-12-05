package testdb

import (
	"fmt"
	"reflect"
	"strings"
	"time"

	"gorm.io/gorm"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

// 本番（MH-API の DB）には絶対に AutoMigrate しない。このパッケージ以外から AutoMigrate を呼ばないこと
// （internal/testdb/guard_test.go が、本番用の起動経路が testdb を import していないこと、
// 他のパッケージが AutoMigrate / Migrator を呼んでいないことを検査する）。
// さらに実行時にも、接続先の DB 名がテスト用・ローカル開発用の名前でなければ拒否する。

// 許可する DB 名の接頭辞。本番の DB 名（例: mh_api）とは一致させない。
const (
	TestDBPrefix  = "mh_t_"    // go test が作る使い捨てスキーマ
	LocalDBPrefix = "mh_local" // ローカル開発（docker compose）用。cmd/devdb が作る
	// LocalAdminDBPrefix はローカル開発用の管理画面専用スキーマ。
	LocalAdminDBPrefix = "mh_admin_local"
)

// guard は接続先の DB 名がテスト用・ローカル用でなければエラーにする。本番の DB には AutoMigrate させない。
func guard(g *gorm.DB) error {
	var name string
	if err := g.Raw("SELECT DATABASE()").Scan(&name).Error; err != nil {
		return err
	}
	for _, p := range []string{TestDBPrefix, LocalDBPrefix, LocalAdminDBPrefix} {
		if strings.HasPrefix(name, p) {
			return nil
		}
	}
	return fmt.Errorf("testdb: refusing to AutoMigrate database %q: only %q*, %q* or %q* databases are allowed", name, TestDBPrefix, LocalDBPrefix, LocalAdminDBPrefix)
}

// AutoMigrateAdmin は管理画面専用テーブル（監査・ステージング・素材）を、internal/model の GORM モデルから作る。
// 本番のテーブルは MH-API リポジトリの PR で管理する。これはテスト・ローカル開発用の近似（外部キーは持たない）。
func AutoMigrateAdmin(g *gorm.DB) error {
	if err := guard(g); err != nil {
		return err
	}
	if err := g.AutoMigrate(&model.AuditLog{}, &model.MediaAsset{}, &model.StagingItem{}, &model.ExtractionJob{}); err != nil {
		return fmt.Errorf("testdb: auto migrate admin tables: %w", err)
	}
	return nil
}

// AutoMigrateMHAPI は model.Resources（MH-API の 15 テーブル）に対応する GORM モデルを db.AutoMigrate で作る。
// 接続先の DB 名がテスト用・ローカル用でなければ何もせずエラーを返す。
//
// 限界: AutoMigrate は MH-API の db/migrations（唯一の正）と完全には一致しない。
// 列名・型・長さ・NOT NULL の有無は model の定義に従って揃えるが、外部キー制約、複合主キー
// （monster は (id, monster_id)）、MH-API の migration が付けた一部のインデックスは再現しない。
// テスト・ローカル開発用の近似であり、スキーマの正しさの確認には MH-API 側の migration を使う。
func AutoMigrateMHAPI(g *gorm.DB) error {
	if err := guard(g); err != nil {
		return err
	}
	// FK の無いモデルなので順序は問わない。
	for _, r := range model.Resources() {
		if err := g.Table(r.Table).AutoMigrate(newModel(r)); err != nil {
			return fmt.Errorf("testdb: auto migrate %s: %w", r.Table, err)
		}
	}
	return nil
}

// newModel は Resource から、MH-API の列名（誤字を含む）に合わせた GORM モデル（構造体へのポインタ）を作る。
// 構造体はテーブルごとに列が違うため reflect で組み立てる。
func newModel(r *model.Resource) any {
	fields := []reflect.StructField{
		{Name: "ID", Type: reflect.TypeOf(uint64(0)), Tag: `gorm:"column:id;primaryKey;autoIncrement"`},
		{Name: "CreatedAt", Type: reflect.TypeOf((*time.Time)(nil)), Tag: `gorm:"column:created_at;type:datetime(3)"`},
		{Name: "UpdatedAt", Type: reflect.TypeOf((*time.Time)(nil)), Tag: `gorm:"column:updated_at;type:datetime(3)"`},
		{Name: "DeletedAt", Type: reflect.TypeOf((*time.Time)(nil)), Tag: `gorm:"column:deleted_at;type:datetime(3);index"`},
	}
	for i, f := range r.Fields {
		tag := "column:" + f.Column
		var typ reflect.Type
		switch f.Kind {
		case model.KindInt:
			tag += ";size:32" // int（size なしだと bigint になる）
			typ = reflect.TypeOf((*int)(nil))
		default:
			tag += fmt.Sprintf(";type:varchar(%d)", f.MaxLen)
			typ = reflect.TypeOf((*string)(nil))
		}
		if f.Required {
			tag += ";not null" // 管理画面の必須は、ほぼ MH-API の NOT NULL と一致する
		}
		if f.Name == r.BusinessID {
			tag += ";index"
		}
		fields = append(fields, reflect.StructField{Name: fmt.Sprintf("F%d", i), Type: typ, Tag: reflect.StructTag(`gorm:"` + tag + `"`)})
	}
	return reflect.New(reflect.StructOf(fields)).Interface()
}
