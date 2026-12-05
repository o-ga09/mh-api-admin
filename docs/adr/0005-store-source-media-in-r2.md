---
status: "accepted"
date: 2026-12-03
decision-makers: o-ga09
---

# 抽出元の画像・動画は Cloudflare R2 に保管する

## Context and Problem Statement

抽出に使うゲームの画像・動画（元素材）は、抽出結果の根拠として残したい。サイズが大きく、DB には置けない。どこに保管するか。

## Decision Drivers

* 大きなファイルを安価に保管したい
* 外向き転送（egress）の費用を抑えたい
* 元素材を公開せず、オーナーだけが見られること
* Vercel から扱いやすいこと

## Considered Options

* Cloudflare R2
* Google Cloud Storage
* Vercel Blob

## Decision Outcome

Chosen option: "Cloudflare R2", because S3 互換 API で扱え、外向き転送の料金がかからず、動画のような大きなファイルの保管に向くから。

- 元素材は非公開バケットに置き、閲覧は署名付き URL で行う
- DB には R2 のオブジェクトキーを保持し、抽出ジョブと元素材を結び付ける
- バケットは非公開のもの1つ（`mh-api-admin-media`）とし、素材種別（画像・動画など）ごとにディレクトリ（プレフィックス）を分ける。配信は署名付き URL のみ（オーナー承認 2026-12-03）
- 既存の MH-API の画像（`image_url`）の保存先とは別に扱い、管理画面で扱う画像を `image_url` に反映する場合の URL の決め方は実装時に決める

### Consequences

* Good, because egress が無料で、大きな動画でも費用が読みやすい
* Good, because S3 互換のため、標準の SDK を使える
* Bad, because Google Cloud（Vertex AI）とは別のクラウドで、抽出時に R2 から取得して Vertex AI へ渡す経路が必要になる
* Bad, because ゲームの素材は著作物。非公開の維持と、署名付き URL の期限管理が必要

### Confirmation

バケットが公開設定でないこと、署名なしの URL で取得できないことを確認する。

## Pros and Cons of the Options

### Cloudflare R2

* Good, because 費用と互換性の面で有利
* Bad, because GCP と別基盤

### Google Cloud Storage

* Good, because Vertex AI と同じ GCP で、`gs://` で直接渡せる
* Bad, because egress の費用がかかり、オーナーの方針（R2）と異なる

### Vercel Blob

* Good, because Vercel と統合されている
* Bad, because 大きな動画の保管と費用の面で不利。オーナーの方針（R2）と異なる

## More Information

- [02-spec.md](../02-spec.md) §4 抽出フロー
- 2026-12-05: Vercel から扱いやすいこと（Decision Drivers）と Vercel Blob との比較は、[ADR-0008](0008-run-on-k3s-instead-of-vercel.md) で Vercel をやめた後も、R2 を選ぶ判断には影響しない。R2 の接続は `R2_ACCOUNT_ID` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` / `R2_BUCKET` で、本番では SealedSecret から注入する。ブラウザから署名付き URL へ PUT するための CORS 設定は要確認（[03-pre-implementation-checklist.md](../03-pre-implementation-checklist.md)）
