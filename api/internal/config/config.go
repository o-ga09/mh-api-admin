// Package config は環境変数から設定を読む。シークレットはコードに置かない。
package config

import (
	"errors"
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// DB は MySQL への接続設定。Read / Write はユーザーだけが異なる（ADR-0003）。
type DB struct {
	Host          string
	Port          int
	Name          string // MH-API の DB 名
	AdminName     string // 管理画面専用スキーマ（ステージング・監査）
	ReadUser      string
	ReadPassword  string
	WriteUser     string
	WritePassword string
	TLS           string // go-sql-driver の tls= 値（false / true / skip-verify / preferred）
	ReadMaxConns  int
	WriteMaxConns int
	ConnLifetime  time.Duration
}

// Auth は呼び出し元（Next.js）の認証設定。
type Auth struct {
	SharedSecret  string
	AllowedEmails []string
	AllowedSubs   []string
	MaxSkew       time.Duration
}

type Config struct {
	HTTPAddr string
	DB       DB
	Auth     Auth
}

// Load は環境変数から設定を作る。getenv を差し替えられるようにしてテスト可能にしている。
func Load(getenv func(string) string) (Config, error) {
	var errs []error
	str := func(key, def string) string {
		if v := strings.TrimSpace(getenv(key)); v != "" {
			return v
		}
		return def
	}
	need := func(key string) string {
		v := strings.TrimSpace(getenv(key))
		if v == "" {
			errs = append(errs, fmt.Errorf("%s is required", key))
		}
		return v
	}
	num := func(key string, def int) int {
		v := strings.TrimSpace(getenv(key))
		if v == "" {
			return def
		}
		n, err := strconv.Atoi(v)
		if err != nil || n <= 0 {
			errs = append(errs, fmt.Errorf("%s must be a positive integer", key))
			return def
		}
		return n
	}
	dur := func(key string, def time.Duration) time.Duration {
		v := strings.TrimSpace(getenv(key))
		if v == "" {
			return def
		}
		d, err := time.ParseDuration(v)
		if err != nil || d <= 0 {
			errs = append(errs, fmt.Errorf("%s must be a positive duration", key))
			return def
		}
		return d
	}

	cfg := Config{
		HTTPAddr: str("HTTP_ADDR", ":8080"),
		DB: DB{
			Host:          need("DB_HOST"),
			Port:          num("DB_PORT", 3306),
			Name:          need("DB_NAME"),
			AdminName:     str("ADMIN_DB_NAME", "mh_admin"),
			ReadUser:      need("DB_READ_USER"),
			ReadPassword:  getenv("DB_READ_PASSWORD"),
			WriteUser:     need("DB_WRITE_USER"),
			WritePassword: getenv("DB_WRITE_PASSWORD"),
			TLS:           str("DB_TLS", "false"),
			ReadMaxConns:  num("DB_READ_MAX_CONNS", 5),
			WriteMaxConns: num("DB_WRITE_MAX_CONNS", 2),
			ConnLifetime:  dur("DB_CONN_MAX_LIFETIME", 5*time.Minute),
		},
		Auth: Auth{
			SharedSecret:  need("AUTH_SHARED_SECRET"),
			AllowedEmails: lowerList(getenv("ALLOWED_EMAILS")),
			AllowedSubs:   list(getenv("ALLOWED_SUBS")),
			MaxSkew:       dur("AUTH_MAX_SKEW", 5*time.Minute),
		},
	}
	if cfg.DB.ReadUser != "" && cfg.DB.ReadUser == cfg.DB.WriteUser {
		errs = append(errs, errors.New("DB_READ_USER and DB_WRITE_USER must differ"))
	}
	if len(cfg.Auth.AllowedEmails) == 0 && len(cfg.Auth.AllowedSubs) == 0 {
		errs = append(errs, errors.New("ALLOWED_EMAILS or ALLOWED_SUBS is required"))
	}
	if len(cfg.Auth.SharedSecret) > 0 && len(cfg.Auth.SharedSecret) < 32 {
		errs = append(errs, errors.New("AUTH_SHARED_SECRET must be at least 32 characters"))
	}
	if !validIdent(cfg.DB.Name) || !validIdent(cfg.DB.AdminName) {
		errs = append(errs, errors.New("DB_NAME and ADMIN_DB_NAME must match [A-Za-z0-9_]+"))
	}
	if err := errors.Join(errs...); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

// LoadEnv は os.Getenv から読む。
func LoadEnv() (Config, error) { return Load(os.Getenv) }

func list(s string) []string {
	var out []string
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

func lowerList(s string) []string {
	out := list(s)
	for i := range out {
		out[i] = strings.ToLower(out[i])
	}
	return out
}

func validIdent(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r != '_' && (r < '0' || r > '9') && (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') {
			return false
		}
	}
	return true
}
