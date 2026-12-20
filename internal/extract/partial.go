package extract

import (
	"bytes"
	"encoding/json"
	"strings"
)

// TimestampField は動画の抽出で、各候補にモデルが出力させる動画内の位置（秒）のキー。
// 候補の項目ではないので、登録する候補からは取り除く（marshalCandidate）。
const TimestampField = "timestampSec"

// BBoxField は各候補の対象パネル領域（[ymin, xmin, ymax, xmax]、0〜1000 の正規化座標）のキー。
// 候補の項目ではないので、登録する候補からは取り除く。
const BBoxField = "bbox"

// PartialCandidate はストリーミング中の出力から読み取れた候補。Fields は値が閉じた（確定した）項目だけ。
// Closed は候補のオブジェクト自体が閉じたこと。Sec は動画内の位置（秒）で、まだ出ていなければ nil。
// BBox は対象領域の正規化座標 [ymin, xmin, ymax, xmax]（0〜1000）。未出力・不正値は nil。
type PartialCandidate struct {
	Fields map[string]any `json:"fields"`
	Closed bool           `json:"closed"`
	Sec    *float64       `json:"sec"`
	BBox   *[4]int        `json:"bbox,omitempty"`
}

// ParsePartial は途中までの出力（{"candidates":[{...},{...）から、確定した項目を読む。
// 閉じていない文字列・終わりが見えない数値は、まだ確定していないので含めない。壊れた入力でも panic せず、読めたところまでを返す。
func ParsePartial(text string) []PartialCandidate {
	i := strings.Index(text, `"candidates"`)
	if i < 0 {
		return nil
	}
	i += len(`"candidates"`)
	rest := text[i:]
	j := strings.IndexByte(rest, '[')
	if j < 0 {
		return nil
	}
	s := scanner{src: rest, pos: j + 1}
	var out []PartialCandidate
	for {
		s.skip(", \t\r\n")
		if s.eof() || s.peek() != '{' {
			return out
		}
		s.pos++
		c := PartialCandidate{Fields: map[string]any{}}
		for {
			s.skip(", \t\r\n")
			if s.eof() {
				out = append(out, finishPartial(c))
				return out
			}
			if s.peek() == '}' {
				s.pos++
				c.Closed = true
				out = append(out, finishPartial(c))
				break
			}
			key, ok := s.readString()
			if !ok {
				out = append(out, finishPartial(c))
				return out
			}
			s.skip(" \t\r\n")
			if s.eof() || s.peek() != ':' {
				out = append(out, finishPartial(c))
				return out
			}
			s.pos++
			s.skip(" \t\r\n")
			v, ok := s.readValue()
			if !ok {
				out = append(out, finishPartial(c))
				return out
			}
			c.Fields[key] = v
		}
	}
}

// finishPartial は動画内の位置と bbox のキーを候補の項目から外して専用フィールドへ移す。
func finishPartial(c PartialCandidate) PartialCandidate {
	if v, ok := c.Fields[TimestampField]; ok {
		delete(c.Fields, TimestampField)
		if n, ok := v.(json.Number); ok {
			if f, err := n.Float64(); err == nil {
				c.Sec = &f
			}
		}
	}
	if v, ok := c.Fields[BBoxField]; ok {
		delete(c.Fields, BBoxField)
		if b, ok := v.([4]int); ok {
			c.BBox = &b
		}
	}
	return c
}

// LastSec は候補のうち最後に出た動画内の位置（秒）。1 つも無ければ nil。
func LastSec(cands []PartialCandidate) *float64 {
	for i := len(cands) - 1; i >= 0; i-- {
		if cands[i].Sec != nil {
			return cands[i].Sec
		}
	}
	return nil
}

type scanner struct {
	src string
	pos int
}

func (s *scanner) eof() bool  { return s.pos >= len(s.src) }
func (s *scanner) peek() byte { return s.src[s.pos] }

func (s *scanner) skip(set string) {
	for !s.eof() && strings.IndexByte(set, s.peek()) >= 0 {
		s.pos++
	}
}

// readString は閉じた JSON 文字列を読む。閉じていなければ pos を動かさず false。
func (s *scanner) readString() (string, bool) {
	if s.eof() || s.peek() != '"' {
		return "", false
	}
	for k := s.pos + 1; k < len(s.src); k++ {
		switch s.src[k] {
		case '\\':
			k++
		case '"':
			var str string
			if err := json.Unmarshal([]byte(s.src[s.pos:k+1]), &str); err != nil {
				return "", false
			}
			s.pos = k + 1
			return str, true
		}
	}
	return "", false
}

// readValue は閉じた値（文字列・数値・真偽値・null・bbox 用の 4 要素整数配列）を読む。
// 数値は、後ろに区切り（, } 空白）が見えてから確定する（123 まで見えても 1234 かもしれない）。
func (s *scanner) readValue() (any, bool) {
	if s.eof() {
		return nil, false
	}
	if s.peek() == '"' {
		v, ok := s.readString()
		return v, ok
	}
	if s.peek() == '[' {
		return s.readArray()
	}
	end := s.pos
	for end < len(s.src) && strings.IndexByte(",} \t\r\n]", s.src[end]) < 0 {
		end++
	}
	if end >= len(s.src) {
		return nil, false
	}
	tok := s.src[s.pos:end]
	d := json.NewDecoder(bytes.NewReader([]byte(tok)))
	d.UseNumber()
	var v any
	if err := d.Decode(&v); err != nil {
		return nil, false
	}
	switch v.(type) {
	case json.Number, bool, nil:
		s.pos = end
		return v, true
	}
	return nil, false
}

// readArray は閉じた 1 次元配列を読む（bbox などの用途）。閉じていなければ pos を動かさず false。
// 4 要素の有効な正規化座標 [ymin, xmin, ymax, xmax]（0〜1000）なら [4]int を返し、それ以外の閉じた配列は nil として読み飛ばす。
func (s *scanner) readArray() (any, bool) {
	if s.eof() || s.peek() != '[' {
		return nil, false
	}
	end := strings.IndexByte(s.src[s.pos:], ']')
	if end < 0 {
		return nil, false
	}
	raw := s.src[s.pos : s.pos+end+1]
	var nums []int
	if err := json.Unmarshal([]byte(raw), &nums); err == nil {
		s.pos += end + 1
		if box, ok := normalizeBBox(nums); ok {
			return box, true
		}
		return nil, true
	}
	// 整数配列以外の閉じた配列でも後続フィールドを読めるよう、JSON として妥当なら読み飛ばす
	var anyArr []any
	if err := json.Unmarshal([]byte(raw), &anyArr); err != nil {
		return nil, false
	}
	s.pos += end + 1
	return nil, true
}

func normalizeBBox(nums []int) ([4]int, bool) {
	if len(nums) != 4 {
		return [4]int{}, false
	}
	ymin, xmin, ymax, xmax := nums[0], nums[1], nums[2], nums[3]
	if ymin < 0 || xmin < 0 || ymax > 1000 || xmax > 1000 || ymin >= ymax || xmin >= xmax {
		return [4]int{}, false
	}
	return [4]int{ymin, xmin, ymax, xmax}, true
}
