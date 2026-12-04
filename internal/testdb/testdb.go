// Package testdb はテスト用に使い捨ての MySQL スキーマを作る。
//
// 接続先は TEST_MYSQL_ADDR（host:port）と TEST_MYSQL_ROOT_PASSWORD（任意）で指定する。
// 未設定ならテストをスキップする。本番には接続しない: 必ず新しい名前のスキーマとユーザーを作り、終了時に削除する。
// 本番に近い構成にするため、MH-API の db/migrations（mhapi/ にコピー）を流し、
// migrations/grants.sql で Read / Write ユーザーを作って、そのユーザーで接続する。
package testdb

import (
	"crypto/rand"
	"database/sql"
	"embed"
	"encoding/hex"
	"fmt"
	"os"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/go-sql-driver/mysql"

	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/db"
	"github.com/o-ga09/mh-api-admin/migrations"
)

//go:embed mhapi/*.sql
var mhapi embed.FS

// Env はテスト用スキーマの情報。
type Env struct {
	Config config.Config
	Conns  *db.Conns
	Root   *sql.DB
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

	// MH-API の migration（Up のみ）を、ファイル名順に流す。
	entries, err := mhapi.ReadDir("mhapi")
	if err != nil {
		t.Fatal(err)
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		names = append(names, e.Name())
	}
	sort.Strings(names)
	for _, n := range names {
		b, _ := mhapi.ReadFile("mhapi/" + n)
		up, _, _ := strings.Cut(string(b), "-- +migrate Down")
		exec("USE `" + dbName + "`;\n" + up)
	}

	for _, n := range []string{"admin_001_init.sql", "admin_002_media.sql"} {
		admin, err := migrations.FS.ReadFile(n)
		if err != nil {
			t.Fatal(err)
		}
		exec(strings.ReplaceAll(string(admin), "__ADMIN_DB__", adminName))
	}

	grants, _ := migrations.FS.ReadFile("grants.sql")
	g := strings.NewReplacer("__DB__", dbName, "__ADMIN_DB__", adminName,
		"__READ_USER__", readUser, "__READ_PASSWORD__", pw,
		"__WRITE_USER__", writeUser, "__WRITE_PASSWORD__", pw, "__HOST__", "%").Replace(string(grants))
	exec(g)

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
	return &Env{Config: cfg, Conns: conns, Root: root}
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
