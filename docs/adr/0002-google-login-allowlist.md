---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
---

# Google ログインとオーナー本人のみの許可リストで認証する

## Context and Problem Statement

管理画面は本番 DB に直結し、利用者はオーナー1人だけ。パスワードを自前で持たず、確実にオーナー本人だけを通す認証をどう作るか。

## Decision Drivers

* パスワードの保管・再設定など、守るべき攻撃面を持ちたくない
* 本人以外は、Google アカウントを持っていても通さない
* 実装と運用が単純であること

## Considered Options

* Google ログイン（OAuth / OIDC）＋許可リスト
* Google ログインのみ（許可リストなし）
* メール・パスワード認証
* Vercel などホスティング側の保護機能のみ

## Decision Outcome

Chosen option: "Google ログイン＋許可リスト", because パスワードを持たずに済み、許可リストで本人以外を確実に拒否できるから。

- Google でサインインした後、サーバー側でアカウント（メールアドレス、または Google の `sub`）を許可リストと照合する
- 一致しない場合はセッションを作らず、ログイン画面で拒否を表示する
- 許可リストは環境変数にメールアドレスで持たせる。アカウントの識別（照合キー）には Google の `sub` を使う（オーナー承認 2026-12-03）。ログイン時にはメールアドレスが許可リストにあり、かつ `email_verified` が真であることを確認したうえで、初回に `sub` を紐づけて以後は `sub` で照合する方式を実装時に詰める
- 認証は Google ログイン + 許可リストのみとする。Vercel の保護機能などは併用しない（ADR-0001）
- 認証ライブラリ（Auth.js など）は実装時に選ぶ

### Consequences

* Good, because パスワード関連の攻撃面がない
* Good, because Google 側の 2 段階認証をそのまま使える
* Bad, because Google アカウントを失う・凍結されると管理画面に入れない（復旧手順が要る）
* Bad, because 許可リストの更新が必要になる場面（アカウント変更）で、環境変数なら再デプロイが要る

### Confirmation

許可リスト外のアカウントでログインしたとき、セッションが作られず、全ルート・Server Action が拒否されることをテストで確認する。

## Pros and Cons of the Options

### Google ログイン＋許可リスト

* Good, because 本人のみを確実に通せる
* Bad, because Google に依存する

### Google ログインのみ

* Good, because 実装が最小
* Bad, because 任意の Google アカウントが通り、本番 DB が危険

### メール・パスワード認証

* Good, because Google に依存しない
* Bad, because パスワードの保管・漏えい・再設定の攻撃面を持つ

### ホスティング側の保護機能のみ

* Good, because アプリの実装が要らない
* Bad, because プランに依存し、アプリ側で本人確認ができない。多層防御として補助に使う程度

## More Information

- [ADR-0001](0001-nextjs-16-5-on-vercel-private.md)
- 2026-12-05: 実装は Auth.js（`auth.ts`）。ホスティングは Vercel から自宅 k3s クラスタに変わった（[ADR-0008](0008-run-on-k3s-instead-of-vercel.md)）。本文の「Vercel の保護機能などは併用しない」は、保護機能そのものがなくなったため該当しない。認証は Google ログイン + 許可リストのみという判断は同じ。リバースプロキシの背後のため `AUTH_TRUST_HOST=true`、`AUTH_URL=https://admin.mh-api.com` を設定している
