// Command mhdb-import は、MHDB Wilds の抽出データ（LartTyler/mhdb-wilds-data の output/merged）を、
// 管理画面のステージングへ pending で登録する。本番テーブルには書かない（承認は管理画面で行う）。
//
// 出典データはカプコンの著作物なので、このリポジトリにはコミットしない。手元に取得したディレクトリを指定する。
//
//	go run ./cmd/mhdb-import -dir /path/to/mhdb-wilds-data/output/merged -dry-run
//	go run ./cmd/mhdb-import -dir /path/to/mhdb-wilds-data/output/merged -job-id mhdb-<取得したコミット SHA>
//
// 登録には DB の環境変数（internal/config）が要る。-dry-run は DB に接続しない。
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"sort"
	"syscall"

	"github.com/o-ga09/mh-api-admin/internal/app"
	"github.com/o-ga09/mh-api-admin/internal/config"
	"github.com/o-ga09/mh-api-admin/internal/mhdb"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "mhdb-import:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, out io.Writer) error {
	fs := flag.NewFlagSet("mhdb-import", flag.ContinueOnError)
	dir := fs.String("dir", "", "output/merged に相当するディレクトリ（必須）")
	jobID := fs.String("job-id", "", "ステージングのジョブ ID（取り込みで必須。取得元のコミット SHA を含めると追跡しやすい）")
	dryRun := fs.Bool("dry-run", false, "変換だけ行い、件数と警告を表示する（DB に接続しない）")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if *dir == "" {
		return errors.New("-dir is required")
	}
	if !*dryRun && *jobID == "" {
		return errors.New("-job-id is required (or use -dry-run)")
	}

	src, err := mhdb.Load(os.DirFS(*dir))
	if err != nil {
		return err
	}
	res := mhdb.Convert(src)
	printCounts(out, "変換した件数", countByResource(res.Records))
	for _, w := range res.Warnings {
		fmt.Fprintln(out, "warning:", w)
	}
	if *dryRun {
		return nil
	}

	cfg, err := config.LoadEnv()
	if err != nil {
		return fmt.Errorf("load config: %w", err)
	}
	a, err := app.New(cfg, slog.New(slog.NewTextHandler(os.Stderr, nil)))
	if err != nil {
		return err
	}
	defer func() { _ = a.Close() }()

	rep, err := (&mhdb.Importer{Staging: a.Staging, Conns: a.Conns}).Run(ctx, res.Records, *jobID)
	if err != nil {
		return err
	}
	printCounts(out, "ステージングに登録した件数（pending）", rep.Submitted)
	printCounts(out, "本番に既にあるため取り込まなかった件数", rep.Existing)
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
