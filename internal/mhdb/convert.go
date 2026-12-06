package mhdb

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
)

// Record は管理画面のデータ種別 1 件分の候補。Values のキーは API 名（internal/model/definitions.go）。
type Record struct {
	Resource string
	Values   map[string]any
}

// Result は変換結果。Warnings は取り込めなかった参照など、運用者が確認する事項。
type Result struct {
	Records  []Record
	Warnings []string
}

// Convert は読み込んだデータを管理画面のデータ種別へ変換する。同じ入力からは同じ順序の結果になる。
// 依存順（skill → skill_level → item → armor → armor_skill / armor_required_item → weapon）に並べる。
func Convert(src *Source) *Result {
	c := &converter{skills: map[int64]skillRef{}, items: map[int64]string{}, res: &Result{}}
	c.skill(src.Skills)
	c.item(src.Items)
	c.armor(src.Armors)
	c.weapon(src.Weapons)
	return c.res
}

type skillRef struct {
	id, name string
}

type converter struct {
	skills map[int64]skillRef
	items  map[int64]string // game_id → 名前（item_id は idOf で作る）
	res    *Result
}

func (c *converter) add(resource string, values map[string]any) {
	c.res.Records = append(c.res.Records, Record{Resource: resource, Values: values})
}

func (c *converter) warn(format string, args ...any) {
	c.res.Warnings = append(c.res.Warnings, fmt.Sprintf(format, args...))
}

func (c *converter) skill(skills []Skill) {
	for _, s := range skills {
		name := s.Names.JA()
		if !validName(name) {
			continue
		}
		id := idOf(s.GameID)
		c.skills[s.GameID] = skillRef{id: id, name: name}
		c.add("skill", map[string]any{"skill_id": id, "name": name, "description": cleanText(s.Descriptions.JA())})
		for _, r := range s.Ranks {
			desc := cleanText(r.Descriptions.JA())
			if desc == "" {
				continue
			}
			c.add("skill_level", map[string]any{
				"skill_level_id": id + "-" + strconv.Itoa(r.Level), "skill_id": id, "level": r.Level, "description": desc,
			})
		}
	}
}

func (c *converter) item(items []Item) {
	for _, it := range items {
		name := it.Names.JA()
		if !validName(name) {
			continue
		}
		c.items[it.GameID] = name
		c.add("item", map[string]any{"item_id": idOf(it.GameID), "name": name})
	}
}

var pieceKinds = map[string]bool{"head": true, "chest": true, "arms": true, "waist": true, "legs": true}

func (c *converter) armor(armors []Armor) {
	for _, a := range armors {
		for _, p := range a.Pieces {
			name := p.Names.JA()
			if !validName(name) || !pieceKinds[p.Kind] {
				continue
			}
			id := idOf(a.GameID) + "-" + p.Kind
			c.add("armor", map[string]any{
				"armor_id": id, "name": name, "slot": slotString(p.Slots), "defense": p.Defense.Base,
				"fire_resistance": p.Resistances.Fire, "water_resistance": p.Resistances.Water,
				"lightning_resistance": p.Resistances.Thunder, "ice_resistance": p.Resistances.Ice,
				"dragon_resistance": p.Resistances.Dragon,
			})
			for _, ref := range c.skillLevels(id, p.Skills) {
				c.add("armor_skill", map[string]any{"armor_id": id, "skill_id": ref.id, "skill_name": ref.label})
			}
			for _, gid := range sortedKeys(p.Crafting.Inputs) {
				itemID, ok := parseID(gid)
				name, known := c.items[itemID]
				if !ok || !known {
					c.warn("armor %s: 素材 %s が Item にない（取り込まない）", id, gid)
					continue
				}
				c.add("armor_required_item", map[string]any{"armor_id": id, "item_id": idOf(itemID), "item_name": name})
			}
		}
	}
}

type skillLevel struct {
	id    string // skill_id
	label string // 「名前LV2」
}

// skillLevels は {スキルの game_id: レベル} を、スキルの game_id の昇順で skill_id と表示名にする。
// 取り込んでいないスキルは警告に残して除く。
func (c *converter) skillLevels(owner string, skills map[string]int) []skillLevel {
	var out []skillLevel
	for _, key := range sortedKeys(skills) {
		gid, ok := parseID(key)
		ref, known := c.skills[gid]
		if !ok || !known {
			c.warn("%s: スキル %s が Skill にない（取り込まない）", owner, key)
			continue
		}
		out = append(out, skillLevel{id: ref.id, label: ref.name + "LV" + strconv.Itoa(skills[key])})
	}
	return out
}

func (c *converter) weapon(weapons []Weapon) {
	for _, w := range weapons {
		name := w.Names.JA()
		if !validName(name) {
			continue
		}
		id := w.Kind + "-" + strconv.FormatInt(w.GameID, 10)
		v := map[string]any{
			"weapon_id": id, "name": name, "rarity": "レア" + strconv.Itoa(w.Rarity),
			"attack": strconv.Itoa(w.AttackRaw), "critical": strconv.Itoa(w.Affinity) + "%",
		}
		if s := specialString(w.Specials); s != "" {
			v["element_attack"] = s
		}
		if s := sharpnessString(w.Sharpness); s != "" {
			v["sharpness"] = s
		}
		if d := cleanText(w.Descriptions.JA()); d != "" {
			v["description"] = d
		}
		levels := c.skillLevels(id, w.Skills)
		if len(levels) > 2 {
			c.warn("weapon %s: スキルが %d 個ある（先頭 2 個のみ取り込む）", id, len(levels))
			levels = levels[:2]
		}
		for i, l := range levels {
			v["skill_"+strconv.Itoa(i+1)] = l.label
		}
		c.add("weapon", v)
	}
}

// idOf は game_id（符号つき 32bit の整数）から ID を作る。負の値は符号なしにして 36 進（大文字）にする。
// skill_id / item_id は varchar(10) なので、最長 7 文字に収める（skill_level_id は skill_id + "-" + レベルで 10 文字以内）。
func idOf(gameID int64) string {
	return strings.ToUpper(strconv.FormatUint(uint64(uint32(gameID)), 36))
}

// parseID は JSON のキー（game_id の 10 進表記）を数値に戻す。
func parseID(key string) (int64, bool) {
	n, err := strconv.ParseInt(key, 10, 64)
	return n, err == nil
}

func sortedKeys(m map[string]int) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool {
		a, _ := parseID(keys[i])
		b, _ := parseID(keys[j])
		return a < b
	})
	return keys
}

// validName は、使える名前か。空や、データ元が「無効」を表す値（"-" / "---" / "#Rejected#"）は除く。
func validName(s string) bool {
	s = strings.TrimSpace(s)
	return s != "" && s != "-" && s != "---" && !strings.HasPrefix(s, "#Rejected#")
}

// cleanText はゲーム内表示用の強制改行を除き、前後の空白を落とす（日本語は改行を詰めても読める）。
func cleanText(s string) string {
	return strings.TrimSpace(strings.NewReplacer("\r\n", "", "\n", "", "\r", "").Replace(s))
}

var circled = map[int]string{1: "①", 2: "②", 3: "③", 4: "④"}

// slotString は装飾品スロットを「③①」のように表す。スロットなしは空文字。
func slotString(slots []int) string {
	var b strings.Builder
	for _, s := range slots {
		b.WriteString(circled[s])
	}
	return b.String()
}

var (
	elementJA = map[string]string{"fire": "火", "water": "水", "thunder": "雷", "ice": "氷", "dragon": "龍"}
	statusJA  = map[string]string{"poison": "毒", "paralysis": "麻痺", "sleep": "睡眠", "blast": "爆破"}
)

// specialString は属性・状態異常を「雷 15」のように表す。隠し属性は表示できないので除く。
func specialString(specials []Special) string {
	var parts []string
	for _, sp := range specials {
		if sp.Hidden {
			continue
		}
		kind, table := sp.Element, elementJA
		if sp.Kind == "status" {
			kind, table = sp.Status, statusJA
		}
		label, ok := table[kind]
		if !ok {
			label = kind
		}
		parts = append(parts, label+" "+strconv.Itoa(sp.Raw))
	}
	return strings.Join(parts, " / ")
}

// sharpnessString は斬れ味ゲージを「赤50 橙70 …」のように表す（0 の色は除く）。
func sharpnessString(s *Sharpness) string {
	if s == nil {
		return ""
	}
	var parts []string
	for _, c := range []struct {
		label string
		n     int
	}{{"赤", s.Red}, {"橙", s.Orange}, {"黄", s.Yellow}, {"緑", s.Green}, {"青", s.Blue}, {"白", s.White}, {"紫", s.Purple}} {
		if c.n > 0 {
			parts = append(parts, c.label+strconv.Itoa(c.n))
		}
	}
	return strings.Join(parts, " ")
}
