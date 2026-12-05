# 画面実装ルール

画面（`app/(admin)/**/page.tsx`、`components/views/*`）を実装・修正するときのルール。`frontend.md` を補完する。

## 🔴 Must: `page.tsx` に className / style を書かない

- `page.tsx`（と `loading.tsx` / `error.tsx`）には `className` も `style` も書かない
- 余白・並び・補助的な文字色は `components/ui/Layout` の `Stack` / `Cluster` / `Grid` / `Text` を使う
- 画面固有の見た目は `components/` の部品に切り出し、その **CSS Module（`*.module.css`）** に書く。**Tailwind は使わない**
- 色・余白・角丸などは `styles/tokens/*.css` の CSS 変数（`--color-*` / `--space-*` / `--text-*` / `--radius-*`）で指定し、直値を書かない。色は特に `colors.css` 経由（ライト / ダーク両対応）
- ステータス色（正常 / 警告 / 異常）は色だけに頼らず、アイコンとラベルを併記する

```bash
# 確認
grep -rn "className=\|style=" app --include=page.tsx --include=loading.tsx --include=error.tsx
```

## ロジックを画面に書かない

- 画面に置くのは表示と入力の受け渡しだけ。判定・変換・集計は `lib/` の純粋関数に出して `node --test` でテストする
- フォームの検証は `lib/domain/form.ts`（zod）に置く

## データフェッチ

- 取得・更新は `lib/queries/*` のフック経由のみ。`useState` + `useEffect` の自前フェッチ、画面からの `fetch` 直接呼びはしない
- 読み込み中（`components/ui/LoadingState`）・エラー（`ApiErrorState`）・空状態を必ず実装する
- API 未接続の項目（`lib/placeholder`）は、画面に「未接続」と明示する

## コンポーネント設計

- 1 ファイル = 1 コンポーネント。共通部品は `components/ui`、画面本体は `components/views`
- 入力中の state を不必要に親へ持ち上げない。長い一覧は全件を一度に描画せずページングする

## アクセシビリティ

- クリック領域は十分な大きさを確保する。画像には `alt`、アイコンのみのボタンには `aria-label`
- 破壊的操作（削除・却下・本番反映）には確認を挟む
- 配色を変えたら `node scripts/check-contrast.mjs`（WCAG AA 4.5:1）で確認する

## 禁止事項 🚫

- `page.tsx` への `className` / `style` の直書き（**Must**）
- Tailwind の使用
- 画面へのビジネスロジックの記述・画面からの直接フェッチ
- 色・余白・フォントサイズのハードコード
