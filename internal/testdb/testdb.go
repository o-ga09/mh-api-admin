// Package testdb はテスト用に使い捨ての MySQL スキーマを作る。
//
// 接続先は TEST_MYSQL_ADDR（host:port）と TEST_MYSQL_ROOT_PASSWORD（任意）で指定する。
// 未設定ならテストをスキップする。本番には接続しない: 必ず新しい名前のスキーマとユーザーを作り、終了時に削除する。
// MH-API 本体のテーブルは MH-API の migration のコピーではなく、このリポジトリのモデルに対する db.AutoMigrate で作る（automigrate.go。
// 本番には実行しない。制約は automigrate.go と docs/04-migrations.md）。管理画面専用スキーマは本番と同じ cmd/migrate と同じ sql-migrate・同じ履歴テーブルで作り、
// migrations/grants.sql.tmpl で Read / Write ユーザーを作って、そのユーザーで接続する。
package testdb

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"

	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/db"
)

// Env はテスト用スキーマの情報。
type Env struct {
	Config  config.Config
	Conns   *db.Conns
	Root    *sql.DB
	RootCfg *mysql.Config // Root の接続設定（DB 名なし）
}

// New は新しいスキーマとユーザーを作る。TEST_MYSQL_ADDR がなければスキップ。
func New(t testing.TB) *Env {
	t.Helper()
	addr := os.Getenv("TEST_MYSQL_ADDR")
	if addr == "" {
		t.Skip("TEST_MYSQL_ADDR is not set; skipping MySQL integration test")
	}
	host, port, ok := strings.Cut(addr, ":")
	if !ok {
		t.Fatalf("TEST_MYSQL_ADDR must be host:port, got %q", addr)
	}
	mc := mysql.NewConfig()
	mc.User = "root"
	if u := os.Getenv("TEST_MYSQL_ROOT_USER"); u != "" {
		mc.User = u
	}
	mc.Passwd = os.Getenv("TEST_MYSQL_ROOT_PASSWORD")
	mc.Net, mc.Addr = "tcp", addr
	mc.MultiStatements = true
	mc.ParseTime = true
	root, err := sql.Open("mysql", mc.FormatDSN())
	if err != nil {
		t.Fatal(err)
	}
	if err := root.Ping(); err != nil {
		t.Fatalf("cannot connect to test MySQL at %s: %v", addr, err)
	}

	id := randHex(4)
	dbName, adminName := "mh_t_"+id, "mh_t_admin_"+id
	readUser, writeUser := "r_"+id, "w_"+id
	pw := randHex(8)

	exec := func(q string) {
		t.Helper()
		if _, err := root.Exec(q); err != nil {
			t.Fatalf("exec failed: %v\n%s", err, truncate(q))
		}
	}
	exec("CREATE DATABASE `" + dbName + "` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
	t.Cleanup(func() {
		_, _ = root.Exec("DROP DATABASE IF EXISTS `" + dbName + "`")
		_, _ = root.Exec("DROP DATABASE IF EXISTS `" + adminName + "`")
		_, _ = root.Exec("DROP USER IF EXISTS '" + readUser + "'@'%', '" + writeUser + "'@'%'")
		_ = root.Close()
	})

	if err := Provision(root, mc, Names{DB: dbName, Admin: adminName, ReadUser: readUser, WriteUser: writeUser, ReadPassword: pw, WritePassword: pw, Host: "%"}); err != nil {
		t.Fatal(err)
	}

	cfg := config.Config{
		DB: config.DB{
			Host: host, Name: dbName, AdminName: adminName,
			ReadUser: readUser, ReadPassword: pw, WriteUser: writeUser, WritePassword: pw,
			TLS: "false", ReadMaxConns: 5, WriteMaxConns: 5, ConnLifetime: time.Minute,
		},
		Auth: config.Auth{
			SharedSecret:  "test-secret-test-secret-test-secret-00",
			AllowedEmails: []string{"owner@example.com"},
			AllowedSubs:   []string{"sub-owner"},
			MaxSkew:       5 * time.Minute,
		},
	}
	_, _ = fmt.Sscan(port, &cfg.DB.Port)
	conns, err := db.Open(cfg.DB)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = conns.Close() })
	return &Env{Config: cfg, Conns: conns, Root: root, RootCfg: mc}
}

func randHex(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func truncate(s string) string {
	if len(s) > 300 {
		return s[:300] + "..."
	}
	return s
}
