package testdb

import (
	"database/sql"
	_ "embed"
	"fmt"
	"strings"

	"github.com/go-sql-driver/mysql"
	gormmysql "gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// grantsTemplate は Read / Write ユーザーの権限付与の雛形（ローカル・テスト用。プレースホルダは雛形の先頭のコメントを参照）。
//
//go:embed grants.sql.tmpl
var grantsTemplate string

// Names は用意するスキーマとユーザー。DB はテスト用・ローカル用の名前（AutoMigrateMHAPI が検査する）。
type Names struct {
	DB, Admin                   string
	ReadUser, WriteUser         string
	ReadPassword, WritePassword string
	Host                        string // ユーザーのホスト部（'%' など）
}

// Provision は、作成済みの MH-API 用 DB（n.DB）にテーブルを AutoMigrate し、管理画面専用スキーマに
// テーブルを AutoMigrate し、Read / Write ユーザーに権限を付ける。
// root は DDL・GRANT 権限のあるユーザーの設定。ローカル（テスト・開発）専用。
func Provision(root *sql.DB, rootCfg *mysql.Config, n Names) error {
	mhapiCfg := rootCfg.Clone()
	mhapiCfg.DBName = n.DB
	g, err := gorm.Open(gormmysql.Open(mhapiCfg.FormatDSN()), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		return err
	}
	if sqlDB, err := g.DB(); err == nil {
		defer func() { _ = sqlDB.Close() }()
	}
	if err := AutoMigrateMHAPI(g); err != nil {
		return err
	}

	// 管理画面専用スキーマ: AutoMigrate。
	if _, err := root.Exec("CREATE DATABASE IF NOT EXISTS `" + n.Admin + "` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"); err != nil {
		return err
	}
	adminCfg := rootCfg.Clone()
	adminCfg.DBName = n.Admin
	ag, err := gorm.Open(gormmysql.Open(adminCfg.FormatDSN()), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		return err
	}
	if sqlDB, err := ag.DB(); err == nil {
		defer func() { _ = sqlDB.Close() }()
	}
	if err := AutoMigrateAdmin(ag); err != nil {
		return err
	}

	grants := strings.NewReplacer("__DB__", n.DB, "__ADMIN_DB__", n.Admin,
		"__READ_USER__", n.ReadUser, "__READ_PASSWORD__", n.ReadPassword,
		"__WRITE_USER__", n.WriteUser, "__WRITE_PASSWORD__", n.WritePassword, "__HOST__", n.Host).Replace(grantsTemplate)
	if _, err := root.Exec(grants); err != nil { // root は MultiStatements 付きで開く
		return fmt.Errorf("testdb: grants: %w", err)
	}
	return nil
}
