# ADR（Architecture Decision Records）

設計・方針に関する「なぜそう決めたか」を残す場所。[MADR 4.0](https://adr.github.io/madr/) に準拠する。

## 書き方

1. [`adr-template.md`](adr-template.md) をコピーし、`NNNN-<kebab-case-title>.md` という名前で作る（`NNNN` は次の連番）
2. 見出し（`## Context and Problem Statement` など）と `Chosen option:` / `Good, because` / `Bad, because` の書き出しは MADR のまま英語で書き、本文は日本語で書く
3. front matter の `status` は `proposed` → `accepted` の順に変える。判断を変えるときは古い ADR を消さず、`deprecated` または `superseded by ADR-NNNN` にして新しい ADR を作る
4. 下の一覧に1行追加する

## いつ書くか

- 元に戻すのにコストがかかる判断（データ構造、外部サービス、認証方式、廃止する機能など）
- 複数の選択肢を比べて1つに決めたとき
- 既存の ADR の判断を変えるとき

## 一覧

| # | タイトル | status | date |
|---|---|---|---|
| [0001](0001-nextjs-16-5-on-vercel-private.md) | Next.js 16.5 で作り、Vercel に非公開運用でデプロイする | superseded by ADR-0008 | 2026-12-03 |
| [0002](0002-google-login-allowlist.md) | Google ログインとオーナー本人のみの許可リストで認証する | accepted | 2026-12-03 |
| [0003](0003-direct-production-mysql-access.md) | 本番のクラスタ内 MySQL に Cloudflare Tunnel + Access サービストークン経由で直結し、Read / Write の接続を分ける | accepted（到達経路は ADR-0008 が置き換え） | 2026-12-03 |
| [0004](0004-vertex-ai-extraction-with-staging.md) | Vertex AI でゲーム画像・動画からデータを抽出し、ステージング承認を挟む | accepted（置き場の別スキーマ案は ADR-0010 が取り消し） | 2026-12-03 |
| [0005](0005-store-source-media-in-r2.md) | 抽出元の画像・動画は Cloudflare R2 に保管する | accepted | 2026-12-03 |
| [0006](0006-db-access-via-go-gorm-functions.md) | DB アクセスは Go + GORM の関数で行い、Next.js は UI に徹する | accepted（Vercel 前提は ADR-0008 が置き換え） | 2026-12-03 |
| [0007](0007-migration-policy.md) | マイグレーション方針: MH-API 本体のスキーマはあちらが正、管理画面専用スキーマはここで管理し ArgoCD PreSync で実行する（2026-12-04 変更: 本番は MH-API の PR で管理、コンテナは作らない） | superseded by ADR-0009 | 2026-12-04 |
| [0008](0008-run-on-k3s-instead-of-vercel.md) | 管理画面を Vercel ではなく自宅 k3s クラスタ上のコンテナで動かし、MySQL へクラスタ内から直接つなぐ | accepted | 2026-12-05 |
| [0009](0009-migrations-managed-in-mh-api-repo.md) | 本番のテーブルはすべて MH-API リポジトリの PR で管理し、このリポジトリはマイグレーションを持たない | accepted | 2026-12-05 |
| [0010](0010-admin-tables-in-mh-api-database.md) | 管理画面専用テーブルは MH-API 本体と同じ DB に置く（別スキーマ案を取り消す） | accepted | 2026-12-05 |
