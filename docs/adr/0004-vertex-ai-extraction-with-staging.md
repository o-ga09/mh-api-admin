---
status: "accepted (ステージングの置き場を別スキーマとする部分は ADR-0010 が置き換え)"
date: 2026-12-03
decision-makers: o-ga09
---

# Vertex AI でゲーム画像・動画からデータを抽出し、ステージング承認を挟む

## Context and Problem Statement

ゲームの画像・動画からモンスターや武器などのデータを起こす作業は、手入力だと手間とミスが多い。Vertex AI で抽出したい。ただし AI の抽出結果は誤りを含みうる。結果を本番 DB へどう反映するか。

## Decision Drivers

* 手入力の手間を減らしたい
* 誤った抽出結果が、本番データ（公開 API の応答）へ混ざるのを防ぎたい
* 抽出の根拠（元素材）を後から追えること

## Considered Options

* Vertex AI で抽出し、ステージングでオーナーが承認してから本番へ登録する
* Vertex AI で抽出し、レビュー画面で確認したら直接本番へ登録する
* 自動で本番へ登録する（無確認）

## Decision Outcome

Chosen option: "Vertex AI で抽出し、ステージングでオーナーが承認してから本番へ登録する"（オーナー承認済み）, because 抽出結果と本番データを分け、承認のたびに本番へ入る内容を確認できるから。

- 抽出は、画像・動画を Vertex AI（Gemini）へ渡し、候補を得る。**動画はフレームを切り出さず、そのまま Vertex AI に渡す**（オーナー承認 2026-12-03。[99-open-questions.md](../99-open-questions.md) Q1）。R2 の元素材を Vertex AI へ渡す経路（署名付き URL の取得とアップロード、またはファイル API の利用）は実装時に決める
- **出力は JSON スキーマを指定して受け取る**（オーナー承認 2026-12-03）。スキーマの項目は対象素材ごとに実装時に定め、受け取った JSON は 手入力と同じ検証（[02-spec.md](../02-spec.md) §4.3）を通す
- 候補はステージングに置き、元素材と並べて確認・修正してから承認する
- 承認後、手入力と同じ検証と書き込み経路で本番 MySQL へ登録する
- 無確認の自動登録は行わない
- **ステージング承認は挟む**（オーナー承認 2026-12-03。[99-open-questions.md](../99-open-questions.md) Q4）
  - ステージングの置き場は、本番と同じ MySQL サーバー内の、管理画面専用の別スキーマ。（2026-12-05: 取り消し。本番と同じ DB に置く。[ADR-0010](0010-admin-tables-in-mh-api-database.md)）MH-API 本体のスキーマ（`db/migrations` の対象）には置かない
  - 承認フローの対象は、画像・動画の抽出結果のみ。手入力の CRUD には承認フローを設けず、書き込み前の確認ダイアログ（差分表示）のみとする
- **モデルは `gemini-4-hydrogen`**（オーナー承認 2026-12-03。オーナー表記の「Grmini4Hydrogen」は Gemini 4 Hydrogen のこと）。伝え聞いている仕様は、Vertex AI で利用可、動画・画像入力と structured output に対応、思考レベル low〜xhigh、入力 1.05M トークン。ただし出典はサードパーティの記事のため、Vertex AI の Model Garden / 公式ドキュメントでモデル ID とリージョン提供を実装前に確認する（[実装前チェックリスト](../03-pre-implementation-checklist.md)）
- **抽出対象素材は最初から全て対応する**（オーナー承認 2026-12-03）。MH-API の既存データ種別すべて（`db/migrations` から読み取れる範囲: モンスター、武器、防具、スキル、アイテム、フィールド、部位、弱点、種族、楽曲、商品、ランキングなど）
- 抽出ジョブの実行は、まず同期で実装する。動画で関数の実行時間などの制限を超える場合は、関数の外の非同期ジョブに切り出す（実行基盤はその時点で決める。k3s クラスタ内のジョブなどを含めて検討する）（オーナー承認 2026-12-03）
- 素材ごとの JSON スキーマは、実装時に DB テーブル（`db/migrations` の定義）から導出する。使用量の上限は GCP 側の月額予算アラートで設定する（オーナー承認 2026-12-03）
- モデル ID・リージョン提供の確認は、[03-pre-implementation-checklist.md](../03-pre-implementation-checklist.md) で行う

### Consequences

* Good, because 誤った抽出結果が本番に入る前に止められる
* Good, because ステージングに置くことで、本番の Read / Write 分離（[ADR-0003](0003-direct-production-mysql-access.md)）とも相性がよい
* Good, because 管理画面専用スキーマに置くため、MH-API 本体のスキーマ・マイグレーションに影響しない（2026-12-05: 取り消し。同一 DB のため、承認時の反映を同一トランザクションにできる点が利点になる。ADR-0010）
* Bad, because 承認の手間が1段増え、ステージング用スキーマと承認画面を作る必要がある
* Bad, because ステージングが本番と同じ MySQL サーバーにあるため、障害や接続数の面では本番と運命を共にする
* Bad, because Vertex AI の利用料が発生する。上限の設定が要る

### Confirmation

承認されていない抽出結果が、本番の公開 API（`/v1/...`）に現れないことを確認する。

## Pros and Cons of the Options

### ステージング承認を挟む

* Good, because 安全
* Bad, because 実装と操作が増える

### レビュー後に直接本番へ登録する

* Good, because 単純で、操作が少ない
* Bad, because レビューで見落とした誤りがそのまま本番に入る。戻すには手で直す必要がある

### 無確認の自動登録

* Good, because 手間がない
* Bad, because 誤りが検知されずに公開される。採用しない

## More Information

- [02-spec.md](../02-spec.md) §4 抽出フロー
- 2026-12-05: 実行基盤は Vercel から自宅 k3s クラスタに変わった（[ADR-0008](0008-run-on-k3s-instead-of-vercel.md)）。本文の「関数の実行時間などの制限」は Vercel の関数の制限を指しており、k3s 上では Vercel の制限はない。同期で実装するか、プロセス内・別 Job の非同期にするかは、Vertex AI の実装（Issue #15）の時点で決める。Vertex AI の抽出とジョブ管理は未実装（ステージングの手動登録 API と、R2 の署名付き URL の発行までが実装済み）。ステージングの置き場を「別スキーマ」とした点は、本番の `ADMIN_DB_NAME` が `DB_NAME` と同じ `mh-api-db` であることから、[ADR-0010](0010-admin-tables-in-mh-api-database.md) で取り消した（MH-API 本体と同じ DB に置く）
