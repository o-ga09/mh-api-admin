package extract

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

// R2（S3 互換）の代わりに httptest のサーバーへ向けて、取得・上限・不在の扱いを検証する（実 R2 には接続しない）。
func newFetcherAgainst(t *testing.T, h http.HandlerFunc) *R2Fetcher {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	return &R2Fetcher{bucket: "mh-api-admin-media", client: s3.New(s3.Options{
		Region: "auto", BaseEndpoint: aws.String(srv.URL), UsePathStyle: true,
		Credentials: credentials.NewStaticCredentialsProvider("AKIATEST", "secret", ""),
	})}
}

func TestR2Fetcher(t *testing.T) {
	f := newFetcherAgainst(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/mh-api-admin-media/images/ok.png":
			_, _ = io.WriteString(w, "0123456789")
		case "/mh-api-admin-media/videos/big.mp4":
			_, _ = io.WriteString(w, "0123456789abcdef")
		default:
			w.Header().Set("Content-Type", "application/xml")
			w.WriteHeader(http.StatusNotFound)
			_, _ = io.WriteString(w, `<?xml version="1.0"?><Error><Code>NoSuchKey</Code><Message>missing</Message></Error>`)
		}
	})
	got, err := f.Fetch(t.Context(), "images/ok.png", 10)
	if err != nil || string(got) != "0123456789" {
		t.Fatalf("ok: %q %v", got, err)
	}
	if _, err := f.Fetch(t.Context(), "videos/big.mp4", 10); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("too large: %v", err)
	}
	if _, err := f.Fetch(t.Context(), "images/none.png", 10); !errors.Is(err, ErrNotFound) {
		t.Fatalf("not found: %v", err)
	}
}
