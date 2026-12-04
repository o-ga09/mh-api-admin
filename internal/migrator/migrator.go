// Package migrator は管理画面専用スキーマのマイグレーションを実行する。
//
// MH-API 本体（cmd/migration）と同じ sql-migrate を使い、同じ形式（-- +migrate Up / Down）の SQL を、
// バイナリに埋め込んで（migrations パッケージ）流す。履歴テーブルは接続先（管理画面専用スキーマ）内の
// admin_migrations で、MH-API 本体の履歴テーブル（gorp_migrations）とは衝突しない。
package migrator

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"time"

	"github.com/go-sql-driver/mysql"
	migrate "github.com/rubenv/sql-migrate"

	"github.com/o-ga09/mh-api-admin/migrations"
)

// HistoryTable は管理画面専用スキーマ内の履歴テーブル名。
const HistoryTable = "admin_migrations"

const dialect = "mysql"

// Migrator は 1 つの DB（管理画面専用スキーマ）に対するマイグレーションの実行器。
type Migrator struct {
	DB     *sql.DB
	Source migrate.MigrationSource
	set    migrate.MigrationSet
}

// New は埋め込み済みのマイグレーションを使う Migrator を返す。
func New(db *sql.DB) *Migrator {
	return &Migrator{
		DB:     db,
		Source: migrate.EmbedFileSystemMigrationSource{FileSystem: migrations.FS, Root: "."},
		set:    migrate.MigrationSet{TableName: HistoryTable},
	}
}

// Up は未適用のマイグレーションを全て適用し、適用数を返す。
func (m *Migrator) Up(ctx context.Context) (int, error) {
	return m.set.ExecContext(ctx, m.DB, dialect, m.Source, migrate.Up)
}

// Down は直近のマイグレーションを limit 件だけ戻す（0 なら全て。MH-API の -command down と同じ）。
func (m *Migrator) Down(ctx context.Context, limit int) (int, error) {
	return m.set.ExecMaxContext(ctx, m.DB, dialect, m.Source, migrate.Down, limit)
}

// Status は 1 件のマイグレーションの適用状況。
type Status struct {
	ID        string
	AppliedAt *time.Time // nil なら未適用
}

// Status は全マイグレーションの適用状況を ID 順に返す。履歴テーブルは作らない。
func (m *Migrator) Status(ctx context.Context) ([]Status, error) {
	all, err := m.Source.FindMigrations()
	if err != nil {
		return nil, err
	}
	applied := map[string]time.Time{}
	rows, err := m.DB.QueryContext(ctx, "SELECT id, applied_at FROM `"+HistoryTable+"`")
	if err != nil {
		var me *mysql.MySQLError
		if !errors.As(err, &me) || me.Number != 1146 { // 1146: テーブルがない（未適用）
			return nil, err
		}
	} else {
		defer func() { _ = rows.Close() }()
		for rows.Next() {
			var id string
			var at time.Time
			if err := rows.Scan(&id, &at); err != nil {
				return nil, err
			}
			applied[id] = at
		}
		if err := rows.Err(); err != nil {
			return nil, err
		}
	}
	sort.Slice(all, func(i, j int) bool { return all[i].Less(all[j]) })
	out := make([]Status, 0, len(all))
	for _, mg := range all {
		st := Status{ID: mg.Id}
		if at, ok := applied[mg.Id]; ok {
			st.AppliedAt = &at
		}
		out = append(out, st)
	}
	return out, nil
}

// EnsureDatabase は DSN の DB が無ければ作る（DB 名なしで接続して CREATE DATABASE IF NOT EXISTS）。
// 実行ユーザーに CREATE 権限が必要。DB 名は識別子として検証する。
func EnsureDatabase(ctx context.Context, dsn string) error {
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil {
		return fmt.Errorf("DATABASE_URL を解釈できない: %w", err)
	}
	name := cfg.DBName
	if name == "" {
		return errors.New("DATABASE_URL に DB 名（管理画面専用スキーマ）が必要")
	}
	if !validIdent(name) {
		return fmt.Errorf("DB 名が不正: %q", name)
	}
	cfg.DBName = ""
	root, err := sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		return err
	}
	defer func() { _ = root.Close() }()
	_, err = root.ExecContext(ctx, "CREATE DATABASE IF NOT EXISTS `"+name+"` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
	return err
}

func validIdent(s string) bool {
	if s == "" || len(s) > 64 {
		return false
	}
	for _, r := range s {
		if r != '_' && (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') && (r < '0' || r > '9') {
			return false
		}
	}
	return true
}

// Open は DATABASE_URL（go-sql-driver の DSN）で接続する。sql-migrate は履歴の日時を読むため、
// DSN に parseTime がなくても有効にする。
func Open(dsn string) (*sql.DB, error) {
	cfg, err := mysql.ParseDSN(dsn)
	if err != nil {
		return nil, fmt.Errorf("DATABASE_URL を解釈できない: %w", err)
	}
	cfg.ParseTime = true
	return sql.Open("mysql", cfg.FormatDSN())
}
