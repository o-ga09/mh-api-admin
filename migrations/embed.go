// Package migrations は管理画面専用スキーマのマイグレーション（sql-migrate 形式の *.sql）を埋め込む。
// MH-API 本体のスキーマは MH-API の db/migrations が唯一の正で、ここには置かない。
//
// *.sql だけがマイグレーションとして実行される。grants.sql.tmpl は Read / Write ユーザーの権限付与の雛形で、
// パスワードを含むためマイグレーションには入れず、管理者が手で実行する（docs/04-migrations.md）。
package migrations

import (
	"embed"

	migrate "github.com/rubenv/sql-migrate"
)

// FS は internal/testdb が流すマイグレーション（*.sql）。
//
//go:embed *.sql
var FS embed.FS

// Source は埋め込み済みのマイグレーションの読み込み元。
var Source = migrate.EmbedFileSystemMigrationSource{FileSystem: FS, Root: "."}

// GrantsTemplate は権限付与の雛形。プレースホルダは雛形の先頭のコメントを参照。
//
//go:embed grants.sql.tmpl
var GrantsTemplate string
