// Command devdb はローカル開発用の MySQL（docker compose の mysql:8.0.28）に、MH-API のテーブル
// （GORM の AutoMigrate）と管理画面専用スキーマ（cmd/migrate と同じマイグレーション）、Read / Write ユーザーを作る。
//
// ローカル専用: 接続先が loopback でなければ拒否し、DB 名は mh_local* に固定する（AutoMigrate は本番に実行しない）。
//
//	go run ./internal/testdb/cmd/devdb    # 既定: 127.0.0.1:33306、root のパスワード root
package main

import (
	"database/sql"
	"fmt"
	"log"
	"net"
	"os"

	"github.com/go-sql-driver/mysql"

	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

func main() {
	addr := env("DEV_MYSQL_ADDR", "127.0.0.1:33306")
	host, _, err := net.SplitHostPort(addr)
	if err != nil {
		log.Fatal(err)
	}
	if ip := net.ParseIP(host); host != "localhost" && (ip == nil || !ip.IsLoopback()) {
		log.Fatalf("devdb: refusing non-loopback host %q (ローカル専用)", host)
	}
	cfg := mysql.NewConfig()
	pw, ok := os.LookupEnv("DEV_MYSQL_ROOT_PASSWORD")
	if !ok {
		pw = "root" // docker-compose.yml の MYSQL_ROOT_PASSWORD
	}
	cfg.User, cfg.Passwd = env("DEV_MYSQL_ROOT_USER", "root"), pw
	cfg.Net, cfg.Addr = "tcp", addr
	cfg.MultiStatements, cfg.ParseTime = true, true
	root, err := sql.Open("mysql", cfg.FormatDSN())
	if err != nil {
		log.Fatal(err)
	}
	defer func() { _ = root.Close() }()

	n := testdb.Names{
		DB: testdb.LocalDBPrefix, Admin: "mh_admin_local",
		ReadUser: "mh_admin_read", WriteUser: "mh_admin_write",
		ReadPassword: env("DB_READ_PASSWORD", "read"), WritePassword: env("DB_WRITE_PASSWORD", "write"),
		Host: "%",
	}
	if _, err := root.Exec("CREATE DATABASE IF NOT EXISTS `" + n.DB + "` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"); err != nil {
		log.Fatal(err)
	}
	if err := testdb.Provision(root, cfg, n); err != nil {
		log.Fatal(err)
	}
	fmt.Printf("ready: DB_NAME=%s ADMIN_DB_NAME=%s DB_READ_USER=%s DB_WRITE_USER=%s (passwords: DB_READ_PASSWORD / DB_WRITE_PASSWORD, default read / write)\n",
		n.DB, n.Admin, n.ReadUser, n.WriteUser)
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
