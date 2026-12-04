// Command migrate は管理画面専用スキーマのマイグレーションを実行する（MH-API の cmd/migration と同じ使い方）。
//
//	DATABASE_URL='user:pass@tcp(host:3306)/mh_admin?parseTime=true' ./migrate -command up
//
// DATABASE_URL の DB 名が管理画面専用スキーマ。MH-API 本体の DB ではなく、
// Read / Write の実行時ユーザーでもなく、スキーマの作成・変更ができるユーザーで接続する。
// ローカル・テスト用（本番のマイグレーションは MH-API リポジトリで管理する。コンテナ・ArgoCD の Job は作らない。ADR-0007）。
package main

import (
	"database/sql"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/go-sql-driver/mysql"
	migrate "github.com/rubenv/sql-migrate"

	"github.com/o-ga09/mh-api-admin/migrations"
)

const layout = "20060102150405"

func main() {
	var command, name, migrationDir string

	flag.StringVar(&command, "command", "", "migrate command (up|down|new|status)")
	flag.StringVar(&name, "name", "", "name for new migration")
	flag.StringVar(&migrationDir, "migration-dir", "migrations", "directory for new migration files (the migrations themselves are embedded in the binary)")
	flag.Parse()

	if err := run(os.Stdout, command, name, migrationDir, os.Getenv("DATABASE_URL")); err != nil {
		log.Fatal(err)
	}
}

func run(out io.Writer, command, name, migrationDir, dsn string) error {
	if command == "new" {
		return newMigration(out, migrationDir, name)
	}
	switch command {
	case "up", "down", "status":
	default:
		return fmt.Errorf("invalid command %q. use up, down, status, or new", command)
	}

	db, err := setupDB(dsn, command == "up")
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()

	// 履歴テーブルは MH-API 本体と同じ設定（sql-migrate の既定の gorp_migrations）。接続先が管理画面専用スキーマなので、
	// 履歴はそのスキーマ内に作られ、MH-API 本体の DB の履歴とは物理的に混ざらない。

	switch command {
	case "up":
		n, err := migrate.Exec(db, "mysql", migrations.Source, migrate.Up)
		if err != nil {
			return err
		}
		_, _ = fmt.Fprintf(out, "Applied %d migrations\n", n)
	case "down":
		n, err := migrate.Exec(db, "mysql", migrations.Source, migrate.Down)
		if err != nil {
			return err
		}
		_, _ = fmt.Fprintf(out, "Rolled back %d migrations\n", n)
	case "status":
		records, err := migrate.GetMigrationRecords(db, "mysql")
		if err != nil {
			return err
		}
		for _, record := range records {
			_, _ = fmt.Fprintf(out, "Applied: %s\n", record.Id)
		}
	}
	return nil
}

// setupDB は DATABASE_URL で接続する。sql-migrate は履歴の日時を読むため parseTime を有効にする。
// create のとき（up）は、管理画面専用スキーマが無ければ作る（DB 名なしで接続して CREATE DATABASE IF NOT EXISTS。
// MH-API の cmd/migration にはない処理。ArgoCD の初回デプロイで、スキーマを事前に手で作らなくて済むようにする）。
func setupDB(dsn string, create bool) (*sql.DB, error) {
	if dsn == "" {
		return nil, fmt.Errorf("DATABASE_URL is required")
	}
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil {
		return nil, fmt.Errorf("invalid DATABASE_URL: %w", err)
	}
	if cfg.DBName == "" || !validIdent(cfg.DBName) {
		return nil, fmt.Errorf("DATABASE_URL needs a valid database name (the admin schema), got %q", cfg.DBName)
	}
	cfg.ParseTime = true
	if create {
		server := cfg.Clone()
		server.DBName = ""
		root, err := sql.Open("mysql", server.FormatDSN())
		if err != nil {
			return nil, err
		}
		_, err = root.Exec("CREATE DATABASE IF NOT EXISTS `" + cfg.DBName + "` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
		_ = root.Close()
		if err != nil {
			return nil, err
		}
	}
	return sql.Open("mysql", cfg.FormatDSN())
}

func validIdent(s string) bool {
	if len(s) > 64 {
		return false
	}
	for _, r := range s {
		if r != '_' && (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') && (r < '0' || r > '9') {
			return false
		}
	}
	return true
}

func newMigration(out io.Writer, dir, name string) error {
	if name == "" {
		return fmt.Errorf("migration name is required")
	}
	filename := fmt.Sprintf("%s_%s.sql", time.Now().Format(layout), name)
	path := filepath.Join(dir, filename)
	if err := os.WriteFile(path, []byte("-- +migrate Up\n\n\n-- +migrate Down\n\n"), 0o600); err != nil {
		return fmt.Errorf("failed to create file: %w", err)
	}
	_, _ = fmt.Fprintf(out, "Created new migration: %s\n", path)
	return nil
}
