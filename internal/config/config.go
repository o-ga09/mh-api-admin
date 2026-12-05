// Package config は環境変数から設定を読む。シークレットはコードに置かない。
package config

import (
	"errors"
	"fmt"
	"net/url"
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

// R2 は素材（画像・動画）を置く Cloudflare R2 の設定（ADR-0005）。R2_ACCOUNT_ID などが 1 つも無ければ
// 無効（Enabled が偽）で、素材の API は 503 を返す。一部だけ設定されている場合は設定エラー。
type R2 struct {
	AccountID       string
	AccessKeyID     string
	SecretAccessKey string
	Bucket          string
	UploadExpiry    time.Duration // アップロード（PUT）用の署名付き URL の有効期限
	ViewExpiry      time.Duration // 閲覧（GET）用の署名付き URL の有効期限
	MaxImageBytes   int64
	MaxVideoBytes   int64
}

// Enabled は R2 の接続情報が揃っているか。
func (r R2) Enabled() bool { return r.AccountID != "" }

// Endpoint は R2 の S3 互換 API のエンドポイント。
func (r R2) Endpoint() string { return "https://" + r.AccountID + ".r2.cloudflarestorage.com" }

// Health はヘルス取得（GET /api/admin/health）の設定。
type Health struct {
	APIURL       string        // MH-API の死活確認の URL
	K8sNamespace string        // Pod / Deployment の状態を見る namespace
	CacheTTL     time.Duration // 取得結果を使い回す時間（画面表示のたびの取得を抑える）
	Timeout      time.Duration // 1 項目あたりの取得の打ち切り時間
}

// Vertex は抽出に使う Vertex AI の設定（ADR-0004）。VERTEX_PROJECT が無ければ無効（Enabled が偽）で、
// 抽出ジョブの作成は 503 を返す。認証はアプリケーションのデフォルト認証情報（ADC）で、本番は
// GOOGLE_APPLICATION_CREDENTIALS にサービスアカウントキー（JSON）のファイルを指す（SealedSecret をマウントする）。
type Vertex struct {
	Project       string
	Location      string // global / us / eu / リージョン名。gemini-4-hydrogen は global・us・eu で提供される
	Model         string
	ThinkingLevel string // minimal / low / medium / high / xhigh。空ならモデルの既定
}

// Enabled は Vertex AI の接続先が設定されているか。
func (v Vertex) Enabled() bool { return v.Project != "" }

// Extract は抽出ジョブのワーカーと使用量の上限の設定。
type Extract struct {
	Concurrency    int           // 同時に実行するジョブの数
	PollInterval   time.Duration // 待機中のジョブを探す間隔
	Timeout        time.Duration // 1 回の抽出（素材の取得 + Vertex AI の呼び出し）の打ち切り時間
	MaxAttempts    int           // 一時的なエラーのときの試行回数（1 回目を含む）
	DailyLimit     int           // 24 時間あたりに作成・再実行できるジョブの数
	MaxInputBytes  int64         // Vertex AI へ inline で渡す素材の最大バイト数
	ShutdownGrace  time.Duration // 終了時に実行中のジョブの完了を待つ時間
	RetryBackoff   time.Duration // 試行の間隔の基準（試行ごとに倍にする）
	HeartbeatEvery time.Duration // 抽出中のジョブの生存を記録する間隔
	StaleAfter     time.Duration // この時間 heartbeat が途絶えた抽出中のジョブを待機に戻す
	ProgressEvery  time.Duration // ストリーミング抽出の途中状態を DB へ保存する最小の間隔（0 なら出力が届くたび）
}

type Config struct {
	DB      DB
	Auth    Auth
	R2      R2
	Health  Health
	Vertex  Vertex
	Extract Extract
}

// maxInlineBytes は Vertex AI（GenerateContent）の inline 部品の上限（256 MB）。
// https://cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/4-hydrogen
const maxInlineBytes = 256 << 20

// maxPresignExpiry は SigV4 の署名付き URL の有効期限の上限（7 日）。
const maxPresignExpiry = 7 * 24 * time.Hour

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

	size := func(key string, def int64) int64 {
		v := strings.TrimSpace(getenv(key))
		if v == "" {
			return def
		}
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n <= 0 {
			errs = append(errs, fmt.Errorf("%s must be a positive integer", key))
			return def
		}
		return n
	}

	cfg := Config{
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
		R2: R2{
			AccountID:       strings.TrimSpace(getenv("R2_ACCOUNT_ID")),
			AccessKeyID:     strings.TrimSpace(getenv("R2_ACCESS_KEY_ID")),
			SecretAccessKey: strings.TrimSpace(getenv("R2_SECRET_ACCESS_KEY")),
			Bucket:          str("R2_BUCKET", "mh-api-admin"),
			UploadExpiry:    dur("R2_UPLOAD_URL_TTL", 10*time.Minute),
			ViewExpiry:      dur("R2_VIEW_URL_TTL", 5*time.Minute),
			MaxImageBytes:   size("R2_MAX_IMAGE_BYTES", 20<<20),
			MaxVideoBytes:   size("R2_MAX_VIDEO_BYTES", 1<<30),
		},
		Health: Health{
			APIURL:       str("HEALTH_API_URL", "https://api.mh-api.com/v1/health"),
			K8sNamespace: str("HEALTH_K8S_NAMESPACE", "mh-api"),
			CacheTTL:     dur("HEALTH_CACHE_TTL", 30*time.Second),
			Timeout:      dur("HEALTH_TIMEOUT", 5*time.Second),
		},
		Vertex: Vertex{
			Project:       strings.TrimSpace(getenv("VERTEX_PROJECT")),
			Location:      str("VERTEX_LOCATION", "global"),
			Model:         str("VERTEX_MODEL", "gemini-4-hydrogen"),
			ThinkingLevel: strings.ToLower(strings.TrimSpace(getenv("VERTEX_THINKING_LEVEL"))),
		},
		Extract: Extract{
			Concurrency:    num("EXTRACT_CONCURRENCY", 1),
			PollInterval:   dur("EXTRACT_POLL_INTERVAL", 5*time.Second),
			Timeout:        dur("EXTRACT_TIMEOUT", 10*time.Minute),
			MaxAttempts:    num("EXTRACT_MAX_ATTEMPTS", 3),
			DailyLimit:     num("EXTRACT_DAILY_LIMIT", 50),
			MaxInputBytes:  size("EXTRACT_MAX_INPUT_BYTES", 50<<20),
			ShutdownGrace:  dur("EXTRACT_SHUTDOWN_GRACE", 15*time.Second),
			RetryBackoff:   dur("EXTRACT_RETRY_BACKOFF", 5*time.Second),
			HeartbeatEvery: dur("EXTRACT_HEARTBEAT_INTERVAL", 30*time.Second),
			StaleAfter:     dur("EXTRACT_STALE_AFTER", 2*time.Minute),
			ProgressEvery:  dur("EXTRACT_PROGRESS_INTERVAL", 300*time.Millisecond),
		},
	}
	if u, err := url.Parse(cfg.Health.APIURL); err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
		errs = append(errs, errors.New("HEALTH_API_URL must be an http(s) URL"))
	}
	if !validDNSLabel(cfg.Health.K8sNamespace) {
		errs = append(errs, errors.New("HEALTH_K8S_NAMESPACE must be a valid namespace name"))
	}
	if r2 := cfg.R2; r2.AccountID != "" || r2.AccessKeyID != "" || r2.SecretAccessKey != "" {
		if r2.AccountID == "" || r2.AccessKeyID == "" || r2.SecretAccessKey == "" {
			errs = append(errs, errors.New("R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY must be set together"))
		}
		if r2.AccountID != "" && !validIdent(r2.AccountID) {
			errs = append(errs, errors.New("R2_ACCOUNT_ID must match [A-Za-z0-9_]+"))
		}
	}
	if v := cfg.Vertex; v.Project != "" && !validVertexName(v.Project) {
		errs = append(errs, errors.New("VERTEX_PROJECT must match [A-Za-z0-9_.:-]+"))
	}
	if !validVertexName(cfg.Vertex.Location) || !validVertexName(cfg.Vertex.Model) {
		errs = append(errs, errors.New("VERTEX_LOCATION and VERTEX_MODEL must match [A-Za-z0-9_.:-]+"))
	}
	switch cfg.Vertex.ThinkingLevel {
	case "", "minimal", "low", "medium", "high", "xhigh":
	default:
		errs = append(errs, errors.New("VERTEX_THINKING_LEVEL must be one of minimal, low, medium, high, xhigh"))
	}
	if cfg.Extract.MaxInputBytes > maxInlineBytes {
		errs = append(errs, errors.New("EXTRACT_MAX_INPUT_BYTES must be at most 268435456 (Vertex AI's inline limit)"))
	}
	if cfg.Extract.HeartbeatEvery >= cfg.Extract.StaleAfter {
		errs = append(errs, errors.New("EXTRACT_HEARTBEAT_INTERVAL must be shorter than EXTRACT_STALE_AFTER"))
	}
	if cfg.R2.UploadExpiry > maxPresignExpiry || cfg.R2.ViewExpiry > maxPresignExpiry {
		errs = append(errs, errors.New("R2_UPLOAD_URL_TTL and R2_VIEW_URL_TTL must be at most 168h"))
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
	if !validDBName(cfg.DB.Name) || !validDBName(cfg.DB.AdminName) {
		errs = append(errs, errors.New("DB_NAME and ADMIN_DB_NAME must match [A-Za-z0-9_][A-Za-z0-9_-]*"))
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

// validDBName は DB 名の検証。MH-API の本番 DB 名（mh-api-db）にハイフンがあるため '-' を許す（先頭は不可）。
// SQL には GORM の db.Table("<db>.<table>") 経由でバッククォート引用されて渡る。バッククォート・ドット・空白は許さない。
func validDBName(s string) bool {
	return validIdent(strings.ReplaceAll(s, "-", "_")) && !strings.HasPrefix(s, "-")
}

// validVertexName はプロジェクト ID・ロケーション・モデル ID。URL のパスに入るので文字を絞る。
func validVertexName(s string) bool {
	if s == "" {
		return false
	}
	for _, r := range s {
		if r != '_' && r != '.' && r != ':' && r != '-' && (r < '0' || r > '9') && (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') {
			return false
		}
	}
	return true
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

// validDNSLabel は Kubernetes の namespace 名（小文字・数字・ハイフン。63 文字まで）か。API のパスに入れるので厳しめに見る。
func validDNSLabel(s string) bool {
	if s == "" || len(s) > 63 || s[0] == '-' || s[len(s)-1] == '-' {
		return false
	}
	for _, r := range s {
		if r != '-' && (r < '0' || r > '9') && (r < 'a' || r > 'z') {
			return false
		}
	}
	return true
}
