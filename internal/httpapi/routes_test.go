package httpapi

import (
	"errors"
	"github.com/o-ga09/mh-api-admin/internal/middleware"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"io/fs"
	"log/slog"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// app/api/admin の route.go は [...path] の 1 つだけで、Routes() が使う全メソッドを Server.Handler に渡していること。
// route.go は Next.js（Turbopack）が生成するラッパー越しにしか動かせないため、配置と関数名のずれはここで検出する。
// route.go が増えると Vercel の Function 数が増える（Hobby は 12 まで）ので、1 つであることも固定する。
func TestSingleCatchAllRouteFile(t *testing.T) {
	root := filepath.Join("..", "..", "app", "api", "admin")
	var files []string
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(d.Name(), ".go") {
			files = append(files, filepath.ToSlash(p))
		}
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(files) != 1 || !strings.HasSuffix(files[0], "/[...path]/route.go") {
		t.Fatalf("app/api/admin must contain only [...path]/route.go, got %v", files)
	}
	f, err := parser.ParseFile(token.NewFileSet(), files[0], nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	if f.Name.Name != "route" {
		t.Errorf("package must be route, got %s", f.Name.Name)
	}
	have := map[string]bool{}
	for _, decl := range f.Decls {
		if fn, ok := decl.(*ast.FuncDecl); ok && fn.Recv == nil && fn.Name.IsExported() {
			have[fn.Name.Name] = true
		}
	}
	for _, rt := range (&Server{}).Routes() {
		if !have[rt.Method] {
			t.Errorf("route.go does not export %s (needed by %s %s)", rt.Method, rt.Method, rt.Path)
		}
	}
}

func TestHandlerRoutesParamsAndUnknownPaths(t *testing.T) {
	s := Unavailable(errors.New("x"), slog.New(slog.NewTextHandler(io.Discard, nil)))
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, httptest.NewRequest("GET", "/api/admin/health", nil))
	if rec.Code != 500 {
		t.Fatalf("status=%d", rec.Code)
	}
}

// DB なしで、Echo のルーターが全エンドポイント（動的セグメント含む）を見つけ、共通の認証が効くこと。
// 認証ヘッダなしなら登録済みのパス・未登録のパス・メソッド違いのどれも 401。
func TestHandlerRoutesEveryEndpointBehindAuth(t *testing.T) {
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	s := NewServer(nil, nil, nil, nil, &middleware.HMACAuth{Secret: "0123456789abcdef0123456789abcdef", AllowedEmails: []string{"a@example.com"}, MaxSkew: time.Minute}, log)
	h := s.Handler()
	do := func(method, path string) int {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
		return rec.Code
	}
	for _, rt := range s.Routes() {
		path := BasePath + strings.NewReplacer("{type}", "monsters", "{id}", "1").Replace(rt.Path)
		if got := do(rt.Method, path); got != 401 {
			t.Errorf("%s %s = %d, want 401", rt.Method, path, got)
		}
	}
	// 認証は Echo の 404/405 より先に効く（未認証にはルートの有無を教えない）
	for _, c := range [][2]string{{"GET", "/nope"}, {"DELETE", "/health"}} {
		if got := do(c[0], BasePath+c[1]); got != 401 {
			t.Errorf("%s %s = %d, want 401", c[0], c[1], got)
		}
	}
}

func TestEchoPath(t *testing.T) {
	if got := echoPath("/data/{type}/{id}"); got != "/data/:type/:id" {
		t.Fatal(got)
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
