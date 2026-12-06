// Package mhdb は MHDB Wilds の抽出データ（LartTyler/mhdb-wilds-data の output/merged）を読み、
// 管理画面のデータ種別（skill / item / armor / weapon など）の候補に変換する。
//
// 出典データはカプコンの著作物なので、このリポジトリには置かない。利用者が手元に取得したディレクトリを読む。
// モンスターは対象外（このリポジトリの管理対象と、データ元の対応を取っていない）。
package mhdb

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"strings"
)

// Names は言語コード（"ja" など）ごとの文字列。
type Names map[string]string

// JA は日本語の値。無ければ空文字。
func (n Names) JA() string { return n["ja"] }

// SkillRank はスキルの 1 レベル分。
type SkillRank struct {
	Level        int   `json:"level"`
	Descriptions Names `json:"descriptions"`
}

type Skill struct {
	GameID       int64       `json:"game_id"`
	Names        Names       `json:"names"`
	Descriptions Names       `json:"descriptions"`
	Ranks        []SkillRank `json:"ranks"`
}

type Item struct {
	GameID int64 `json:"game_id"`
	Names  Names `json:"names"`
}

type ArmorPiece struct {
	Kind    string `json:"kind"` // head / chest / arms / waist / legs
	Names   Names  `json:"names"`
	Defense struct {
		Base int `json:"base"`
	} `json:"defense"`
	Resistances struct {
		Fire    int `json:"fire"`
		Water   int `json:"water"`
		Thunder int `json:"thunder"`
		Ice     int `json:"ice"`
		Dragon  int `json:"dragon"`
	} `json:"resistances"`
	Slots    []int          `json:"slots"`
	Skills   map[string]int `json:"skills"` // スキルの game_id → レベル
	Crafting struct {
		Inputs map[string]int `json:"inputs"` // 素材の game_id → 個数
	} `json:"crafting"`
}

type Armor struct {
	GameID int64        `json:"game_id"`
	Names  Names        `json:"names"`
	Pieces []ArmorPiece `json:"pieces"`
}

type Special struct {
	Kind    string `json:"kind"` // element / status
	Element string `json:"element"`
	Status  string `json:"status"`
	Raw     int    `json:"raw"`
	Hidden  bool   `json:"hidden"`
}

type Sharpness struct {
	Red    int `json:"red"`
	Orange int `json:"orange"`
	Yellow int `json:"yellow"`
	Green  int `json:"green"`
	Blue   int `json:"blue"`
	White  int `json:"white"`
	Purple int `json:"purple"`
}

type Weapon struct {
	GameID       int64          `json:"game_id"`
	Kind         string         `json:"kind"`
	Names        Names          `json:"names"`
	Descriptions Names          `json:"descriptions"`
	Sharpness    *Sharpness     `json:"sharpness"` // 遠距離武器は null
	Rarity       int            `json:"rarity"`
	AttackRaw    int            `json:"attack_raw"`
	Affinity     int            `json:"affinity"`
	Specials     []Special      `json:"specials"`
	Skills       map[string]int `json:"skills"` // スキルの game_id → レベル
}

// Source は読み込んだデータ一式。
type Source struct {
	Skills  []Skill
	Items   []Item
	Armors  []Armor
	Weapons []Weapon
}

// Load は output/merged に相当するディレクトリ（Skill.json / Item.json / Armor.json / weapons/*.json）を読む。
// 武器は weapons 配下のうち、武器そのものの一覧（笛の旋律などの補助ファイルを除く）を読む。
func Load(fsys fs.FS) (*Source, error) {
	var src Source
	for name, dst := range map[string]any{"Skill.json": &src.Skills, "Item.json": &src.Items, "Armor.json": &src.Armors} {
		if err := readJSON(fsys, name, dst); err != nil {
			return nil, err
		}
	}
	files, err := fs.Glob(fsys, "weapons/*.json")
	if err != nil {
		return nil, fmt.Errorf("list weapons: %w", err)
	}
	sort.Strings(files)
	for _, f := range files {
		if isWeaponSupplement(path.Base(f)) {
			continue
		}
		var ws []Weapon
		if err := readJSON(fsys, f, &ws); err != nil {
			return nil, err
		}
		src.Weapons = append(src.Weapons, ws...)
	}
	return &src, nil
}

// isWeaponSupplement は笛の旋律・歌など、武器そのものではない補助ファイルか。
func isWeaponSupplement(file string) bool {
	return strings.HasPrefix(file, "HuntingHornEcho") || file == "HuntingHornMelodies.json" || file == "HuntingHornSongs.json"
}

func readJSON(fsys fs.FS, name string, dst any) error {
	b, err := fs.ReadFile(fsys, name)
	if err != nil {
		return fmt.Errorf("read %s: %w", name, err)
	}
	if err := json.Unmarshal(b, dst); err != nil {
		return fmt.Errorf("parse %s: %w", name, err)
	}
	return nil
}
