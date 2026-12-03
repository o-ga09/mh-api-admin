---
status: "proposed"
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

Chosen option: "Vertex AI で抽出し、ステージングでオーナーが承認してから本番へ登録する"（推奨案）, because 抽出結果と本番データを分け、承認のたびに本番へ入る内容を確認できるから。

- 抽出は、画像（動画はフレーム画像にしたもの）を Vertex AI（Gemini 系）へ渡し、出力 JSON スキーマに沿った候補を得る
- 候補はステージングに置き、元素材と並べて確認・修正してから承認する
- 承認後、手入力と同じ検証と書き込み経路で本番 TiDB へ登録する
- 無確認の自動登録は行わない
- **ステージング承認の要否は未決**。本 ADR は挟む案を推奨として提案する（[99-open-questions.md](../99-open-questions.md) Q4）。ステージングの置き場、動画のフレーム抽出方式（Q1）、モデル・抽出スキーマ（Q10）、実行基盤（Q14）も未決

### Consequences

* Good, because 誤った抽出結果が本番に入る前に止められる
* Good, because ステージングに置くことで、本番の Read / Write 分離（[ADR-0003](0003-direct-production-tidb-access.md)）とも相性がよい
* Bad, because 承認の手間が1段増え、ステージングの保存先・画面を作る必要がある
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
