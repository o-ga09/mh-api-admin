// 認証: Next.js が Google ログインで検証した結果を、共有シークレットで署名したヘッダーとして受け取る。
package middleware

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/audit"
	"github.com/o-ga09/mh-api-admin/internal/handler"
)

// 呼び出し元（Next.js）が付けるヘッダー。Google ログインで検証した結果を、共有シークレットで署名して渡す。
//
//	X-Admin-Sub        Google の sub
//	X-Admin-Email      検証済みのメールアドレス
//	X-Admin-Timestamp  署名時刻（UNIX 秒）
//	X-Admin-Signature  hex(HMAC-SHA256(secret, "v1\n{ts}\n{sub}\n{email}\n{METHOD}\n{canonical-target}"))
//
// canonical-target は、パス（デコード済み）と、キー昇順に並べたクエリを、非予約文字（A-Z a-z 0-9 - _ . ~）以外を %XX（大文字）に
// エンコードして "?k=v&k=v" とつないだもの。Next.js はクエリを再エンコードしてから Go に渡す（例: ":" → "%3A"）ため、
// 受け取った文字列そのものではなく、この正規形で署名する。
//
// 署名にメソッドとリクエストターゲット（パス+クエリ）を含めるので、別のリクエストへの使い回しはできない。
// 時刻が MaxSkew を超えて離れたものは拒否する（リプレイ窓）。本文は署名に含めない。
const (
	HeaderSub       = "X-Admin-Sub"
	HeaderEmail     = "X-Admin-Email"
	HeaderTimestamp = "X-Admin-Timestamp"
	HeaderSignature = "X-Admin-Signature"
)

// Sign は署名を作る。Next.js 側の実装と、テストで使う。
// CanonicalTarget は、リクエストターゲット（パス+クエリ）を署名用の正規形にする。
func CanonicalTarget(target string) string {
	u, err := url.ParseRequestURI(target)
	if err != nil {
		return target
	}
	out := u.Path
	q := u.Query()
	keys := make([]string, 0, len(q))
	for k := range q {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	sep := "?"
	for _, k := range keys {
		for _, v := range q[k] {
			out += sep + escape(k) + "=" + escape(v)
			sep = "&"
		}
	}
	return out
}

func escape(s string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '_' || c == '.' || c == '~' {
			b.WriteByte(c)
		} else {
			b.WriteByte('%')
			b.WriteByte(hex[c>>4])
			b.WriteByte(hex[c&15])
		}
	}
	return b.String()
}

// Sign は署名を作る。target はパス+クエリ（正規化は内部で行う）。
func Sign(secret string, ts time.Time, sub, email, method, target string) string {
	m := hmac.New(sha256.New, []byte(secret))
	m.Write([]byte(strings.Join([]string{"v1", strconv.FormatInt(ts.Unix(), 10), sub, email, method, CanonicalTarget(target)}, "\n")))
	return hex.EncodeToString(m.Sum(nil))
}

// Authenticator は署名の検証と許可リストの検査をする。
// 認証方式を差し替えたい（署名付きトークンなど）ときは、このインターフェースを実装する。
type Authenticator interface {
	Authenticate(r *http.Request) (audit.Actor, error)
}

// HMACAuth は共有シークレットの HMAC による Authenticator。
type HMACAuth struct {
	Secret        string
	AllowedEmails []string // 小文字
	AllowedSubs   []string
	MaxSkew       time.Duration
	Now           func() time.Time
}

func (a *HMACAuth) Authenticate(r *http.Request) (audit.Actor, error) {
	sub := r.Header.Get(HeaderSub)
	email := r.Header.Get(HeaderEmail)
	tsStr := r.Header.Get(HeaderTimestamp)
	sig := r.Header.Get(HeaderSignature)
	unauth := &handler.StatusError{Status: http.StatusUnauthorized, Code: "unauthorized", Message: "invalid credentials"}
	if sub == "" || tsStr == "" || sig == "" {
		return audit.Actor{}, unauth
	}
	sec, err := strconv.ParseInt(tsStr, 10, 64)
	if err != nil {
		return audit.Actor{}, unauth
	}
	now := time.Now
	if a.Now != nil {
		now = a.Now
	}
	ts := time.Unix(sec, 0)
	if d := now().Sub(ts); d > a.MaxSkew || d < -a.MaxSkew {
		return audit.Actor{}, unauth
	}
	want := Sign(a.Secret, ts, sub, email, r.Method, r.URL.RequestURI())
	if !hmac.Equal([]byte(want), []byte(strings.ToLower(sig))) {
		return audit.Actor{}, unauth
	}
	// 署名は正しい（Next.js が検証済みの本人情報）。バックエンド側でも許可リストを検査する。
	if !a.allowed(sub, email) {
		return audit.Actor{}, &handler.StatusError{Status: http.StatusForbidden, Code: "forbidden", Message: "account is not allowed"}
	}
	return audit.Actor{Sub: sub, Email: email}, nil
}

func (a *HMACAuth) allowed(sub, email string) bool {
	for _, s := range a.AllowedSubs {
		if hmac.Equal([]byte(s), []byte(sub)) {
			return true
		}
	}
	if email != "" {
		e := strings.ToLower(email)
		for _, x := range a.AllowedEmails {
			if x == e {
				return true
			}
		}
	}
	return false
}
