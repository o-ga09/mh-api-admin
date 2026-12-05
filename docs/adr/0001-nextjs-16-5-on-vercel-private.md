---
status: "superseded by ADR-0008"
date: 2026-12-03
decision-makers: o-ga09
---

# Next.js 16.5 で作り、Vercel に非公開運用でデプロイする

## Context and Problem Statement

MH-API Admin は、オーナー1人だけが使う管理画面で、本番 DB に直結する。画面と、DB・R2・Vertex AI を呼ぶサーバー処理を、少ない運用負荷で動かしたい。一方で、一般公開はしない。どの技術とホスティングで、どう非公開を保つか。

## Decision Drivers

* 個人運用で、サーバー管理の手間を最小にしたい
* 画面とサーバー処理（DB・R2・Vertex AI 呼び出し）を1つのコードベースで持ちたい
* 本番 DB に直結するため、第三者に到達されない構成にしたい

## Considered Options

* Next.js 16.5（App Router）を Vercel にデプロイし、アプリ内の認証で非公開にする
* Next.js を自宅サーバーの k3s クラスタにデプロイする（MH-API と同じ基盤に置く）
* ローカルでのみ起動する（デプロイしない）

## Decision Outcome

Chosen option: "Next.js 16.5 を Vercel にデプロイし、アプリ内の認証で非公開にする", because デプロイと運用の手間が最小で、Server Component / Server Action で画面と DB アクセスを1か所に書けるから。

- 全ルートに認証を必須とし、未認証はログイン画面へ送る（[ADR-0002](0002-google-login-allowlist.md)）
- 認可の検証はサーバー処理ごとに行い、ミドルウェア（Proxy）だけに頼らない
- `noindex`（`robots.txt`・メタタグ）を設定し、検索エンジンに載せない
- 非公開の手段は、アプリ側の許可リスト + Google ログインのみ（オーナー承認 2026-12-03）。Vercel の保護機能（Deployment Protection など）は併用しない
- プレビュー環境にも本番と同じ認証（Google ログイン + 許可リスト）をかける。認証を外した環境を作らない

### Consequences

* Good, because サーバー管理が不要で、デプロイが git push で済む
* Good, because 画面とサーバー処理を同じ TypeScript で書ける
* Bad, because URL がインターネットに存在する以上「非公開」はアプリの認証に依存し、実装の抜けが本番 DB の露出につながる
* Bad, because Vercel のサーバーレス関数には実行時間・サイズの制限があり、長い抽出処理（動画など）は別の方法が要る可能性がある
* Bad, because DB 接続がサーバーレスの関数ごとに増えやすく、DB（クラスタ内 MySQL）の接続数に注意が要る

### Confirmation

未認証でアクセスしたとき、すべてのルートと Server Action が拒否されることをテストで確認する。

## Pros and Cons of the Options

### Next.js 16.5 を Vercel にデプロイする

* Good, because 運用が軽く、Next.js との相性が良い
* Bad, because 実行時間・接続の制約がある

### Next.js を自宅サーバーの k3s クラスタにデプロイする

* Good, because MH-API と同じ基盤で、Cloudflare Tunnel + Access など基盤側の非公開手段を使える
* Good, because 長い処理・固定の接続プールを扱いやすく、DB へクラスタ内から届く
* Bad, because コンテナのビルド・自宅サーバー上での運用の手間が増える。Vercel を使う前提（オーナーの方針）と異なる

### ローカルのみで起動する

* Good, because 外部から到達できず、最も安全
* Bad, because 出先から使えず、ヘルス確認の定期実行もできない

## More Information

- [01-requirements.md](../01-requirements.md) 非機能要件「非公開運用」
- 2026-12-05: Vercel へのデプロイは [ADR-0008](0008-run-on-k3s-instead-of-vercel.md) で自宅 k3s クラスタ上のコンテナ運用に置き換えた（この ADR は `superseded by ADR-0008`）。アプリ内の認証だけで非公開にする方針、`noindex`、認証を外した環境を作らない方針は ADR-0008 でも引き継ぐ。本文の Vercel を前提とした記述（Deployment Protection、サーバーレスの制限、プレビュー環境など）は当時の判断として残す
