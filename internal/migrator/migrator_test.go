package migrator_test

import (
	"context"
	"database/sql"
	"os"
	"testing"

	"github.com/go-sql-driver/mysql"

	"github.com/o-ga09/mh-api-admin/internal/migrator"
)

func connect(t *testing.T) (root *sql.DB, cfg *mysql.Config) {
	t.Helper()
	addr := os.Getenv("TEST_MYSQL_ADDR")
	if addr == "" {
		t.Skip("TEST_MYSQL_ADDR is not set; skipping MySQL integration test")
	}
	cfg = mysql.NewConfig()
	cfg.User, cfg.Passwd, cfg.Net, cfg.Addr = "root", os.Getenv("TEST_MYSQL_ROOT_PASSWORD"), "tcp", addr
	if u := os.Getenv("TEST_MYSQL_ROOT_USER"); u != "" {
		cfg.User = u
	}
	root, err := sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = root.Close() })
	return root, cfg
}

func TestUpDownStatusInAdminSchema(t *testing.T) {
	ctx := context.Background()
	root, cfg := connect(t)
	name := "mh_t_mig_" + "x"
	_, _ = root.Exec("DROP DATABASE IF EXISTS `" + name + "`")
	t.Cleanup(func() { _, _ = root.Exec("DROP DATABASE IF EXISTS `" + name + "`") })

	dbCfg := cfg.Clone()
	dbCfg.DBName = name
	dsn := dbCfg.FormatDSN()
	if err := migrator.EnsureDatabase(ctx, dsn); err != nil {
		t.Fatal(err)
	}
	db, err := migrator.Open(dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = db.Close() })
	m := migrator.New(db)

	// 適用前: 履歴テーブルがなくても status は動き、全て未適用。
	st, err := m.Status(ctx)
	if err != nil || len(st) == 0 || st[0].AppliedAt != nil {
		t.Fatalf("status before up = %+v, %v", st, err)
	}

	n, err := m.Up(ctx)
	if err != nil || n != len(st) {
		t.Fatalf("up = %d, %v (want %d)", n, err, len(st))
	}
	// 管理画面専用スキーマ内にテーブルと履歴テーブルができる。
	for _, tbl := range []string{"audit_log", "staging_item", "media_asset", migrator.HistoryTable} {
		var cnt int
		if err := root.QueryRow("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=? AND table_name=?", name, tbl).Scan(&cnt); err != nil || cnt != 1 {
			t.Errorf("table %s.%s missing (count=%d, err=%v)", name, tbl, cnt, err)
		}
	}
	// MH-API 本体の履歴テーブルとは衝突しない名前。
	var c int
	_ = root.QueryRow("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=? AND table_name='gorp_migrations'", name).Scan(&c)
	if c != 0 {
		t.Error("gorp_migrations (MH-API の履歴テーブル) が管理画面専用スキーマにある")
	}

	// 再実行は何もしない（冪等）。
	if n, err := m.Up(ctx); err != nil || n != 0 {
		t.Fatalf("second up = %d, %v", n, err)
	}
	if st, _ := m.Status(ctx); st[0].AppliedAt == nil {
		t.Error("status after up: not applied")
	}

	if n, err := m.Down(ctx, 0); err != nil || n != len(st) {
		t.Fatalf("down = %d, %v", n, err)
	}
	_ = root.QueryRow("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=? AND table_name='audit_log'", name).Scan(&c)
	if c != 0 {
		t.Error("audit_log remains after down")
	}
}

func TestEnsureDatabaseRejectsBadDSN(t *testing.T) {
	for _, dsn := range []string{"u:p@tcp(127.0.0.1:1)/", "u:p@tcp(127.0.0.1:1)/bad-name"} {
		if err := migrator.EnsureDatabase(context.Background(), dsn); err == nil {
			t.Errorf("EnsureDatabase(%q) succeeded", dsn)
		}
	}
}
