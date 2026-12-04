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
	"sort"
	"strings"
	"testing"
)

// app/api/admin 配下の route.go が、Routes() の表と過不足なく一致していること。
// route.go は Next.js（Turbopack）が生成するラッパー越しにしか動かせないため、配置と関数名のずれはここで検出する。
func TestRouteFilesMatchRoutes(t *testing.T) {
	root := filepath.Join("..", "..", "app", "api", "admin")

	got := map[string]bool{} // "METHOD /path" → ハンドラ名を含めて検証済み
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || d.Name() != "route.go" {
			return err
		}
		rel, _ := filepath.Rel(root, filepath.Dir(p))
		url := ""
		if rel != "." {
			for _, seg := range strings.Split(filepath.ToSlash(rel), "/") {
				if strings.HasPrefix(seg, "[") && strings.HasSuffix(seg, "]") {
					seg = "{" + seg[1:len(seg)-1] + "}"
				}
				url += "/" + seg
			}
		}
		f, err := parser.ParseFile(token.NewFileSet(), p, nil, 0)
		if err != nil {
			return err
		}
		if f.Name.Name != "route" {
			t.Errorf("%s: package must be route, got %s", p, f.Name.Name)
		}
		vars := map[string]string{} // 変数名 → admin.Chain(admin.X) の X
		for _, decl := range f.Decls {
			gd, ok := decl.(*ast.GenDecl)
			if !ok {
				continue
			}
			for _, spec := range gd.Specs {
				vs, ok := spec.(*ast.ValueSpec)
				if !ok || len(vs.Names) != 1 || len(vs.Values) != 1 {
					continue
				}
				if call, ok := vs.Values[0].(*ast.CallExpr); ok && len(call.Args) >= 1 {
					if sel, ok := call.Args[0].(*ast.SelectorExpr); ok {
						var params []string
						for _, a := range call.Args[1:] {
							if lit, ok := a.(*ast.BasicLit); ok {
								params = append(params, strings.Trim(lit.Value, "\""))
							}
						}
						vars[vs.Names[0].Name] = sel.Sel.Name + "(" + strings.Join(params, ",") + ")"
					}
				}
			}
		}
		for _, decl := range f.Decls {
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || fn.Recv != nil || !fn.Name.IsExported() {
				continue
			}
			// 本体は <変数>(w, r) の 1 文だけ。変数は admin.Chain(admin.<Handler>)
			var called string
			if len(fn.Body.List) == 1 {
				if es, ok := fn.Body.List[0].(*ast.ExprStmt); ok {
					if call, ok := es.X.(*ast.CallExpr); ok {
						if id, ok := call.Fun.(*ast.Ident); ok {
							called = id.Name
						}
					}
				}
			}
			got[fn.Name.Name+" "+url+" "+vars[called]] = true
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}

	s := &Server{}
	var want []string
	for _, rt := range s.Routes() {
		// Routes() のハンドラ名は関数値からは引けないので、メソッド名の表と突き合わせる
		want = append(want, rt.Method+" "+rt.Path+" "+handlerNames[rt.Method+" "+rt.Path]+"("+strings.Join(rt.Params, ",")+")")
	}
	var have []string
	for k := range got {
		have = append(have, k)
	}
	sort.Strings(want)
	sort.Strings(have)
	if strings.Join(want, "\n") != strings.Join(have, "\n") {
		t.Fatalf("route.go files do not match Routes().\nwant:\n%s\nhave:\n%s", strings.Join(want, "\n"), strings.Join(have, "\n"))
	}
}

// handlerNames は Routes() の各エンドポイントを担う Server のメソッド名。
var handlerNames = map[string]string{
	"GET /health":                "Health",
	"GET /resources":             "Resources",
	"GET /data/{type}":           "ListData",
	"POST /data/{type}":          "CreateData",
	"GET /data/{type}/{id}":      "GetData",
	"PUT /data/{type}/{id}":      "UpdateData",
	"DELETE /data/{type}/{id}":   "DeleteData",
	"GET /staging":               "ListStaging",
	"POST /staging":              "CreateStaging",
	"POST /media/upload-url":     "IssueUploadURL",
	"GET /media/{id}/url":        "IssueViewURL",
	"GET /staging/{id}":          "GetStaging",
	"POST /staging/{id}/approve": "ApproveStaging",
	"POST /staging/{id}/reject":  "RejectStaging",
	"GET /audit":                 "ListAudit",
}

func TestUnavailableReturns500WithoutDetails(t *testing.T) {
	s := Unavailable(errors.New("DB_HOST is required"), slog.New(slog.NewTextHandler(io.Discard, nil)))
	rec := httptest.NewRecorder()
	s.Handle(s.Health)(rec, httptest.NewRequest("GET", "/api/admin/health", nil))
	if rec.Code != 500 || strings.Contains(rec.Body.String(), "DB_HOST") {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body)
	}
}
