# 画面実装ルール

画面（`page.tsx` / `_componets/` の画面コンポーネント、モバイルの `presentation/pages/`）を実装・修正するときのルール。
`frontend.md` / `mobile.md` を補完する。食い違う場合は本ファイルを優先する。

## 🔴 Must: 画面コンポーネントに Tailwind のクラスを書かない

画面コンポーネントは **「何を表示するか」を組み立てるだけ**にする。見た目（Tailwind クラス）は部品側に閉じ込める。

- `page.tsx` と `app/**/_componets/` 配下の画面コンポーネントの JSX に `className="..."` で Tailwind クラスを直接書かない
- 見た目が必要なときは、次のいずれかの部品を使う（優先順）
  1. `components/ui/` の shadcn/ui プリミティブ（`Button`, `Card`, `Input` など）
  2. `components/common/` の汎用コンポーネント
  3. `components/features/<domain>/` のドメイン固有コンポーネント
  4. 上記に無ければ **部品を新設する**（画面側にクラスを書いて済ませない）
- バリエーション（サイズ・色・状態）は部品の `props`（`variant`, `size` など。`cva` で定義）で切り替える。画面から `className` を渡して上書きしない
- レイアウト用途（余白・並び）も同様。必要なら `components/common/` に `Stack` などのレイアウト部品を用意し、画面からはそれを使う
- Tailwind クラスを書いてよいのは `components/` 配下（部品の実装）と `globals.css` のみ

```tsx
// 誤: 画面コンポーネントに Tailwind クラスを直書きする
export default function TravelsClient() {
  return (
    <div className="flex flex-col gap-4 p-4">
      <h1 className="text-2xl font-bold text-main-body">旅行一覧</h1>
      <button className="h-10.5 rounded-full bg-primary px-4">新規作成</button>
    </div>
  )
}

// 正: 部品を組み合わせるだけ。見た目は部品側が持つ
export default function TravelsClient() {
  return (
    <PageSection>
      <PageTitle>旅行一覧</PageTitle>
      <StartButton />
    </PageSection>
  )
}
```

### 例外

- 既存の部品が `className` を受け取る設計で、**部品の内部で** `cn()` を使って合成する場合（部品の実装であり、画面コードではない）
- 上記以外で例外が必要な場合は、PR の説明に理由を書いてレビューで合意を取る

### レビュー時のチェック

```bash
# 画面コンポーネントに className が残っていないか
grep -rn "className=" frontend/src/app
```

新規・変更した画面ファイルで該当が出たら部品化する。

## デザインの正本（Pencil）

- 画面デザインの正本は `docs/design/design.pen`。実装対象の画面が `design.pen` に無い場合は、**コードを書く前に** `/pencil-design` スキルでデザインを起こす。デザインなしで画面を実装しない
- **デザインと実装が食い違ったら Pencil デザインを優先**し、コード側をデザインに合わせる（「実装が先にあるから」でデザインを実装に合わせない）
- `.pen` ファイルは Pencil MCP ツール経由でのみ読み書きする（`Read` / `grep` 禁止）
- デザイントークンの正は `DESIGN.md`。値を変えるときは Pencil → `DESIGN.md` の順で反映する

## ロジックを画面に書かない

画面に置いてよいのは **表示と入力の受け渡しだけ**。分岐条件・判定・変換・集計は画面から出す。

- 判定・変換ロジックは純粋関数（`lib/` や `hooks/`）に切り出して Vitest でテストする。画面は結果を使うだけにする
- 画面のスナップショット／コンポーネントテストは「見た目と配線」の確認であり、ロジックの正しさの担保にはならない
- フォームのバリデーションは Zod スキーマ（`lib/validations/`）に置く。画面に `if` で書かない

```tsx
// 誤: 画面の中で判定する（テストされない）
if (travel.endDate < new Date() && !travel.isPublic) { ... }

// 正: 純粋関数に出してテストし、画面は結果を使う
// lib/travel.ts
export function canPublish(travel: Travel, now: Date): boolean { ... }
```

## データフェッチ

- 画面からのデータ取得・更新は orval 生成の TanStack Query フック経由のみ
- `useState` + `useEffect` で自前フェッチしない。`axios` / `fetch` を画面から直接呼ばない
- 読み込み中・エラー・空状態を必ず実装する（`isLoading` → `components/common/skeleton/`、エラー、データ 0 件）

## 値のハードコード禁止

- 色・余白・フォントサイズ・角丸・影を任意値で書かない（`bg-[#3b82f6]`, `p-[13px]` など）。`DESIGN.md` のトークン（`globals.css` の `@theme`）経由のセマンティッククラスを使う
- ユーザーに見せる文言を画面内に散らさない。繰り返し使うもの・制約に関わるもの（エラーメッセージ等）は定数に集約する
- モバイル（Flutter）も同様に、色・余白・フォントは `AppCupertinoTheme`（`core/theme/`）のトークン経由で参照し、`Color(0xFF...)` や数値の直書きをしない

## コンポーネント設計

- 1 ファイル = 1 コンポーネント。画面は `app/**/_componets/`、再利用部品は `components/` に置く
- `'use client'` は必要最小限のスコープに留める。`page.tsx` は Server Component のまま
- 入力中の state を不必要に親へ持ち上げない（再レンダリング対策）。長い一覧は全件を一度に描画しない
- Storybook がある部品（`*.stories.tsx`）は、新設・変更時にストーリーも更新する

## アクセシビリティ

- インタラクティブ要素のタップ／クリック領域は十分な大きさを確保する（モバイルは 44×44pt 以上）
- 画像には `alt`、アイコンのみのボタンには `aria-label` を付ける
- OS／ブラウザの文字サイズ設定でレイアウトが破綻しないこと
- 破壊的操作（削除・上書き）には確認を挟む

## 禁止事項 🚫

- 画面コンポーネントへの Tailwind クラスの直書き（**Must**）
- デザイン（`design.pen`）の無い画面の実装
- 画面へのビジネスロジックの記述
- 画面からの直接フェッチ
- 色・余白・フォントサイズのハードコード
