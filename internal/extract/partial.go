package extract

import (
	"bytes"
	"encoding/json"
	"strings"
)

// TimestampField は動画の抽出で、各候補にモデルが出力させる動画内の位置（秒）のキー。
// 候補の項目ではないので、登録する候補からは取り除く（marshalCandidate）。
const TimestampField = "timestampSec"

// PartialCandidate はストリーミング中の出力から読み取れた候補。Fields は値が閉じた（確定した）項目だけ。
// Closed は候補のオブジェクト自体が閉じたこと。Sec は動画内の位置（秒）で、まだ出ていなければ nil。
type PartialCandidate struct {
	Fields map[string]any `json:"fields"`
	Closed bool           `json:"closed"`
	Sec    *float64       `json:"sec"`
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

// finishPartial は動画内の位置のキーを候補の項目から外して Sec にする。
func finishPartial(c PartialCandidate) PartialCandidate {
	if v, ok := c.Fields[TimestampField]; ok {
		delete(c.Fields, TimestampField)
		if n, ok := v.(json.Number); ok {
			if f, err := n.Float64(); err == nil {
				c.Sec = &f
			}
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

// readValue は閉じた値（文字列・数値・真偽値・null）を読む。入れ子の値は、このスキーマには無いので読まない。
// 数値は、後ろに区切り（, } 空白）が見えてから確定する（123 まで見えても 1234 かもしれない）。
func (s *scanner) readValue() (any, bool) {
	if s.eof() {
		return nil, false
	}
	if s.peek() == '"' {
		v, ok := s.readString()
		return v, ok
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
