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
		{"取り込みには job-id が要る", []string{"-dir", "x"}, "-job-id is required"},
		{"ディレクトリが読めない", []string{"-dir", "/nonexistent-mhdb", "-dry-run"}, "Skill.json"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := run(t.Context(), tt.args, &bytes.Buffer{})
			if err == nil || !strings.Contains(err.Error(), tt.want) {
				t.Fatalf("err = %v, want contains %q", err, tt.want)
			}
		})
	}
}

func TestRun_DryRun(t *testing.T) {
	dir := t.TempDir()
	write := func(name, body string) {
		t.Helper()
		p := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("Skill.json", `[{"game_id":1,"names":{"ja":"攻撃"},"descriptions":{"ja":"説明"},"ranks":[{"level":1,"descriptions":{"ja":"攻撃+3"}}]}]`)
	write("Item.json", `[{"game_id":2,"names":{"ja":"回復薬"}}]`)
	write("Armor.json", `[]`)
	write("weapons/Bow.json", `[]`)

	var out bytes.Buffer
	if err := run(t.Context(), []string{"-dir", dir, "-dry-run"}, &out); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"skill ", "skill_level", "item "} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("output lacks %q:\n%s", want, out.String())
		}
	}
}
