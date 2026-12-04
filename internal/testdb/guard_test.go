package testdb

import (
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// AutoMigrate は本番の MH-API の DB には実行しない。そのため AutoMigrate を呼ぶコードは testdb に閉じ、
// 本番用の起動経路（route.go / internal/app など）から testdb を import できないようにする。
// このテストは MySQL なしで走る。
func TestProductionCodeNeverUsesAutoMigrate(t *testing.T) {
	root := filepath.Join("..", "..")
	const testdbImport = "github.com/o-ga09/mh-api-admin/internal/testdb"
	fset := token.NewFileSet()
	err := filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			switch d.Name() {
			case "node_modules", ".git", ".next":
				return filepath.SkipDir
			}
			// testdb 自身（cmd/devdb を含む）は対象外。
			if abs, _ := filepath.Abs(path); strings.HasSuffix(filepath.ToSlash(abs), "/internal/testdb") {
				return filepath.SkipDir
			}
			return nil
		}
		// _test.go は testdb を使ってよい（テスト用のパッケージ）。
		if !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return nil
		}
		f, err := parser.ParseFile(fset, path, nil, parser.ImportsOnly|parser.SkipObjectResolution)
		if err != nil {
			return err
		}
		for _, imp := range f.Imports {
			if strings.Trim(imp.Path.Value, `"`) == testdbImport {
				t.Errorf("%s imports internal/testdb (本番用のコードから testdb を使わない)", path)
			}
		}
		// testdb を経由せずに AutoMigrate / Migrator を呼ぶ場合も拒否する。
		full, err := parser.ParseFile(fset, path, nil, parser.SkipObjectResolution)
		if err != nil {
			return err
		}
		ast.Inspect(full, func(n ast.Node) bool {
			if sel, ok := n.(*ast.SelectorExpr); ok && (sel.Sel.Name == "AutoMigrate" || sel.Sel.Name == "Migrator") {
				t.Errorf("%s: %s の呼び出し（AutoMigrate は testdb の中だけ）", fset.Position(sel.Pos()), sel.Sel.Name)
			}
			return true
		})
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// 走査が空振りしていないこと（リポジトリのルートを見ている）。
func TestGuardSeesRepositoryRoot(t *testing.T) {
	if _, err := os.Stat(filepath.Join("..", "..", "go.mod")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join("..", "..", "internal", "app", "app.go")); err != nil {
		t.Fatal(err)
	}
}
