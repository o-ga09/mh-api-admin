// Package csvimport は、管理画面の CSV 取り込みで受け取る CSV を、データ種別の項目定義に沿った行へ変換する。
//
// CSV の形式（docs/06-mhdb-import.md）: UTF-8（BOM は読み飛ばす）、1 行目は API 名のヘッダ（順は問わない）、
// 空のセルは「値なし」。形式（列・整数・列数）の誤りは行番号つきで拒否する。
// 必須・長さ・参照などの項目の検証はここでは行わず、ステージングが保存して承認時に再検証する。
package csvimport

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"

	"github.com/o-ga09/mh-api-admin/internal/model"
	"github.com/o-ga09/mh-api-admin/internal/service"
)

const (
	// MaxRows は 1 回で取り込める最大の行数。
	MaxRows = 5000
	// maxErrors は、返す行ごとのエラーの最大数（全件を返すと応答が大きくなるため打ち切る）。
	maxErrors = 20
	// maxBytes は CSV の最大サイズ（API の本文の上限 1 MiB に合わせる）。
	maxBytes = 1 << 20
)

// Parse は CSV を読み、データ種別 res の項目定義に沿った行（API 名 → 値）にする。値は文字列か整数。空セルの項目は含めない。
// 形式の誤りは *service.ValidationError で返す（項目名は「行 N: 列名」）。
func Parse(res *model.Resource, r io.Reader) ([]map[string]any, error) {
	body, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, invalid("csv", "読み込めません: "+err.Error())
	}
	if len(body) > maxBytes {
		return nil, invalid("csv", "ファイルが大きすぎます（1 MiB まで）")
	}
	// Excel が付ける UTF-8 の BOM は読み飛ばす
	cr := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(body, []byte("\xEF\xBB\xBF"))))
	header, err := cr.Read()
	if errors.Is(err, io.EOF) {
		return nil, invalid("csv", "ヘッダ行がありません")
	}
	if err != nil {
		return nil, invalid("csv", "ヘッダ行を読めません: "+err.Error())
	}
	cols, err := checkHeader(res, header)
	if err != nil {
		return nil, err
	}

	var (
		rows []map[string]any
		errs errList
	)
	for {
		rec, err := cr.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			errs.add(rowOf(err), "csv", readMessage(err))
			if !isRecoverable(err) {
				break
			}
			continue
		}
		line, _ := cr.FieldPos(0)
		row := map[string]any{}
		for i, cell := range rec {
			if cell == "" {
				continue
			}
			f := cols[i]
			if f.Kind != model.KindInt {
				row[f.Name] = cell
				continue
			}
			n, perr := strconv.Atoi(strings.TrimSpace(cell))
			if perr != nil {
				errs.add(line, f.Name, "整数で入力してください")
				continue
			}
			row[f.Name] = n
		}
		rows = append(rows, row)
		if len(rows) > MaxRows {
			return nil, invalid("csv", fmt.Sprintf("行数が多すぎます（1 回で %d 行まで）", MaxRows))
		}
	}
	if len(errs.fields) > 0 {
		return nil, errs.err()
	}
	if len(rows) == 0 {
		return nil, invalid("csv", "データ行がありません")
	}
	return rows, nil
}

// checkHeader はヘッダを項目定義と突き合わせ、列ごとの Field を返す。
func checkHeader(res *model.Resource, header []string) ([]*model.Field, error) {
	cols := make([]*model.Field, len(header))
	seen := map[string]bool{}
	var errs []model.FieldError
	for i, h := range header {
		name := strings.TrimSpace(h)
		f, ok := res.Field(name)
		switch {
		case !ok:
			errs = append(errs, model.FieldError{Field: name, Message: "「" + res.Label + "」にない列です"})
		case seen[name]:
			errs = append(errs, model.FieldError{Field: name, Message: "列が重複しています"})
		default:
			cols[i] = f
			seen[name] = true
		}
	}
	for _, f := range res.Fields {
		if f.Required && !seen[f.Name] {
			errs = append(errs, model.FieldError{Field: f.Name, Message: "必須の列がありません"})
		}
	}
	if len(errs) > 0 {
		return nil, &service.ValidationError{Fields: errs}
	}
	return cols, nil
}

func invalid(field, msg string) *service.ValidationError {
	return &service.ValidationError{Fields: []model.FieldError{{Field: field, Message: msg}}}
}

// errList は行ごとのエラーを maxErrors 件まで集める。
type errList struct {
	fields []model.FieldError
	more   bool
}

func (e *errList) add(line int, name, msg string) {
	if len(e.fields) >= maxErrors {
		e.more = true
		return
	}
	e.fields = append(e.fields, model.FieldError{Field: fmt.Sprintf("行 %d: %s", line, name), Message: msg})
}

func (e *errList) err() error {
	out := e.fields
	if e.more {
		out = append(out, model.FieldError{Field: "csv", Message: fmt.Sprintf("ほかにもエラーがあります（%d 件まで表示）", maxErrors)})
	}
	return &service.ValidationError{Fields: out}
}

func rowOf(err error) int {
	var pe *csv.ParseError
	if errors.As(err, &pe) {
		return pe.Line
	}
	return 0
}

func readMessage(err error) string {
	var pe *csv.ParseError
	switch {
	case errors.As(err, &pe) && errors.Is(pe.Err, csv.ErrFieldCount):
		return "列数がヘッダと違います"
	case errors.As(err, &pe):
		return "CSV の形式が正しくありません: " + pe.Err.Error()
	}
	return "読み込めません: " + err.Error()
}

// isRecoverable は、次の行から読み続けられるエラーか（列数の違いだけ）。引用符の誤りなどは以降が壊れるので打ち切る。
func isRecoverable(err error) bool {
	var pe *csv.ParseError
	return errors.As(err, &pe) && errors.Is(pe.Err, csv.ErrFieldCount)
}
