// Package migrations は管理画面専用スキーマの DDL と、MySQL ユーザーの権限付与の雛形を持つ。
// MH-API 本体のスキーマは MH-API の db/migrations が正で、ここには置かない。
package migrations

import "embed"

//go:embed *.sql
var FS embed.FS
