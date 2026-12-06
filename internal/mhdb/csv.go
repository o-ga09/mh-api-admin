package mhdb

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

// csvOrder は CSV を書く順（取り込み・承認の依存順。参照先が先）。
var csvOrder = []string{"skill", "skill_level", "item", "armor", "armor_skill", "armor_required_item", "weapon"}

// WriteCSV は 1 つのデータ種別の行を CSV にする。UTF-8、1 行目は項目定義の順の API 名（ヘッダ）、
// 値がない項目は空セル。ヘッダだけでも書く。定義にない項目があれば失敗する。
func WriteCSV(w io.Writer, res *model.Resource, rows []map[string]any) error {
	header := make([]string, len(res.Fields))
	for i, f := range res.Fields {
		header[i] = f.Name
	}
	cw := csv.NewWriter(w)
	if err := cw.Write(header); err != nil {
		return fmt.Errorf("write header: %w", err)
	}
	for n, row := range rows {
		for k := range row {
			if _, ok := res.Field(k); !ok {
				return fmt.Errorf("%s row %d: unknown field %q", res.Name, n+1, k)
			}
		}
		cells := make([]string, len(header))
		for i, name := range header {
			v, err := cell(row[name])
			if err != nil {
				return fmt.Errorf("%s row %d: %s: %w", res.Name, n+1, name, err)
			}
			cells[i] = v
		}
		if err := cw.Write(cells); err != nil {
			return fmt.Errorf("write row: %w", err)
		}
	}
	cw.Flush()
	return cw.Error()
}

func cell(v any) (string, error) {
	switch x := v.(type) {
	case nil:
		return "", nil
	case string:
		return x, nil
	case int:
		return strconv.Itoa(x), nil
	default:
		return "", fmt.Errorf("unsupported value type %T", v)
	}
}

// WriteDir は変換結果をデータ種別ごとに <dir>/<種別>.csv へ書き、種別ごとの行数を返す。
// 変換結果にない種別のファイルは作らない。既存のファイルは上書きしない。
func WriteDir(dir string, records []Record) (map[string]int, error) {
	byRes := map[string][]map[string]any{}
	for _, r := range records {
		byRes[r.Resource] = append(byRes[r.Resource], r.Values)
	}
	counts := map[string]int{}
	for _, name := range csvOrder {
		rows, ok := byRes[name]
		if !ok {
			continue
		}
		res, ok := model.Lookup(name)
		if !ok {
			return nil, fmt.Errorf("unknown resource %q", name)
		}
		if err := writeFile(filepath.Join(dir, name+".csv"), res, rows); err != nil {
			return nil, err
		}
		counts[name] = len(rows)
	}
	return counts, nil
}

func writeFile(path string, res *model.Resource, rows []map[string]any) (err error) {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		if errors.Is(err, os.ErrExist) {
			return fmt.Errorf("%s already exists (上書きしない)", path)
		}
		return fmt.Errorf("create %s: %w", path, err)
	}
	defer func() {
		if cerr := f.Close(); err == nil && cerr != nil {
			err = fmt.Errorf("close %s: %w", path, cerr)
		}
	}()
	return WriteCSV(f, res, rows)
}
