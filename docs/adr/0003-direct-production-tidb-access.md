---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
---

# 本番 TiDB に直結し、Read / Write の接続を分ける案を取る

## Context and Problem Statement

管理画面は MH-API の本番 TiDB のデータを読み書きする。MH-API 本体の API は参照（GET）のみで、書き込み口がない。どうやって本番データを更新するか。直結する場合、誤操作や不具合による事故をどう抑えるか。

## Decision Drivers

* 本体の API を変更せず、管理画面だけで更新できること
* 本番データを壊すリスクを下げること
* 本体（`api.mh-api.com`）の性能・接続数に影響しないこと
* DB スキーマの正は MH-API 側に保つこと

## Considered Options

* 本番 TiDB に直結する。接続は Read 用と Write 用に分ける
* 本番 TiDB に直結する。接続は1つ（全権限）
* MH-API 本体に管理用の書き込み API を足し、管理画面は API 経由で更新する

## Decision Outcome

Chosen option: "本番 TiDB に直結し、Read 用と Write 用の接続を分ける", because 本体を変更せずに済み、通常の閲覧操作では書き込み権限を持たない接続だけを使うことで事故の範囲を狭められるから。

- Read 用: SELECT のみの DB ユーザー。通常はこちらだけで動き、一覧・詳細・ヘルスの疎通確認で使う
- Write 用: 必要なテーブルへの INSERT / UPDATE（物理削除を行う場合のみ DELETE）の権限を持つ別の DB ユーザー。書き込み時（差分の確認後の確定操作）にだけ使う
- 管理画面専用のステージング用スキーマ（[ADR-0004](0004-vertex-ai-extraction-with-staging.md)）への書き込みも、Write 用ユーザーに権限を与えて行う
- DDL 権限は持たせない（スキーマ変更は MH-API 側のマイグレーション）
- 書き込みはトランザクションにまとめ、論理削除（`deleted_at`）を基本とする
- DB クライアントは Go + GORM（[ADR-0006](0006-db-access-via-go-gorm-functions.md)）。TiDB は MySQL 互換のため MySQL ドライバを使う
- バックアップ・復元手段は [03-pre-implementation-checklist.md](../03-pre-implementation-checklist.md) で確認する
- Read / Write の接続分離は、DB ユーザーを2つに分ける方式で決定した（オーナー承認 2026-12-03。[99-open-questions.md](../99-open-questions.md) Q6）。TiDB での権限付与（GRANT）の手順は実装時に決める。
- 入力のバリデーションは管理画面側（Go の関数）に持ち、MH-API 本体は変更しない。本体と食い違う場合は、管理画面側を本体に合わせる（オーナー承認 2026-12-03。[99-open-questions.md](../99-open-questions.md) Q15）。スキーマの正は MH-API 側のまま

### Consequences

* Good, because 本体の API・リリースに依存せず、管理画面だけで更新できる
* Good, because Read 用接続では書き込みができず、バグによる意図しない更新を防げる
* Bad, because 本番 DB の資格情報（特に Write 用）が Vercel の環境変数に置かれ、漏えい時の被害が大きい
* Bad, because 本体側のスキーマ変更に管理画面が追従する必要がある。バリデーションが本体と二重になる
* Bad, because サーバーレスの接続増加が、本番 TiDB の接続数に影響しうる

### Confirmation

- Read 用の資格情報で書き込みを試みると失敗することを確認する
- 資格情報がブラウザ向けのバンドルに含まれないことを確認する（`NEXT_PUBLIC_` を使わない）

## Pros and Cons of the Options

### 直結・Read / Write 分離

* Good, because 事故の範囲を狭められる
* Bad, because 接続情報が2組になり、管理が少し増える

### 直結・接続1つ

* Good, because 単純
* Bad, because 閲覧だけの処理にも書き込み権限が及ぶ

### 本体に書き込み API を足す

* Good, because DB の資格情報を管理画面に持たせずに済み、バリデーションが1か所になる
* Bad, because 本体の API に認証・書き込みを追加する実装とリリースが要り、公開 API の攻撃面が増える。オーナーの方針（DB 直結）と異なる

## More Information

- [01-requirements.md](../01-requirements.md) 非機能要件
