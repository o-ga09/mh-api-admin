---
status: "accepted (到達経路の部分は ADR-0008 が置き換え)"
date: 2026-12-03
decision-makers: o-ga09
---

# 本番のクラスタ内 MySQL に Cloudflare Tunnel + Access サービストークン経由で直結し、Read / Write の接続を分ける

## Context and Problem Statement

管理画面は MH-API の本番 DB のデータを読み書きする。MH-API 本体の API は参照（GET）のみで、書き込み口がない。どうやって本番データを更新するか。直結する場合、どう到達し、誤操作や不具合による事故をどう抑えるか。

### 変更の経緯（前提の訂正）

この ADR の初版（2026-12-03）は、本番が **Cloud Run + TiDB** であるという前提で書いていた。これは誤りで、オーナーが次のとおり訂正した。

- 本番は自宅サーバーの **k3s クラスタ**上にあり、GitOps は ArgoCD で行う（[o-ga09/infra](https://github.com/o-ga09/infra)）
- DB は TiDB ではなく、**クラスタ内の MySQL**（infra の `manifests/mysql`、`mysql:8.0.28`、namespace `mysql`、service `mysql:3306`）。TiDB は使わない
- `api.mh-api.com` は namespace `mh-api` の Pod へ、nginx Ingress と Cloudflare Tunnel（cloudflared）経由で届く

決定の中心（本番 DB へ直結し、Read / Write を分ける）は変えず、到達経路と権限の分け方を訂正する。TiDB のバックアップ・復元手段の確認は不要になった（スコープ外）。

## Decision Drivers

* 本体の API を変更せず、管理画面だけで更新できること
* 本番データを壊すリスクを下げること
* 本体（`api.mh-api.com`）の性能・接続数に影響しないこと
* DB スキーマの正は MH-API 側に保つこと
* 自宅サーバーの DB を、インターネットへ直接公開しないこと

## Considered Options

* 本番 MySQL に直結する。到達経路は、すでに使っている Cloudflare Tunnel に管理用の経路を足し、Cloudflare Access のサービストークンで保護する。接続は Read 用と Write 用に分ける
* 本番 MySQL に直結する。接続は1つ（全権限）
* MH-API 本体に管理用の書き込み API を足し、管理画面は API 経由で更新する

## Decision Outcome

Chosen option: "本番 MySQL に Cloudflare Tunnel + Access サービストークン経由で直結し、Read 用と Write 用の接続を分ける", because 本体を変更せずに済み、通常の閲覧操作では書き込み権限を持たない接続だけを使うことで事故の範囲を狭められ、DB をインターネットへ直接公開せずに到達できるから。

- 到達経路: すでに使っている Cloudflare Tunnel に管理用の経路を足し、Cloudflare Access のサービストークンで保護する（オーナー確定）
- Read 用: SELECT のみの MySQL ユーザー。通常はこちらだけで動き、一覧・詳細・ヘルスの疎通確認で使う
- Write 用: 必要なテーブルへの INSERT / UPDATE（物理削除を行う場合のみ DELETE）の権限を持つ別の MySQL ユーザー。書き込み時（差分の確認後の確定操作）にだけ使う
- 権限の分離は MySQL の `GRANT` で行う。管理画面専用テーブル（ステージング・監査など。[ADR-0004](0004-vertex-ai-extraction-with-staging.md)）は MH-API 本体と同じ DB に置くため（[ADR-0010](0010-admin-tables-in-mh-api-database.md)）、同一 DB 内のテーブル単位の GRANT とする: Read 用は SELECT のみ、Write 用は MH-API 本体のテーブルと管理画面専用テーブルへの DML（SELECT / INSERT / UPDATE）
- DDL 権限は持たせない（Read / Write のユーザーには）。MH-API 本体のスキーマ変更は MH-API 側のマイグレーション。管理画面専用のテーブルも MH-API 側のマイグレーションで作る（[ADR-0009](0009-migrations-managed-in-mh-api-repo.md)）
- 書き込みはトランザクションにまとめ、論理削除（`deleted_at`）を基本とする
- DB クライアントは Go + GORM（[ADR-0006](0006-db-access-via-go-gorm-functions.md)）。MySQL ドライバを使う
- 入力のバリデーションは管理画面側（Go の関数）に持ち、MH-API 本体は変更しない。本体と食い違う場合は、管理画面側を本体に合わせる。スキーマの正は MH-API 側のまま
- **MySQL は TCP のため、Vercel のサーバーレス関数から Cloudflare Tunnel 経由で直接つなげるかは未確認**。TCP の場合、接続側に cloudflared / Access クライアントが要る可能性がある。公式ドキュメントでの確認を [03-pre-implementation-checklist.md](../03-pre-implementation-checklist.md) に置いた。**確認結果次第でこの ADR を更新する**。つなげない場合の代替（例: クラスタ内に HTTP の管理用 API を置き、Tunnel + Access で公開する）は、別に ADR で決める
- MH-API が実際に接続している DB の実体（`DATABASE_URL` の接続先、DB 名・スキーマ）は、infra リポジトリからは確認できない（SealedSecret 内）。決め打ちせず、チェックリストで確認する
- infra の MySQL の Pod には、MH-API 以外のアプリ用のデータベースも作られる構成（環境変数に別アプリ用の DB・ユーザーがある）。Read / Write 用ユーザーには、MH-API の DB だけへの権限を与える

### Consequences

* Good, because 本体の API・リリースに依存せず、管理画面だけで更新できる
* Good, because Read 用接続では書き込みができず、バグによる意図しない更新を防げる
* Good, because DB をインターネットへ直接公開せず、Cloudflare Access のサービストークンで到達を絞れる
* Bad, because 本番 DB の資格情報（特に Write 用）と Access のサービストークンが Vercel の環境変数に置かれ、漏えい時の被害が大きい
* Bad, because 本体側のスキーマ変更に管理画面が追従する必要がある。バリデーションが本体と二重になる
* Bad, because サーバーレスの接続増加が、自宅サーバー上の単一 MySQL（Pod 1 つ、メモリ上限あり）の接続数に影響しうる
* Bad, because 書き込み事故からの復旧のためのバックアップ・復元手段は、オーナーの確定により本プロジェクトのスコープ外とする（[01-requirements.md](../01-requirements.md)）

### Confirmation

- Read 用の資格情報で書き込みを試みると失敗することを確認する
- 資格情報がブラウザ向けのバンドルに含まれないことを確認する（`NEXT_PUBLIC_` を使わない）
- Access のサービストークンなしでは、管理用の経路へ到達できないことを確認する

## Pros and Cons of the Options

### Tunnel + Access 経由で直結・Read / Write 分離

* Good, because DB を公開せず、事故の範囲も狭められる
* Bad, because TCP の接続経路が成立するかの確認が要り、接続情報が2組＋トークンになる

### 直結・接続1つ

* Good, because 単純
* Bad, because 閲覧だけの処理にも書き込み権限が及ぶ

### 本体に書き込み API を足す

* Good, because DB の資格情報を管理画面に持たせずに済み、バリデーションが1か所になる
* Bad, because 本体の API に認証・書き込みを追加する実装とリリースが要り、公開 API の攻撃面が増える。オーナーの方針（DB 直結）と異なる

## More Information

- [01-requirements.md](../01-requirements.md) 非機能要件
- infra: https://github.com/o-ga09/infra（`manifests/mysql`, `manifests/mh-api`, `manifests/cloudflared`）
- 2026-12-05: 到達経路（Cloudflare Tunnel + Access のサービストークン）と、Vercel の環境変数に資格情報を置く前提は、[ADR-0008](0008-run-on-k3s-instead-of-vercel.md) で置き換えた。アプリが自宅 k3s クラスタ内で動くため、MySQL（`mysql.mysql.svc.cluster.local:3306`）へ直接つなぐ。Read / Write の接続分離、DDL 権限を持たせない、論理削除、バリデーションを管理画面側に持つ判断は有効。本文の「管理画面専用のテーブルも MH-API 側のマイグレーションで作る」は [ADR-0009](0009-migrations-managed-in-mh-api-repo.md)
- 2026-12-05: 管理画面専用テーブルを MH-API 本体と同じ DB に置く決定（[ADR-0010](0010-admin-tables-in-mh-api-database.md)）に合わせ、上の GRANT の対象を同一 DB 内のテーブル単位に書き直した
