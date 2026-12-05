package config

import (
	"strings"
	"testing"
	"time"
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
	if cfg.DB.Port != 3306 || cfg.DB.AdminName != "mh_admin" {
		t.Errorf("defaults: %+v", cfg)
	}
	if got := cfg.Auth.AllowedEmails; len(got) != 2 || got[0] != "a@example.com" {
		t.Errorf("emails should be lower-cased: %v", got)
	}
}

func TestLoad_HyphenatedDBName(t *testing.T) {
	m := valid()
	m["DB_NAME"] = "mh-api-db"
	m["ADMIN_DB_NAME"] = "mh-api-db"
	cfg, err := Load(env(m))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.DB.Name != "mh-api-db" || cfg.DB.AdminName != "mh-api-db" {
		t.Errorf("hyphenated names should be accepted: %+v", cfg.DB)
	}
}

func TestLoadErrors(t *testing.T) {
	cases := map[string]func(map[string]string){
		"backtick in db name":    func(m map[string]string) { m["DB_NAME"] = "a`b" },
		"dot in db name":         func(m map[string]string) { m["DB_NAME"] = "a.b" },
		"space in db name":       func(m map[string]string) { m["DB_NAME"] = "a b" },
		"leading hyphen db name": func(m map[string]string) { m["DB_NAME"] = "-a" },
		"hyphen in r2 account": func(m map[string]string) {
			m["R2_ACCOUNT_ID"] = "a-b"
			m["R2_ACCESS_KEY_ID"] = "k"
			m["R2_SECRET_ACCESS_KEY"] = "s"
		},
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

func TestLoadR2(t *testing.T) {
	cfg, err := Load(env(valid()))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.R2.Enabled() {
		t.Error("R2 must be disabled when no R2_* is set")
	}
	if cfg.R2.UploadExpiry != 10*time.Minute || cfg.R2.ViewExpiry != 5*time.Minute || cfg.R2.Bucket != "mh-api-admin-media" {
		t.Errorf("defaults: %+v", cfg.R2)
	}

	m := valid()
	m["R2_ACCOUNT_ID"], m["R2_ACCESS_KEY_ID"], m["R2_SECRET_ACCESS_KEY"] = "acct", "key", "secret"
	m["R2_BUCKET"], m["R2_UPLOAD_URL_TTL"], m["R2_VIEW_URL_TTL"] = "other", "30m", "1m"
	m["R2_MAX_IMAGE_BYTES"] = "1024"
	cfg, err = Load(env(m))
	if err != nil {
		t.Fatal(err)
	}
	r := cfg.R2
	if !r.Enabled() || r.Endpoint() != "https://acct.r2.cloudflarestorage.com" || r.Bucket != "other" ||
		r.UploadExpiry != 30*time.Minute || r.ViewExpiry != time.Minute || r.MaxImageBytes != 1024 || r.MaxVideoBytes != 1<<30 {
		t.Errorf("configured: %+v", r)
	}
}

func TestLoadR2Errors(t *testing.T) {
	cases := map[string]map[string]string{
		"partial credentials": {"R2_ACCOUNT_ID": "acct"},
		"bad account id":      {"R2_ACCOUNT_ID": "a/b", "R2_ACCESS_KEY_ID": "k", "R2_SECRET_ACCESS_KEY": "s"},
		"ttl too long":        {"R2_UPLOAD_URL_TTL": "169h"},
		"bad ttl":             {"R2_VIEW_URL_TTL": "soon"},
		"bad size":            {"R2_MAX_VIDEO_BYTES": "-1"},
	}
	for name, extra := range cases {
		t.Run(name, func(t *testing.T) {
			m := valid()
			for k, v := range extra {
				m[k] = v
			}
			if _, err := Load(env(m)); err == nil {
				t.Fatal("expected error")
			}
		})
	}
}

func TestLoadHealth(t *testing.T) {
	cfg, err := Load(env(valid()))
	if err != nil {
		t.Fatal(err)
	}
	h := cfg.Health
	if h.APIURL != "https://api.mh-api.com/v1/health" || h.K8sNamespace != "mh-api" || h.CacheTTL != 30*time.Second || h.Timeout != 5*time.Second {
		t.Errorf("defaults: %+v", h)
	}
}

func TestLoadHealthErrors(t *testing.T) {
	cases := map[string]map[string]string{
		"HEALTH_API_URL":              {"HEALTH_API_URL": "ftp://x"},
		"HEALTH_API_URL（ホストなし）":       {"HEALTH_API_URL": "https://"},
		"HEALTH_K8S_NAMESPACE（大文字）":   {"HEALTH_K8S_NAMESPACE": "Mh-Api"},
		"HEALTH_K8S_NAMESPACE（パス区切り）": {"HEALTH_K8S_NAMESPACE": "a/b"},
		"HEALTH_CACHE_TTL":            {"HEALTH_CACHE_TTL": "-1s"},
	}
	for name, extra := range cases {
		t.Run(name, func(t *testing.T) {
			m := valid()
			for k, v := range extra {
				m[k] = v
			}
			if _, err := Load(env(m)); err == nil {
				t.Fatal("設定エラーになるはず")
			}
		})
	}
}

func TestLoadVertexAndExtract(t *testing.T) {
	cfg, err := Load(env(valid()))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Vertex.Enabled() || cfg.Vertex.Location != "global" || cfg.Vertex.Model != "gemini-4-hydrogen" {
		t.Errorf("Vertex の既定（未設定なら無効）: %+v", cfg.Vertex)
	}
	e := cfg.Extract
	if e.Concurrency != 2 || e.DailyLimit != 50 || e.MaxAttempts != 3 || e.MaxInputBytes != 200<<20 || e.Timeout != 10*time.Minute {
		t.Errorf("Extract の既定: %+v", e)
	}

	m := valid()
	m["VERTEX_PROJECT"], m["VERTEX_LOCATION"], m["VERTEX_MODEL"], m["VERTEX_THINKING_LEVEL"] = "my-proj", "us", "gemini-4-hydrogen", "LOW"
	cfg, err = Load(env(m))
	if err != nil || !cfg.Vertex.Enabled() || cfg.Vertex.Location != "us" || cfg.Vertex.ThinkingLevel != "low" {
		t.Fatalf("設定した値: %+v %v", cfg.Vertex, err)
	}
}

func TestLoadVertexAndExtractErrors(t *testing.T) {
	cases := map[string]map[string]string{
		"VERTEX_PROJECT（パス区切り）":         {"VERTEX_PROJECT": "a/b"},
		"VERTEX_MODEL（パス区切り）":           {"VERTEX_MODEL": "../x"},
		"VERTEX_THINKING_LEVEL":         {"VERTEX_THINKING_LEVEL": "extreme"},
		"EXTRACT_MAX_INPUT_BYTES（上限超え）": {"EXTRACT_MAX_INPUT_BYTES": "268435457"},
		"EXTRACT_CONCURRENCY":           {"EXTRACT_CONCURRENCY": "0"},
		"EXTRACT_DAILY_LIMIT":           {"EXTRACT_DAILY_LIMIT": "-1"},
		"heartbeat が stale 以上":          {"EXTRACT_HEARTBEAT_INTERVAL": "3m", "EXTRACT_STALE_AFTER": "2m"},
	}
	for name, extra := range cases {
		t.Run(name, func(t *testing.T) {
			m := valid()
			for k, v := range extra {
				m[k] = v
			}
			if _, err := Load(env(m)); err == nil {
				t.Fatal("設定エラーになるはず")
			}
		})
	}
}
