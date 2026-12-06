# MHDB Wilds データの CSV 化

MHDB Wilds の抽出データ（[LartTyler/mhdb-wilds-data](https://github.com/LartTyler/mhdb-wilds-data) の `output/merged`）から、管理画面の CSV 取り込み用の CSV を作るコマンド `mhdb-import` の使い方と、方針。

コマンドは **CSV を作るところまで**。DB には接続しない。作った CSV は、アプリ本体の「CSV 取り込み」（ステージングへ pending で登録 → 一括承認）で登録する。取り込み側の仕様（既存行の扱い、承認の順序、一括承認）は [07-csv-import.md](07-csv-import.md)（別 PR で追加）。

## 権利と方針

- ツールのコードは GPL-3.0。**出典データ（JSON）の中身はカプコンの著作物**で、そこから作った CSV も同様。このリポジトリを含む MH-API 関連のどのリポジトリにも、**JSON・CSV をコミットしない**。コマンドは手元に取得したディレクトリを読み、CSV はリポジトリの外へ書く
- 利用は非営利の範囲とし、MH-API の README・公開ページに出典（mhdb-wilds-data）と、カプコンへの謝辞・権利表記を載せる（MH-API の README は o-ga09/MH-API#354、公開ページは o-ga09/mh-api-landingpage#3）
- **モンスターは対象外**。作る CSV は次の種別

| ファイル | 元のファイル | 備考 |
|---|---|---|
| `skill.csv` / `skill_level.csv` | `Skill.json` | レベルごとの説明は `ranks[]` |
| `item.csv` | `Item.json` | `monster_id` は空 |
| `armor.csv` | `Armor.json` | 5 部位を 1 行ずつ。`slot` は「③①」のように表す |
| `armor_skill.csv` / `armor_required_item.csv` | `Armor.json` | 素材の個数は項目がないため落ちる |
| `weapon.csv` | `weapons/*.json` | 笛の旋律・歌などの補助ファイルは除く |

## 使い方

```bash
# 1. データを手元（リポジトリの外）に取得する
git clone --depth 1 https://github.com/LartTyler/mhdb-wilds-data /path/to/mhdb-wilds-data

# 2. 変換だけ行う（ファイルは書かない）。件数と警告を確認する
go run ./cmd/mhdb-import -dir /path/to/mhdb-wilds-data/output/merged -dry-run

# 3. CSV を書く（リポジトリの外へ。既存のファイルは上書きしない）
go run ./cmd/mhdb-import -dir /path/to/mhdb-wilds-data/output/merged -out /path/to/csv
```

## CSV の形式

アプリ本体の CSV 取り込みが読む形式（正は 07-csv-import.md）。種別ごとに 1 ファイル。

- 文字コードは UTF-8（BOM なし）、区切りはカンマ、改行は LF（セル内の改行は引用符で囲む。RFC 4180）
- 1 行目はヘッダで、**API 名**（`internal/model/definitions.go` の項目名。`rarity` / `sharpness` など、MH-API の列名の誤字ではない）。コマンドは項目定義の全項目を定義の順に書く
- **空のセルは「値なし」**。必須項目が空なら取り込み時の検証エラーになる
- 整数項目（`level` / `defense` など）は 10 進の整数

## 取り込みの順序

承認時に参照先の存在を確認するため、参照される側から取り込み・承認する: `skill` → `skill_level` → `item` → `armor` → `armor_skill` / `armor_required_item` → `weapon`。

## ID の付け方

データ元の `game_id`（符号つき 32bit 整数）から作る。MH-API の `skill_id` / `item_id` は varchar(10) のため、符号なしにして 36 進（大文字）にする。

| 種別 | ID | 例 |
|---|---|---|
| `skill` / `item` | 36 進 | `ZVSXKW` |
| `skill_level` | `<skill_id>-<レベル>` | `ZVSXKW-2` |
| `armor` | `<防具セットの ID>-<部位>` | `100L1C0-head` |
| `weapon` | `<武器種>-<game_id>`（`game_id` は武器種をまたいで重複するため） | `great-sword-6` |

## 確認が必要な点

- `weapon.attack` は、データ元の `attack_raw`（内部値）をそのまま入れる。ゲームの表示値とは武器種ごとの倍率分だけ異なる。承認時に確認し、必要なら補正する
- 隠し属性（`hidden: true`）は `element_attack` に入れない
- 件数が多い（実データで 7,700 件超）。アプリ側は、ジョブ単位の一括承認で反映する

## 検証

- `go test ./internal/mhdb/ ./cmd/...`
- 取得済みの実データに対して、変換結果が項目定義（長さ・必須）に通ることを確かめる: `MHDB_DIR=/path/to/output/merged go test ./internal/mhdb/ -run RealData`
