// Command mhdb-import は、MHDB Wilds の抽出データ（LartTyler/mhdb-wilds-data の output/merged）を読み、
// 管理画面の CSV 取り込み用に、データ種別ごとの CSV（skill.csv など）を書き出す。DB には接続しない。
//
// 出典データと、そこから作った CSV はカプコンの著作物なので、このリポジトリにはコミットしない。
// 手元に取得したディレクトリを指定し、CSV はリポジトリの外へ出力する。
// 作った CSV は、管理画面の「CSV 取り込み」から登録する（docs/06-mhdb-import.md）。
//
//	go run ./cmd/mhdb-import -dir /path/to/mhdb-wilds-data/output/merged -dry-run
//	go run ./cmd/mhdb-import -dir /path/to/mhdb-wilds-data/output/merged -out /path/to/csv
package main

import (
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"sort"

	"github.com/o-ga09/mh-api-admin/internal/mhdb"
)

func main() {
	if err := run(os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "mhdb-import:", err)
		os.Exit(1)
	}
}

func run(args []string, out io.Writer) error {
	fs := flag.NewFlagSet("mhdb-import", flag.ContinueOnError)
	dir := fs.String("dir", "", "output/merged に相当するディレクトリ（必須）")
	outDir := fs.String("out", "", "CSV の出力先ディレクトリ（既存のファイルは上書きしない。-dry-run でなければ必須）")
	dryRun := fs.Bool("dry-run", false, "変換だけ行い、件数と警告を表示する（ファイルは書かない）")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *dir == "" {
		return errors.New("-dir is required")
	}
	if !*dryRun && *outDir == "" {
		return errors.New("-out is required (or use -dry-run)")
	}

	src, err := mhdb.Load(os.DirFS(*dir))
	if err != nil {
		return err
	}
	res := mhdb.Convert(src)
	for _, w := range res.Warnings {
		fmt.Fprintln(out, "warning:", w)
	}
	if *dryRun {
		printCounts(out, "変換した件数", countByResource(res.Records))
		return nil
	}
	if err := os.MkdirAll(*outDir, 0o750); err != nil {
		return fmt.Errorf("create output dir: %w", err)
	}
	counts, err := mhdb.WriteDir(*outDir, res.Records)
	if err != nil {
		return err
	}
	printCounts(out, "CSV に書いた件数（"+*outDir+"）", counts)
	return nil
}

func countByResource(records []mhdb.Record) map[string]int {
	m := map[string]int{}
	for _, r := range records {
		m[r.Resource]++
	}
	return m
}

func printCounts(out io.Writer, title string, counts map[string]int) {
	fmt.Fprintln(out, title+":")
	keys := make([]string, 0, len(counts))
	for k := range counts {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		fmt.Fprintf(out, "  %-20s %d\n", k, counts[k])
	}
}
