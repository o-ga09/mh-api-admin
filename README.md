# mh-api-admin

MH-API 管理画面（個人用）。設計は [docs/](docs/README.md) を参照。

> 現状はデザイン・UI の実装のみ。データはすべて固定のモックで、DB・認証・R2・Vertex AI・k8s には接続しない。

## 開発

```sh
npm install
npm run dev          # http://localhost:3000
npm run lint
npm run build
node scripts/check-contrast.mjs        # 3 パレット × ライト/ダークの文字コントラスト(WCAG AA 4.5:1)を検証
node scripts/screenshots.mjs           # dev サーバー(-p 3100)を起動した状態で docs/screenshots/ に出力
```

画面確認用に、各一覧・ダッシュボード・ヘルス等は `?state=loading|empty|error` で読み込み中・空・エラーの見た目を確認できる（モック専用。`lib/data/mock-state.ts` ごと実 API 差し替え時に削除）。

## 構成

| パス | 内容 |
|---|---|
| `styles/tokens/*.css`, `styles/styles.css` | デザインシステム（TaviNikkiy）のトークン。`colors.css` のみ管理画面用の配色に差し替え |
| `app/(admin)/…` | サイドメニュー付きの各画面。`app/login` はシェルなし |
| `components/ui` | 共通コンポーネント（Button / Badge / Status / Card / Form / Table / Tabs / Dialog / FileDropzone など） |
| `components/layout` | アプリシェル、サイドメニュー、配色・テーマ切替 |
| `lib/data` | **データ取得の唯一の入口**。いまはモック。Go + GORM の API に差し替えるときはここだけを変える |

## 配色（トークンの差し替えのみで切替）

`<html data-palette="a|b|c" data-theme="light|dark">` で切り替える。選択はサイドメニュー下部の UI から行い、`localStorage` に保存する（初期値は A、テーマは OS 設定）。

- A: ニュートラル + ブルー（既定） / B: ニュートラル + ティール〜グリーン / C: グラファイト + アンバー
- 色は必ず `styles/tokens/colors.css` の CSS 変数経由で参照する（コンポーネントに色の直値を書かない）
- ステータス色（正常=緑 / 警告=アンバー / 異常=赤 / 情報=青）はパレット共通。色だけに頼らず、アイコンとラベルを併記する
