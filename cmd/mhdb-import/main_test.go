package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestRun_Errors(t *testing.T) {
	tests := []struct {
		name string
		args []string
		want string
	}{
		{"dir がない", []string{"-dry-run"}, "-dir is required"},
		{"出力には out が要る", []string{"-dir", "x"}, "-out is required"},
		{"ディレクトリが読めない", []string{"-dir", "/nonexistent-mhdb", "-dry-run"}, "Skill.json"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := run(tt.args, &bytes.Buffer{})
			if err == nil || !strings.Contains(err.Error(), tt.want) {
				t.Fatalf("err = %v, want contains %q", err, tt.want)
			}
		})
	}
}

func writeSource(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	for name, body := range map[string]string{
		"Skill.json":       `[{"game_id":1,"names":{"ja":"攻撃"},"descriptions":{"ja":"説明"},"ranks":[{"level":1,"descriptions":{"ja":"攻撃+3"}}]}]`,
		"Item.json":        `[{"game_id":2,"names":{"ja":"回復薬"}}]`,
		"Armor.json":       `[]`,
		"weapons/Bow.json": `[]`,
	} {
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

func TestRun_DryRunWritesNothing(t *testing.T) {
	src, out := writeSource(t), filepath.Join(t.TempDir(), "csv")
	var buf bytes.Buffer
	if err := run([]string{"-dir", src, "-out", out, "-dry-run"}, &buf); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"skill ", "skill_level", "item "} {
		if !strings.Contains(buf.String(), want) {
			t.Errorf("output lacks %q:\n%s", want, buf.String())
		}
	}
	if _, err := os.Stat(out); !os.IsNotExist(err) {
		t.Errorf("dry-run must not create the output dir: %v", err)
	}
}

func TestRun_WritesCSV(t *testing.T) {
	src, out := writeSource(t), filepath.Join(t.TempDir(), "csv")
	if err := run([]string{"-dir", src, "-out", out}, &bytes.Buffer{}); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(filepath.Join(out, "skill.csv"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(string(b), "skill_id,name,description\n") || !strings.Contains(string(b), "攻撃") {
		t.Errorf("skill.csv = %q", b)
	}
	if err := run([]string{"-dir", src, "-out", out}, &bytes.Buffer{}); err == nil {
		t.Error("2 回目は既存ファイルを上書きしないので失敗する")
	}
}
