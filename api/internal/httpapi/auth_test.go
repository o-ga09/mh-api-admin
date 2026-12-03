package httpapi

import (
	"net/http"
	"net/http/httptest"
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
	ae, ok := err.(*authError)
	if !ok {
		t.Fatalf("unexpected error type %T", err)
	}
	return ae.status
}

func TestAuthenticate(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	a := authn(now)

	t.Run("allowed by email", func(t *testing.T) {
		actor, err := a.Authenticate(signed(now, "other-sub", "Owner@Example.com", "GET", "/v1/admin/audit?page=2"))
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
		r := signed(now, "sub-owner", "owner@example.com", "GET", "/v1/admin/audit")
		r.Method = "DELETE"
		if got := statusOf(t, func() error { _, e := a.Authenticate(r); return e }()); got != 401 {
			t.Fatalf("method swap: status = %d", got)
		}
		r2 := signed(now, "sub-owner", "owner@example.com", "GET", "/v1/admin/audit")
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
		for _, d := range []time.Duration{-2 * time.Minute, 2 * time.Minute} {
			r := signed(now.Add(d), "sub-owner", "owner@example.com", "GET", "/x")
			if got := statusOf(t, func() error { _, e := a.Authenticate(r); return e }()); got != 401 {
				t.Fatalf("skew %v: status = %d", d, got)
			}
		}
	})
	t.Run("wrong secret", func(t *testing.T) {
		r := signed(now, "sub-owner", "owner@example.com", "GET", "/x")
		r.Header.Set(HeaderSignature, Sign("another-secret-another-secret-0000000", now, "sub-owner", "owner@example.com", "GET", "/x"))
		if got := statusOf(t, func() error { _, e := a.Authenticate(r); return e }()); got != 401 {
			t.Fatalf("status = %d", got)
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
