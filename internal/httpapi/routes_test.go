package httpapi

import (
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"io/fs"
	"log/slog"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/o-ga09/mh-api-admin/internal/middleware"
)

var paramSegment = regexp.MustCompile(`\[(\w+)\]`)

// app/api/admin 配下の route.go が Routes() の表と過不足なく一致していること（ディレクトリ = パス、[x] = 動的セグメント、
// エクスポートされた関数名 = メソッド）。catch-all（[...x]）は置かない。
// route.go は Next.js（Turbopack）が生成するラッパー越しにしか動かせないため、配置と関数名のずれはここで検出する。
func TestRouteFilesMatchRoutes(t *testing.T) {
	root := filepath.Join("..", "..", "app", "api", "admin")
	got := map[string]bool{}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(d.Name(), ".go") {
			return err
		}
		rel, _ := filepath.Rel(root, filepath.Dir(p))
		if d.Name() != "route.go" || strings.Contains(rel, "...") {
			t.Errorf("unexpected file %s (only route.go under static or [param] directories is allowed)", filepath.ToSlash(p))
			return nil
		}
		path := paramSegment.ReplaceAllString("/"+filepath.ToSlash(rel), "{$1}")
		f, err := parser.ParseFile(token.NewFileSet(), p, nil, 0)
		if err != nil {
			return err
		}
		if f.Name.Name != "route" {
			t.Errorf("%s: package must be route, got %s", filepath.ToSlash(p), f.Name.Name)
		}
		for _, decl := range f.Decls {
			if fn, ok := decl.(*ast.FuncDecl); ok && fn.Recv == nil && fn.Name.IsExported() {
				got[fn.Name.Name+" "+path] = true
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{}
	for _, rt := range (&Server{}).Routes() {
		want[rt.Method+" "+rt.Path] = true
	}
	for k := range want {
		if !got[k] {
			t.Errorf("route.go is missing for %s", k)
		}
	}
	for k := range got {
		if !want[k] {
			t.Errorf("route.go exports %s, which is not in Routes()", k)
		}
	}
}

// DB なしで、全エンドポイント（動的セグメント含む）が route.go と同じ Handle 経由で動き、共通の認証が効くこと。
// 認証ヘッダなしなら全エンドポイントが 401。
func TestHandlerEveryEndpointBehindAuth(t *testing.T) {
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	s := NewServer(nil, nil, nil, nil, &middleware.HMACAuth{Secret: "0123456789abcdef0123456789abcdef", AllowedEmails: []string{"a@example.com"}, MaxSkew: time.Minute}, log)
	h := s.Handler()
	for _, rt := range s.Routes() {
		path := BasePath + strings.NewReplacer("{type}", "monsters", "{id}", "1").Replace(rt.Path)
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(rt.Method, path, nil))
		if rec.Code != 401 {
			t.Errorf("%s %s = %d, want 401", rt.Method, path, rec.Code)
		}
	}
}

func TestHandlerUnavailableReturns500(t *testing.T) {
	s := Unavailable(errors.New("x"), slog.New(slog.NewTextHandler(io.Discard, nil)))
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, httptest.NewRequest("GET", "/api/admin/health", nil))
	if rec.Code != 500 {
		t.Fatalf("status=%d", rec.Code)
	}
}

func TestUnavailableReturns500WithoutDetails(t *testing.T) {
	s := Unavailable(errors.New("DB_HOST is required"), slog.New(slog.NewTextHandler(io.Discard, nil)))
	rec := httptest.NewRecorder()
	s.Handle(s.Health)(rec, httptest.NewRequest("GET", "/api/admin/health", nil))
	if rec.Code != 500 || strings.Contains(rec.Body.String(), "DB_HOST") {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body)
	}
}
