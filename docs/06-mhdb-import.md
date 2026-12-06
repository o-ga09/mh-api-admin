# MHDB Wilds データの取り込み

MHDB Wilds の抽出データ（[LartTyler/mhdb-wilds-data](https://github.com/LartTyler/mhdb-wilds-data) の `output/merged`）を、管理画面のステージングへ登録するコマンド `mhdb-import` の使い方と、取り込みの方針。

## 権利と方針

- ツールのコードは GPL-3.0。**出典データ（JSON）の中身はカプコンの著作物**。このリポジトリを含む MH-API 関連のどのリポジトリにも、**JSON をコミットしない**。コマンドは手元に取得したディレクトリを読むだけ
- 利用は非営利の範囲とし、MH-API の README・公開ページに出典（mhdb-wilds-data）と、カプコンへの謝辞・権利表記を載せる（MH-API の README は o-ga09/MH-API#354、公開ページは o-ga09/mh-api-landingpage#3）
- **モンスターは対象外**。取り込むのは次の種別

| データ種別 | 元のファイル | 備考 |
|---|---|---|
| `skill` / `skill_level` | `Skill.json` | レベルごとの説明は `ranks[]` |
| `item` | `Item.json` | `monster_id` は付けない |
| `armor` | `Armor.json` | 5 部位を 1 行ずつ。`slot` は「③①」のように表す |
| `armor_skill` / `armor_required_item` | `Armor.json` | 素材の個数は項目がないため落ちる |
| `weapon` | `weapons/*.json` | 笛の旋律・歌などの補助ファイルは除く |

## 使い方

```bash
# 1. データを手元（リポジトリの外）に取得する。取得したコミット SHA を控える
git clone --depth 1 https://github.com/LartTyler/mhdb-wilds-data /path/to/mhdb-wilds-data
git -C /path/to/mhdb-wilds-data rev-parse HEAD

# 2. 変換だけ行う（DB に接続しない）。件数と警告を確認する
go run ./cmd/mhdb-import -dir /path/to/mhdb-wilds-data/output/merged -dry-run

# 3. ステージングへ pending で登録する。DB の環境変数はサーバーと同じ（internal/config）
go run ./cmd/mhdb-import -dir /path/to/mhdb-wilds-data/output/merged -job-id mhdb-<SHA の先頭 7 文字>
```

登録した候補は、管理画面のステージングで承認すると本番へ入る（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）。本番テーブルには、承認までは何も書かない。

- 本番に同じ ID の行があれば、その候補は取り込まない（上書きしない）。親の `armor` が既にあれば、その `armor_skill` / `armor_required_item` も取り込まない
- 同じ `-job-id` の再実行は拒否する。取り込み直すときは別の job-id にする（先に、前回の pending を却下しておく）
- 登録は 1 トランザクション。途中で失敗したら 1 件も登録されない
- 承認時は参照先の存在を確認するため、`skill` → `skill_level` → `item` → `armor` → `armor_skill` / `armor_required_item` の順で承認する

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
- 件数が多い（実データで 7,700 件超）。承認は 1 件ずつなので、一括承認が必要なら別途作る

## 検証

- `go test ./internal/mhdb/ ./cmd/...`（変換・取り込み。取り込みのテストは実 MySQL が必要）
- 取得済みの実データに対して、変換結果が項目定義（長さ・必須）に通ることを確かめる: `MHDB_DIR=/path/to/output/merged go test ./internal/mhdb/ -run RealData`
