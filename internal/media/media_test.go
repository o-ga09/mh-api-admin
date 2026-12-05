package media

import (
	"context"
	"errors"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/repository"
	"github.com/o-ga09/mh-api-admin/internal/service"
	"github.com/o-ga09/mh-api-admin/internal/testdb"
)

var testR2 = config.R2{AccountID: "acct123", AccessKeyID: "AKIATEST", SecretAccessKey: "super-secret-key", Bucket: "mh-api-admin-media"}

func parse(t *testing.T, raw string) *url.URL {
	t.Helper()
	u, err := url.Parse(raw)
	if err != nil {
		t.Fatal(err)
	}
	return u
}

func TestPresignPut(t *testing.T) {
	p := NewS3Presigner(testR2)
	key := "images/2026/12/04/0b5c2f9e-8c61-4a0c-9d57-3f1d2a6b7c80.png"
	raw, headers, err := p.PresignPut(context.Background(), key, "image/png", 1234, 10*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	u := parse(t, raw)
	q := u.Query()
	if u.Scheme != "https" || u.Host != "acct123.r2.cloudflarestorage.com" {
		t.Errorf("endpoint: %s://%s", u.Scheme, u.Host)
	}
	if u.Path != "/mh-api-admin-media/"+key {
		t.Errorf("path = %q", u.Path)
	}
	if q.Get("X-Amz-Algorithm") != "AWS4-HMAC-SHA256" {
		t.Errorf("algorithm = %q", q.Get("X-Amz-Algorithm"))
	}
	if q.Get("X-Amz-Expires") != "600" {
		t.Errorf("expires = %q, want 600", q.Get("X-Amz-Expires"))
	}
	if cred := q.Get("X-Amz-Credential"); !strings.HasPrefix(cred, "AKIATEST/") || !strings.HasSuffix(cred, "/auto/s3/aws4_request") {
		t.Errorf("credential = %q (region must be auto)", cred)
	}
	if !regexp.MustCompile(`^[0-9a-f]{64}$`).MatchString(q.Get("X-Amz-Signature")) {
		t.Errorf("signature = %q", q.Get("X-Amz-Signature"))
	}
	signed := q.Get("X-Amz-SignedHeaders")
	for _, h := range []string{"host", "content-type", "content-length"} {
		if !strings.Contains(signed, h) {
			t.Errorf("signed headers %q must include %s", signed, h)
		}
	}
	if headers["Content-Type"] != "image/png" {
		t.Errorf("headers = %v", headers)
	}
	if strings.Contains(raw, "super-secret-key") {
		t.Error("secret must not appear in the URL")
	}
}

func TestPresignPutBindsSizeAndType(t *testing.T) {
	p := NewS3Presigner(testR2)
	sig := func(ct string, size int64) string {
		raw, _, err := p.PresignPut(context.Background(), "images/k.png", ct, size, time.Minute)
		if err != nil {
			t.Fatal(err)
		}
		return parse(t, raw).Query().Get("X-Amz-Signature")
	}
	// 日時（X-Amz-Date）が秒単位で変わりうるので、同じ入力で 2 回の署名が一致するときだけ比較する
	a, b := sig("image/png", 100), sig("image/png", 100)
	if a != b {
		t.Skip("clock ticked between signatures")
	}
	if sig("image/png", 101) == a {
		t.Error("signature must depend on content-length")
	}
	if sig("image/jpeg", 100) == a {
		t.Error("signature must depend on content-type")
	}
}

func TestPresignGet(t *testing.T) {
	p := NewS3Presigner(testR2)
	raw, err := p.PresignGet(context.Background(), "videos/2026/12/04/x.mp4", 5*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	u := parse(t, raw)
	q := u.Query()
	if u.Host != "acct123.r2.cloudflarestorage.com" || u.Path != "/mh-api-admin-media/videos/2026/12/04/x.mp4" {
		t.Errorf("url = %s", raw)
	}
	if q.Get("X-Amz-Expires") != "300" || q.Get("X-Amz-Signature") == "" {
		t.Errorf("query = %v", q)
	}
	if signed := q.Get("X-Amz-SignedHeaders"); signed != "host" {
		t.Errorf("signed headers = %q, want host only", signed)
	}
}

func TestObjectKey(t *testing.T) {
	at := time.Date(2026, 12, 4, 23, 30, 0, 0, time.FixedZone("JST", 9*3600)) // UTC では 14:30、同じ日
	if got := objectKey(model.MediaImage, at, "abc", "png"); got != "images/2026/12/04/abc.png" {
		t.Errorf("key = %q", got)
	}
	at = time.Date(2026, 12, 5, 1, 0, 0, 0, time.FixedZone("JST", 9*3600)) // UTC では前日
	if got := objectKey(model.MediaVideo, at, "abc", "mp4"); got != "videos/2026/12/04/abc.mp4" {
		t.Errorf("key = %q (date must be UTC)", got)
	}
}

func TestUUIDv4(t *testing.T) {
	re := regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`)
	seen := map[string]bool{}
	for range 100 {
		id := uuidV4()
		if !re.MatchString(id) || seen[id] {
			t.Fatalf("bad or duplicate uuid %q", id)
		}
		seen[id] = true
	}
}

func TestValidate(t *testing.T) {
	s := &Service{Opts: Options{MaxBytes: map[string]int64{model.MediaImage: 1000, model.MediaVideo: 5000}}}
	ok := UploadRequest{Kind: "image", Filename: "boss.PNG", ContentType: "image/png", Size: 1000}
	if err := s.validate(ok); err != nil {
		t.Fatalf("valid request rejected: %v", err)
	}
	cases := map[string]struct {
		mut   func(*UploadRequest)
		field string
	}{
		"unknown kind":         {func(r *UploadRequest) { r.Kind = "audio" }, "kind"},
		"type of other kind":   {func(r *UploadRequest) { r.ContentType = "video/mp4" }, "contentType"},
		"svg is not allowed":   {func(r *UploadRequest) { r.ContentType = "image/svg+xml" }, "contentType"},
		"empty filename":       {func(r *UploadRequest) { r.Filename = " " }, "filename"},
		"path separator":       {func(r *UploadRequest) { r.Filename = "../a.png" }, "filename"},
		"backslash":            {func(r *UploadRequest) { r.Filename = `a\b.png` }, "filename"},
		"control char":         {func(r *UploadRequest) { r.Filename = "a\x00.png" }, "filename"},
		"too long filename":    {func(r *UploadRequest) { r.Filename = strings.Repeat("あ", 256) + ".png" }, "filename"},
		"extension mismatch":   {func(r *UploadRequest) { r.Filename = "a.jpg" }, "filename"},
		"no extension":         {func(r *UploadRequest) { r.Filename = "a" }, "filename"},
		"zero size":            {func(r *UploadRequest) { r.Size = 0 }, "size"},
		"over the image limit": {func(r *UploadRequest) { r.Size = 1001 }, "size"},
		"video over the limit": {func(r *UploadRequest) {
			r.Kind, r.ContentType, r.Filename, r.Size = "video", "video/mp4", "a.mp4", 5001
		}, "size"},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			r := ok
			tc.mut(&r)
			err := s.validate(r)
			ve, isVE := err.(*service.ValidationError)
			if !isVE || ve.Fields[0].Field != tc.field {
				t.Fatalf("err = %v, want validation error on %s", err, tc.field)
			}
		})
	}
	for _, r := range []UploadRequest{
		{Kind: "image", Filename: "a.jpeg", ContentType: "image/jpeg", Size: 1},
		{Kind: "video", Filename: "clip.mov", ContentType: "video/quicktime", Size: 5000},
	} {
		if err := s.validate(r); err != nil {
			t.Errorf("%+v rejected: %v", r, err)
		}
	}
}

func TestUnavailableWithoutPresigner(t *testing.T) {
	s := New(nil, repository.Media{}, nil, Options{})
	if _, err := s.IssueView(context.Background(), 1); err != service.ErrUnavailable {
		t.Errorf("IssueView: %v", err)
	}
	if _, err := s.IssueUpload(context.Background(), UploadRequest{}); err != service.ErrUnavailable {
		t.Errorf("IssueUpload: %v", err)
	}
}

func TestListFiltersByKindAndPages(t *testing.T) {
	env := testdb.New(t)
	repo := repository.Media{Table: env.Config.DB.AdminName + ".media_asset"}
	s := New(env.Conns, repo, nil, Options{})
	add := func(kind, ct, key string) {
		t.Helper()
		if err := repo.Create(env.Conns.Write, &model.MediaAsset{Kind: kind, ObjectKey: key, Filename: key, ContentType: ct, SizeBytes: 1, CreatedByEmail: "o@example.com"}); err != nil {
			t.Fatal(err)
		}
	}
	add(model.MediaImage, "image/png", "images/a.png")
	add(model.MediaVideo, "video/mp4", "videos/b.mp4")
	add(model.MediaImage, "image/png", "images/c.png")

	// R2 が未設定（Presigner が nil）でも一覧は返せる
	all, err := s.List(t.Context(), repository.MediaQuery{})
	if err != nil || all.Total != 3 || all.Items[0].ObjectKey != "images/c.png" || all.Page != 1 || all.PageSize != repository.DefaultPageSize {
		t.Fatalf("all: %+v %v", all, err)
	}
	imgs, err := s.List(t.Context(), repository.MediaQuery{Kind: model.MediaImage, PageSize: 1, Page: 2})
	if err != nil || imgs.Total != 2 || len(imgs.Items) != 1 || imgs.Items[0].ObjectKey != "images/a.png" {
		t.Fatalf("images page 2: %+v %v", imgs, err)
	}
	var br *service.BadRequestError
	if _, err := s.List(t.Context(), repository.MediaQuery{Kind: "audio"}); !errors.As(err, &br) {
		t.Fatalf("bad kind: %v", err)
	}
}
