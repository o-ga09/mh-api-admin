package extract

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/o-ga09/mh-api-admin/internal/model"
)

// maxCandidates は 1 回の抽出で受け取る候補の最大数。これを超える出力は暴走とみなして失敗にする。
const maxCandidates = 100

// SchemaFor はデータ種別（本番テーブル）の定義から、モデルの出力の JSON スキーマを導く（ADR-0004）。
// 出力は {"candidates": [<項目のオブジェクト>, ...]}。1 つの素材に複数件（一覧画面など）が写っていてもよいので配列にする。
//
// 項目の名前・型・必須・下限は model.Field と同じ。長さ（maxLength）は Vertex AI の response schema が
// 対応していないので説明に書き、受け取った後の検証（model.Resource.Validate）で守らせる。
// 件数の上限（maxCandidates）も同じ理由でスキーマには書かず、Parse で守らせる。gemini-4-hydrogen は、
// 配列の maxItems を項目が 3 つ以上のオブジェクトと組み合わせると 400（Request contains an invalid argument.）にする（実機で確認）。
// 素材から分かるはずのない項目（業務 ID と他テーブルへの参照）は、必須でも出力の必須にしない
// （モデルに作らせると誤りが本番へ入りうるため。空なら検証エラーとして候補に残り、レビューで入力する）。
func SchemaFor(res *model.Resource) map[string]any {
	props := make(map[string]any, len(res.Fields))
	var required []string
	for _, f := range res.Fields {
		p := map[string]any{}
		desc := f.Label
		switch f.Kind {
		case model.KindInt:
			p["type"] = "integer"
			if f.Min != nil {
				p["minimum"] = *f.Min
			}
		default:
			p["type"] = "string"
			if f.MaxLen > 0 {
				desc += fmt.Sprintf("（%d 文字以内）", f.MaxLen)
			}
			if f.Digits {
				desc += "（数字のみ）"
			}
		}
		unknowable := f.Ref != nil || f.Name == res.BusinessID
		if unknowable {
			desc += "。素材から分からなければ出力しない"
			if f.Ref != nil {
				desc += "（参照先: " + f.Ref.Resource + "." + f.Ref.Field + "）"
			}
		} else if f.Required {
			required = append(required, f.Name)
		}
		p["description"] = desc
		props[f.Name] = p
	}
	item := map[string]any{"type": "object", "properties": props, "additionalProperties": false}
	if len(required) > 0 {
		item["required"] = required
	}
	return map[string]any{
		"type": "object",
		"properties": map[string]any{
			"candidates": map[string]any{
				"type":        "array",
				"description": res.Label + "の候補。素材に写っているものを 1 件ずつ入れる",
				"items":       item,
			},
		},
		"required":             []string{"candidates"},
		"additionalProperties": false,
	}
}

// WithTimestamp は動画の抽出用に、各候補へ動画内の位置（秒。TimestampField）を出力させるスキーマにして返す。
// 登録フォームに「今どこを読んでいるか」を出すための値で、候補の項目ではない（Parse が取り除く）。
func WithTimestamp(schema map[string]any) map[string]any {
	cands := schema["properties"].(map[string]any)["candidates"].(map[string]any)
	item := cands["items"].(map[string]any)
	props := item["properties"].(map[string]any)
	props[TimestampField] = map[string]any{"type": "number", "description": "この候補が映っている動画内の位置（秒）。小数可"}
	return schema
}

// TimestampInstruction は WithTimestamp とセットで Instruction に足す指示。
const TimestampInstruction = "\n- 候補ごとに、その情報が映っている動画内の位置（秒）を " + TimestampField + " に入れる。動画の先頭から順に、見つけた順に出力する"

// WithBBox は各候補へ対象パネルの正規化バウンディングボックス（BBoxField）を任意出力させるスキーマにして返す。
// 画面の ROI ハイライト・サムネイル自動クロップに使い、候補の項目ではない（Parse が取り除く）。
// gemini-4-hydrogen の配列制約 400 を避けるため minItems/maxItems は付けない。
func WithBBox(schema map[string]any) map[string]any {
	cands := schema["properties"].(map[string]any)["candidates"].(map[string]any)
	item := cands["items"].(map[string]any)
	props := item["properties"].(map[string]any)
	props[BBoxField] = map[string]any{
		"type":        "array",
		"items":       map[string]any{"type": "integer"},
		"description": "この候補の詳細パネルが映っている領域の正規化座標 [ymin, xmin, ymax, xmax]（各 0〜1000 の整数）。特定できなければ出力しない",
	}
	return schema
}

// BBoxInstruction は WithBBox とセットで Instruction に足す指示。
const BBoxInstruction = "\n- 候補ごとに、その詳細パネル・カードが画面上で占める領域を [ymin, xmin, ymax, xmax]（0〜1000 の整数 4 つ）で " + BBoxField + " に入れる（分からなければ省略可）"

// Instruction はモデルへのシステム指示。
func Instruction(res *model.Resource) string {
	return "あなたはゲーム「モンスターハンター」のデータベースを整備する担当です。" +
		"渡された画像または動画に写っている情報から、" + res.Label + "（" + res.Name + "）のデータを抽出します。" +
		"次の規則を守ってください。\n" +
		"- 素材に書かれている・映っている内容だけを使う。推測や一般知識で補わない\n" +
		"- 読み取れない項目は出力しない（空文字や仮の値を入れない）\n" +
		"- 文字は素材の表記のまま（全角・半角、表記ゆれを直さない）\n" +
		"- 素材に該当するデータが無ければ candidates を空の配列にする\n" +
		"- 出力は指定の JSON スキーマに従う"
}

// Prompt は素材に添えるプロンプト。note は操作者が添えたヒント（任意）。
func Prompt(res *model.Resource, note string) string {
	var b strings.Builder
	b.WriteString("この素材から " + res.Label + " のデータを抽出してください。項目:\n")
	for _, f := range res.Fields {
		b.WriteString("- " + f.Name + ": " + f.Label + "\n")
	}
	if n := strings.TrimSpace(note); n != "" {
		b.WriteString("\n補足（操作者より）: " + n + "\n")
	}
	return b.String()
}

// Parse はモデルの出力（テキスト）を候補の配列に読む。
// 構造（JSON であること、candidates が配列で各要素がオブジェクトであること、件数）だけを確かめる。
// 項目ごとの型・必須・長さの検証は、ステージングへ登録するときに model.Resource.Validate で行い、
// エラーは候補ごとの validation_errors に残す（レビューで直せるように、候補は捨てない）。
func Parse(text string) ([]map[string]any, error) {
	dec := json.NewDecoder(bytes.NewReader([]byte(text)))
	dec.UseNumber() // 大きな整数の精度を保つ
	var out struct {
		Candidates *[]json.RawMessage `json:"candidates"`
	}
	if err := dec.Decode(&out); err != nil {
		return nil, fmt.Errorf("output is not valid JSON: %w", err)
	}
	if dec.More() {
		return nil, fmt.Errorf("output has trailing data")
	}
	if out.Candidates == nil {
		return nil, fmt.Errorf("output has no candidates array")
	}
	if len(*out.Candidates) > maxCandidates {
		return nil, fmt.Errorf("output has too many candidates (%d)", len(*out.Candidates))
	}
	cands := make([]map[string]any, 0, len(*out.Candidates))
	for i, raw := range *out.Candidates {
		d := json.NewDecoder(bytes.NewReader(raw))
		d.UseNumber()
		var m map[string]any
		if err := d.Decode(&m); err != nil || m == nil {
			return nil, fmt.Errorf("candidate %d is not an object", i)
		}
		delete(m, TimestampField)
		delete(m, BBoxField)
		cands = append(cands, m)
	}
	return cands, nil
}

// marshalCandidate は候補（UseNumber で読んだ値）を JSON にする。
func marshalCandidate(c map[string]any) (string, error) {
	b, err := json.Marshal(c)
	return string(b), err
}
