// Command migrate は管理画面専用スキーマのマイグレーションを実行する（MH-API の cmd/migration と同じ使い方）。
//
//	DATABASE_URL='user:pass@tcp(host:3306)/mh_admin?parseTime=true' ./migrate -command up
//
// DATABASE_URL の DB 名が管理画面専用スキーマ。MH-API 本体の DB ではなく、
// Read / Write の実行時ユーザーでもなく、スキーマの作成・変更ができるユーザーで接続する。
// ArgoCD の PreSync フックの Job から `./migrate -command up` で実行する。
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	_ "github.com/go-sql-driver/mysql"

	"github.com/o-ga09/mh-api-admin/internal/migrator"
)

const layout = "20060102150405"

func main() {
	var command, name, dir string
	var limit int
	flag.StringVar(&command, "command", "", "migrate command (up|down|status|new)")
	flag.StringVar(&name, "name", "", "name for new migration (-command new)")
	flag.StringVar(&dir, "migration-dir", "migrations", "directory for -command new (the files themselves are embedded in the binary)")
	flag.IntVar(&limit, "limit", 0, "number of migrations to roll back with -command down (0 = all, same as MH-API)")
	flag.Parse()

	if err := run(context.Background(), command, name, dir, limit); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, command, name, dir string, limit int) error {
	if command == "new" {
		return newMigration(dir, name)
	}
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		return fmt.Errorf("DATABASE_URL is required")
	}
	switch command {
	case "up", "down", "status":
	default:
		return fmt.Errorf("invalid command %q. use up, down, status, or new", command)
	}
	if command == "up" {
		if err := migrator.EnsureDatabase(ctx, dsn); err != nil {
			return err
		}
	}
	db, err := migrator.Open(dsn)
	if err != nil {
		return err
	}
	defer func() { _ = db.Close() }()
	m := migrator.New(db)

	switch command {
	case "up":
		n, err := m.Up(ctx)
		if err != nil {
			return err
		}
		fmt.Printf("Applied %d migrations\n", n)
	case "down":
		n, err := m.Down(ctx, limit)
		if err != nil {
			return err
		}
		fmt.Printf("Rolled back %d migrations\n", n)
	case "status":
		st, err := m.Status(ctx)
		if err != nil {
			return err
		}
		for _, s := range st {
			if s.AppliedAt != nil {
				fmt.Printf("Applied: %s (%s)\n", s.ID, s.AppliedAt.Format(time.RFC3339))
			} else {
				fmt.Printf("Pending: %s\n", s.ID)
			}
		}
	}
	return nil
}

func newMigration(dir, name string) error {
	if name == "" {
		return fmt.Errorf("migration name is required")
	}
	filename := fmt.Sprintf("%s_%s.sql", time.Now().Format(layout), name)
	path := filepath.Join(dir, filename)
	if err := os.WriteFile(path, []byte("-- +migrate Up\n\n\n-- +migrate Down\n\n"), 0o600); err != nil {
		return fmt.Errorf("failed to create file: %w", err)
	}
	fmt.Printf("Created new migration: %s\n", path)
	return nil
}
