# ドキュメント（docs/）

MH-API Admin（MH-API のオーナー専用管理画面）のドキュメントの置き場所と索引。配置は TaviNikkiy の docs に合わせ、種類ごとに1か所へまとめる。設計判断は ADR（MADR 4.0）に残す。

> 状態: **ドラフト**。決定済みの論点は [99-open-questions.md](99-open-questions.md)（未解決なし）、実装前に確認する事実は [03-pre-implementation-checklist.md](03-pre-implementation-checklist.md) にある。

## 構成

```
docs/
├── README.md              このファイル（索引）
├── 01-requirements.md     要求・要件（背景、目的、ユーザー、機能要件、非機能要件、スコープ外）
├── 02-spec.md             仕様たたき台（画面一覧、データフロー、抽出フロー、ヘルス項目）
├── 03-pre-implementation-checklist.md  実装前に確認する事実のチェックリスト
├── 04-migrations.md       マイグレーションの運用（MH-API 本体との分担、ArgoCD PreSync、GRANT、infra への追加手順）
├── 99-open-questions.md   未解決事項（現在なし）と解決済みの一覧
└── adr/                   設計判断の記録（MADR 4.0）
    ├── README.md          一覧と書き方
    └── NNNN-*.md
```

## 読む順番

1. [01-requirements.md](01-requirements.md): 何を・なぜ作るか
2. [02-spec.md](02-spec.md): どう動くか（たたき台）
3. [adr/](adr/README.md): なぜそう決めたか
4. [03-pre-implementation-checklist.md](03-pre-implementation-checklist.md): 実装前に確認すること
5. [04-migrations.md](04-migrations.md): マイグレーションとデプロイの運用
6. [99-open-questions.md](99-open-questions.md): 解決済みの論点の一覧（未解決なし）

## 関連リンク

- MH-API 本体: https://github.com/o-ga09/MH-API
- API エンドポイント: https://api.mh-api.com/v1/
- LP: https://mh-api.com/
