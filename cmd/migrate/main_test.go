package main

import (
	"bytes"
	"database/sql"
	"os"
	"strings"
	"testing"

	"github.com/go-sql-driver/mysql"

	"github.com/o-ga09/mh-api-admin/migrations"
)

func TestUpDownStatusInAdminSchema(t *testing.T) {
	addr := os.Getenv("TEST_MYSQL_ADDR")
	if addr == "" {
		t.Skip("TEST_MYSQL_ADDR is not set; skipping MySQL integration test")
	}
	cfg := mysql.NewConfig()
	cfg.User, cfg.Passwd, cfg.Net, cfg.Addr = "root", os.Getenv("TEST_MYSQL_ROOT_PASSWORD"), "tcp", addr
	if u := os.Getenv("TEST_MYSQL_ROOT_USER"); u != "" {
		cfg.User = u
	}
	root, err := sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = root.Close() })

	// 管理画面専用スキーマはまだ無い（up が作る）。
	name := "mh_t_migrate_cmd"
	_, _ = root.Exec("DROP DATABASE IF EXISTS `" + name + "`")
	t.Cleanup(func() { _, _ = root.Exec("DROP DATABASE IF EXISTS `" + name + "`") })
	cfg.DBName = name
	dsn := cfg.FormatDSN()

	count := func(table string) int {
		var c int
		if err := root.QueryRow("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=? AND table_name=?", name, table).Scan(&c); err != nil {
			t.Fatal(err)
		}
		return c
	}
	do := func(command string) string {
		t.Helper()
		var out bytes.Buffer
		if err := run(&out, command, "", "", dsn); err != nil {
			t.Fatalf("%s: %v", command, err)
		}
		return out.String()
	}

	files, _ := migrations.FS.ReadDir(".")
	n := 0
	for _, f := range files {
		if strings.HasSuffix(f.Name(), ".sql") {
			n++
		}
	}

	if out := do("up"); !strings.Contains(out, "Applied "+string(rune('0'+n))+" migrations") {
		t.Fatalf("up output = %q (want %d applied)", out, n)
	}
	// 管理画面専用スキーマ内に、テーブルと履歴テーブルができる。
	for _, tbl := range []string{"audit_log", "staging_item", "media_asset", "gorp_migrations"} {
		if count(tbl) != 1 {
			t.Errorf("table %s.%s missing", name, tbl)
		}
	}
	// 履歴テーブル（gorp_migrations。MH-API 本体と同じ設定）は、管理画面専用スキーマ内にだけある（MH-API の DB とは別スキーマ）。
	if out := do("status"); !strings.Contains(out, "Applied: 20261204000001_add-media-asset.sql") {
		t.Errorf("status output = %q", out)
	}
	// 再実行は何もしない（冪等）。
	if out := do("up"); !strings.Contains(out, "Applied 0 migrations") {
		t.Errorf("second up output = %q", out)
	}
	if out := do("down"); !strings.Contains(out, "Rolled back "+string(rune('0'+n))+" migrations") {
		t.Errorf("down output = %q", out)
	}
	if count("audit_log") != 0 || count("media_asset") != 0 {
		t.Error("tables remain after down")
	}
}

func TestRunRejectsBadInput(t *testing.T) {
	for _, c := range []struct{ command, dsn string }{
		{"bogus", "u:p@tcp(127.0.0.1:1)/db"},
		{"up", ""},
		{"up", "u:p@tcp(127.0.0.1:1)/"},
		{"up", "u:p@tcp(127.0.0.1:1)/bad-name"},
	} {
		if err := run(&bytes.Buffer{}, c.command, "", "", c.dsn); err == nil {
			t.Errorf("run(%q, %q) succeeded", c.command, c.dsn)
		}
	}
}
