# 実装前チェックリスト

実装を始める前に、事実として確認する項目。決定が要る論点ではなく、調べて確かめる作業なので、[99-open-questions.md](99-open-questions.md) とは分けている。確認できたらチェックを入れ、結果を該当する ADR・仕様に反映する。

> 2026-12-03: 本番は Cloud Run + TiDB ではなく、自宅サーバーの k3s クラスタ上のクラスタ内 MySQL だと訂正された（[ADR-0003](adr/0003-direct-production-mysql-access.md)）。この表の項目はその前提で組み直している。

## 確認項目

- [ ] **Vercel から MySQL へ、Cloudflare Tunnel 経由で直接つなげるか**: MySQL は TCP のため、Vercel のサーバーレス関数から Tunnel + Access 経由で直接つなげるか。TCP の場合、接続側に cloudflared / Access クライアントが要る点を、Cloudflare の公式ドキュメントで確認する
  - [ ] 接続側に cloudflared / Access クライアントが必要か。必要な場合、Vercel の関数で動かせるか
  - [ ] Access のサービストークンで TCP の接続をどう認証するか
  - 確認結果次第で [ADR-0003](adr/0003-direct-production-mysql-access.md) を更新する。つなげない場合の代替（例: クラスタ内に HTTP の管理用 API を置き、Tunnel + Access で公開する）は、別に ADR で決める
- [ ] **MH-API が実際に接続している DB の実体**: `DATABASE_URL`（SealedSecret 内。infra からは確認できない）の接続先、DB 名・スキーマを確認する。infra の MySQL は `mysql:3306`（namespace `mysql`）で、他アプリ用のデータベースもある構成のため、Read / Write 用ユーザーの権限対象を MH-API の DB に限る
- [ ] **本番の実スキーマ**: 調べたのは MH-API の `db/migrations` のみ。本番 MySQL の実スキーマと突き合わせる
  - [ ] 列名の誤字 `weapon.rarerity` / `weapon.shapness`、`part.decription`、`weakness.aprt_id` を、画面の表示名でどう扱うか（列名そのままか、正しい表示名か）を決めて [02-spec.md](02-spec.md) §3.1 に反映する
  - [ ] migration にない列・テーブルが本番にないか確認する
- [ ] **k8s の Pod / Deployment の状態の取得方法**: `mh-api` namespace の Pod / Deployment の状態（正常 / 異常のみ）をどう取るかを確認する。候補（決め打ちしない）:
  - [ ] 読み取り専用の ServiceAccount による Kubernetes API（公開経路も含む）
  - [ ] Prometheus の `up` メトリクス（infra には kube-prometheus-stack 向けの ServiceMonitor がある）
  - 確認結果を [02-spec.md](02-spec.md) §5 に反映する
- [ ] **`gemini-4-hydrogen`**: Vertex AI の Model Garden / 公式ドキュメントで、次を確認する。モデルの仕様は、サードパーティの記事に基づく情報のため（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）
  - [ ] モデル ID が `gemini-4-hydrogen` であること
  - [ ] 利用可能なリージョン
  - [ ] 動画・画像入力と structured output（JSON スキーマ指定）への対応
  - [ ] 入力トークン上限（動画の長さの目安に使う）
- [ ] **Vercel の Go ランタイム**: 公式ドキュメントで、次を確認する（[ADR-0006](adr/0006-db-access-via-go-gorm-functions.md)）。結果次第で ADR-0006 を見直す
  - [ ] 実行形態（`api/` 配下の Go 関数など）
  - [ ] 実行時間の上限（抽出ジョブの同期実装に収まるか。[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）
  - [ ] サーバーレスでの DB 接続管理（接続数、コールドスタート、クラスタ内 MySQL の接続上限）
  - [ ] Vercel Cron（5 分間隔）の利用条件（プランによる制限）

## 実装時に決める細目

決定が要る論点ではなく、実装の中で詰める細目。

- MySQL の権限付与（`GRANT`）の手順（[ADR-0003](adr/0003-direct-production-mysql-access.md)）
- 管理画面専用スキーマのテーブル定義（ステージング、監査、ヘルス履歴）とヘルス履歴の保持期間
- Vercel から Vertex AI を呼ぶ認証方式
- 許可リストでの `sub` の紐づけ手順（[ADR-0002](adr/0002-google-login-allowlist.md)）
- R2 の署名付き URL の有効期限、ディレクトリ名（[ADR-0005](adr/0005-store-source-media-in-r2.md)）

## スコープ外（確認不要）

- 本番 MySQL のバックアップ・復元手段（オーナー確定。不要）
