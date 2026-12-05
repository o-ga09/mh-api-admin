package middleware

import (
	"net/http"
	"net/http/httptest"

	"github.com/o-ga09/mh-api-admin/internal/handler"
	"strconv"
	"testing"
	"time"
)

const secret = "test-secret-test-secret-test-secret-00"

func authn(now time.Time) *HMACAuth {
	return &HMACAuth{
		Secret: secret, AllowedEmails: []string{"owner@example.com"}, AllowedSubs: []string{"sub-owner"},
		MaxSkew: time.Minute, Now: func() time.Time { return now },
	}
}

func signed(now time.Time, sub, email, method, target string) *http.Request {
	r := httptest.NewRequest(method, target, nil)
	r.Header.Set(HeaderSub, sub)
	r.Header.Set(HeaderEmail, email)
	r.Header.Set(HeaderTimestamp, strconv.FormatInt(now.Unix(), 10))
	r.Header.Set(HeaderSignature, Sign(secret, now, sub, email, method, target))
	return r
}

func statusOf(t *testing.T, err error) int {
	t.Helper()
	if err == nil {
		return 200
	}
	ae, ok := err.(*handler.StatusError)
	if !ok {
		t.Fatalf("unexpected error type %T", err)
	}
	return ae.Status
}

func TestAuthenticate(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	a := authn(now)

	t.Run("allowed by email", func(t *testing.T) {
		actor, err := a.Authenticate(signed(now, "other-sub", "Owner@Example.com", "GET", "/api/admin/audit?page=2"))
		if err != nil || actor.Sub != "other-sub" {
			t.Fatalf("actor=%+v err=%v", actor, err)
		}
	})
	t.Run("allowed by sub", func(t *testing.T) {
		if _, err := a.Authenticate(signed(now, "sub-owner", "x@example.com", "GET", "/x")); err != nil {
			t.Fatal(err)
		}
	})
	t.Run("not in allowlist is 403", func(t *testing.T) {
		_, err := a.Authenticate(signed(now, "sub-x", "x@example.com", "GET", "/x"))
		if got := statusOf(t, err); got != 403 {
			t.Fatalf("status = %d", got)
		}
	})
	t.Run("missing headers is 401", func(t *testing.T) {
		_, err := a.Authenticate(httptest.NewRequest("GET", "/x", nil))
		if got := statusOf(t, err); got != 401 {
			t.Fatalf("status = %d", got)
		}
	})
	t.Run("signature bound to method and target", func(t *testing.T) {
		r := signed(now, "sub-owner", "owner@example.com", "GET", "/api/admin/audit")
		r.Method = "DELETE"
		if got := statusOf(t, func() error { _, e := a.Authenticate(r); return e }()); got != 401 {
			t.Fatalf("method swap: status = %d", got)
		}
		r2 := signed(now, "sub-owner", "owner@example.com", "GET", "/api/admin/audit")
		r2.URL.RawQuery = "page=9"
		if got := statusOf(t, func() error { _, e := a.Authenticate(r2); return e }()); got != 401 {
			t.Fatalf("query swap: status = %d", got)
		}
	})
	t.Run("forged identity with valid signature of another identity", func(t *testing.T) {
		r := signed(now, "sub-x", "x@example.com", "GET", "/x")
		r.Header.Set(HeaderSub, "sub-owner")
		if got := statusOf(t, func() error { _, e := a.Authenticate(r); return e }()); got != 401 {
			t.Fatalf("status = %d", got)
		}
	})
	t.Run("expired and future timestamps", func(t *testing.T) {
		for _, d := range []time.Duration{-2 * time.Minute, 2 * time.Minute, -time.Minute - time.Second, time.Minute + time.Second} {
			r := signed(now.Add(d), "sub-owner", "owner@example.com", "GET", "/x")
			if got := statusOf(t, func() error { _, e := a.Authenticate(r); return e }()); got != 401 {
				t.Fatalf("skew %v: status = %d", d, got)
			}
		}
	})
	t.Run("timestamps within max skew boundary are accepted", func(t *testing.T) {
		for _, d := range []time.Duration{-time.Minute, time.Minute} {
			r := signed(now.Add(d), "sub-owner", "owner@example.com", "GET", "/x")
			if _, err := a.Authenticate(r); err != nil {
				t.Fatalf("skew %v should succeed: %v", d, err)
			}
		}
	})
	t.Run("invalid timestamp format is 401", func(t *testing.T) {
		for _, bad := range []string{"not-a-number", "12.34", "99999999999999999999999"} {
			r := signed(now, "sub-owner", "owner@example.com", "GET", "/x")
			r.Header.Set(HeaderTimestamp, bad)
			if got := statusOf(t, func() error { _, e := a.Authenticate(r); return e }()); got != 401 {
				t.Fatalf("timestamp %q: status = %d, want 401", bad, got)
			}
		}
	})
	t.Run("signature mismatch cases are 401", func(t *testing.T) {
		cases := []struct {
			name   string
			mutate func(*http.Request)
		}{
			{"wrong secret", func(r *http.Request) {
				r.Header.Set(HeaderSignature, Sign("another-secret-another-secret-0000000", now, "sub-owner", "owner@example.com", "GET", "/x"))
			}},
			{"tampered signature", func(r *http.Request) {
				sig := r.Header.Get(HeaderSignature)
				r.Header.Set(HeaderSignature, "0000"+sig[4:])
			}},
			{"non-hex signature", func(r *http.Request) {
				r.Header.Set(HeaderSignature, "zzzz")
			}},
			{"tampered email", func(r *http.Request) {
				r.Header.Set(HeaderEmail, "attacker@example.com")
			}},
			{"tampered path", func(r *http.Request) {
				r.URL.Path = "/api/admin/data/item"
			}},
		}
		for _, tc := range cases {
			t.Run(tc.name, func(t *testing.T) {
				r := signed(now, "sub-owner", "owner@example.com", "GET", "/x")
				tc.mutate(r)
				if got := statusOf(t, func() error { _, e := a.Authenticate(r); return e }()); got != 401 {
					t.Fatalf("%s: status = %d, want 401", tc.name, got)
				}
			})
		}
	})
	t.Run("uppercase hex signature is accepted", func(t *testing.T) {
		r := signed(now, "sub-owner", "owner@example.com", "GET", "/x")
		sig := r.Header.Get(HeaderSignature)
		b := []byte(sig)
		for i, c := range b {
			if c >= 'a' && c <= 'f' {
				b[i] = c - ('a' - 'A')
			}
		}
		r.Header.Set(HeaderSignature, string(b))
		if _, err := a.Authenticate(r); err != nil {
			t.Fatalf("uppercase hex signature failed: %v", err)
		}
	})
	t.Run("empty allowlist denies everyone", func(t *testing.T) {
		e := authn(now)
		e.AllowedEmails, e.AllowedSubs = nil, nil
		_, err := e.Authenticate(signed(now, "", "", "GET", "/x"))
		if got := statusOf(t, err); got != 401 { // sub が空なので署名前に拒否
			t.Fatalf("status = %d", got)
		}
		_, err = e.Authenticate(signed(now, "s", "", "GET", "/x"))
		if got := statusOf(t, err); got != 403 {
			t.Fatalf("status = %d", got)
		}
	})
}

func TestCanonicalTarget(t *testing.T) {
	// 同じ意味のクエリは、エンコードの違い（Next.js の再エンコードなど）や順序によらず同じ正規形になる
	same := []string{
		"/api/admin/audit?from=2020-01-01T00:00:00Z&actor=a+b",
		"/api/admin/audit?actor=a%20b&from=2020-01-01T00%3A00%3A00Z",
		"/api/admin/audit?from=2020-01-01T00%3a00%3a00Z&actor=a%20b",
	}
	want := "/api/admin/audit?actor=a%20b&from=2020-01-01T00%3A00%3A00Z"
	for _, s := range same {
		if got := CanonicalTarget(s); got != want {
			t.Errorf("CanonicalTarget(%q) = %q, want %q", s, got, want)
		}
	}
	if got := CanonicalTarget("/x?filter.name=%E3%83%AA&k=1&k=2"); got != "/x?filter.name=%E3%83%AA&k=1&k=2" {
		t.Errorf("multi-value / UTF-8: %q", got)
	}
	if got := CanonicalTarget("/x"); got != "/x" {
		t.Errorf("no query: %q", got)
	}
}

func TestAuthenticateToleratesQueryReencoding(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	a := authn(now)
	r := signed(now, "sub-owner", "owner@example.com", "GET", "/api/admin/audit?from=2020-01-01T00:00:00Z")
	r.URL.RawQuery = "from=2020-01-01T00%3A00%3A00Z" // Next.js が再エンコードした形
	if _, err := a.Authenticate(r); err != nil {
		t.Fatal(err)
	}
}
