package middleware

import (
	"encoding/json"
	"os"
	"testing"
	"time"
)

// TypeScript 側（lib/api/sign.test.ts）と同じ testdata/auth-signature-vectors.json を使い、両側が同じ署名を作ることを確かめる。
func TestSignatureVectorsSharedWithTypeScript(t *testing.T) {
	raw, err := os.ReadFile("../../testdata/auth-signature-vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Secret string `json:"secret"`
		Cases  []struct {
			Name      string `json:"name"`
			Timestamp int64  `json:"timestamp"`
			Sub       string `json:"sub"`
			Email     string `json:"email"`
			Method    string `json:"method"`
			Target    string `json:"target"`
			Canonical string `json:"canonicalTarget"`
			Signature string `json:"signature"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(raw, &v); err != nil {
		t.Fatal(err)
	}
	if len(v.Cases) == 0 {
		t.Fatal("no vectors")
	}
	for _, c := range v.Cases {
		t.Run(c.Name, func(t *testing.T) {
			if got := CanonicalTarget(c.Target); got != c.Canonical {
				t.Errorf("canonical = %q, want %q", got, c.Canonical)
			}
			if got := Sign(v.Secret, time.Unix(c.Timestamp, 0), c.Sub, c.Email, c.Method, c.Target); got != c.Signature {
				t.Errorf("signature = %s, want %s", got, c.Signature)
			}
		})
	}
}
