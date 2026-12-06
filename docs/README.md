# ドキュメント（docs/）

MH-API Admin（MH-API のオーナー専用管理画面）のドキュメントの置き場所と索引。配置は TaviNikkiy の docs に合わせ、種類ごとに1か所へまとめる。設計判断は ADR（MADR 4.0）に残す。

> 状態: **ドラフト**（実装は進行中。本番は自宅 k3s クラスタ上のコンテナで動かす。[ADR-0008](adr/0008-run-on-k3s-instead-of-vercel.md)）。決定済みの論点は [99-open-questions.md](99-open-questions.md)（未解決なし）、実装前に確認する事実は [03-pre-implementation-checklist.md](03-pre-implementation-checklist.md) にある。

## 構成

```
docs/
├── README.md              このファイル（索引）
├── 01-requirements.md     要求・要件（背景、目的、ユーザー、機能要件、非機能要件、スコープ外）
├── 02-spec.md             仕様たたき台（画面一覧、データフロー、抽出フロー、ヘルス項目）
├── 03-pre-implementation-checklist.md  実装前に確認する事実のチェックリスト
├── 04-migrations.md       マイグレーション（本番のテーブルは MH-API の PR で管理。テストは AutoMigrate、GRANT）
├── 06-mhdb-import.md      MHDB Wilds の抽出データの CSV 化（`cmd/mhdb-import`。権利、使い方、CSV の形式、ID の付け方）
├── 07-csv-import.md       CSV 取り込み（CSV の形式、既存行の扱い、取り込み・承認の順序、一括承認）
├── 99-open-questions.md   未解決事項（現在なし）と解決済みの一覧
├── api/                   管理画面 API の仕様（openapi.yaml）と実装の構成（README.md）
├── screenshots/          画面のスクリーンショット（`node scripts/screenshots.mjs` で生成）
└── adr/                   設計判断の記録（MADR 4.0。0001 は 0008 に、0007 は 0009 に置き換えられた）
    ├── README.md          一覧と書き方
    └── NNNN-*.md
```

## 読む順番

1. [01-requirements.md](01-requirements.md): 何を・なぜ作るか
2. [02-spec.md](02-spec.md): どう動くか（たたき台）
3. [adr/](adr/README.md): なぜそう決めたか
4. [03-pre-implementation-checklist.md](03-pre-implementation-checklist.md): 実装前に確認すること
5. [04-migrations.md](04-migrations.md): マイグレーション
6. [06-mhdb-import.md](06-mhdb-import.md): MHDB Wilds データの CSV 化
7. [07-csv-import.md](07-csv-import.md): CSV 取り込み（形式、既存行の扱い、一括承認）
8. [99-open-questions.md](99-open-questions.md): 解決済みの論点の一覧（未解決なし）

## 関連リンク

- 管理画面 API ドキュメント（OpenAPI）: https://o-ga09.github.io/mh-api-admin/
- MH-API 本体: https://github.com/o-ga09/MH-API
- API エンドポイント: https://api.mh-api.com/v1/
- LP: https://mh-api.com/
