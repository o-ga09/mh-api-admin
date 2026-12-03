package config

import (
	"strings"
	"testing"
)

func env(m map[string]string) func(string) string { return func(k string) string { return m[k] } }

func valid() map[string]string {
	return map[string]string{
		"DB_HOST": "mysql", "DB_NAME": "mh", "DB_READ_USER": "r", "DB_WRITE_USER": "w",
		"AUTH_SHARED_SECRET": strings.Repeat("s", 32), "ALLOWED_EMAILS": "A@Example.com, b@example.com",
	}
}

func TestLoad(t *testing.T) {
	cfg, err := Load(env(valid()))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DB.Port != 3306 || cfg.DB.AdminName != "mh_admin" || cfg.HTTPAddr != ":8080" {
		t.Errorf("defaults: %+v", cfg)
	}
	if got := cfg.Auth.AllowedEmails; len(got) != 2 || got[0] != "a@example.com" {
		t.Errorf("emails should be lower-cased: %v", got)
	}
}

func TestLoadErrors(t *testing.T) {
	cases := map[string]func(map[string]string){
		"missing host":      func(m map[string]string) { delete(m, "DB_HOST") },
		"same db users":     func(m map[string]string) { m["DB_WRITE_USER"] = "r" },
		"no allowlist":      func(m map[string]string) { delete(m, "ALLOWED_EMAILS") },
		"short secret":      func(m map[string]string) { m["AUTH_SHARED_SECRET"] = "short" },
		"bad port":          func(m map[string]string) { m["DB_PORT"] = "x" },
		"bad schema name":   func(m map[string]string) { m["ADMIN_DB_NAME"] = "a; drop" },
		"bad conn lifetime": func(m map[string]string) { m["DB_CONN_MAX_LIFETIME"] = "forever" },
	}
	for name, mut := range cases {
		t.Run(name, func(t *testing.T) {
			m := valid()
			mut(m)
			if _, err := Load(env(m)); err == nil {
				t.Fatal("expected error")
			}
		})
	}
}
