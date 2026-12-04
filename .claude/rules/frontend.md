# フロントエンドルール

> 画面（`page.tsx` / `_componets/`）の実装ルールは `screen-implementation.md` を参照。**画面コンポーネントに Tailwind クラスを直書きしない（Must）。**

## アーキテクチャ

Next.js App Router (React 19) + TanStack Query + Tailwind CSS。

```
src/
├── app/
│   ├── (authorized)/   認証必須ルート（Server Component が page.tsx、Client Component を _componets/ に置く）
│   └── (static)/       公開ページ
├── components/
│   ├── ui/             shadcn/ui ベースのプリミティブ（button, card, dialog など）
│   ├── common/         汎用コンポーネント（card, modal, skeleton など）
│   └── features/       ドメイン固有コンポーネント（travel, cost, user など）
├── context/            React Context（AuthContext）
├── hooks/              カスタムフック
├── lib/
│   ├── api/            orval 生成クライアント（api.ts）+ custom-instance.ts
│   └── validations/    Zod スキーマ（ドメインごとにファイル分割）
└── providers/          QueryProvider, AxiosProvider など
```

## コンポーネント設計

- `page.tsx` は async Server Component にする。データフェッチやロジックは `_componets/` の Client Component に委譲する
- `'use client'` は必要最小限のスコープに留める
- UI の基本部品は `components/ui/` の shadcn/ui コンポーネントを使う。独自スタイルを直接当てない

```tsx
// page.tsx (Server Component)
export default async function Page() {
  return <TravelsClient />
}

// _componets/travelsClient.tsx (Client Component)
'use client'
export default function TravelsClient() {
  const { data, isLoading } = useGetTravels()
  ...
}
```

## データフェッチ

- API クライアントは `src/lib/api/api.ts`（`docs/api/document.yaml` から `orval` で生成）を使う
- データフェッチ・ミューテーションは orval が生成した TanStack Query フックを使う
- `axios` を直接 import してリクエストを送らない

```tsx
// 正: orval 生成フックを使う
const { data, isLoading } = useGetTravels()
const { mutateAsync: createTravel } = useCreateTravel()

// 誤: axios を直接使う
const res = await axios.get('/api/travels')
```

## バリデーション

- フォームバリデーションは Zod スキーマ + React Hook Form (`@hookform/resolvers/zod`)
- スキーマは `src/lib/validations/` にドメインごとのファイルで定義する

## 認証

- 認証状態は `useAuth()` (`src/context/authContext.tsx`) で取得する
- ルートガードは `src/proxy.ts` で一元管理する。個々のページで `if (!user) redirect(...)` を書かない
- `(authorized)/` 配下のルートはミドルウェアが認証チェック済み

## テスト

- テストフレームワーク: Vitest + Testing Library（`happy-dom`）
- テストファイルは `__tests__/` 配下に置く（ディレクトリ構造は `src/` と対応させる）
- コンポーネントテストは `renderWithProviders` ユーティリティ（`__tests__/utils/test-utils.tsx`）でラップする
- 外部モジュール・フックは `vi.mock()` でモックする

```tsx
describe('TravelRecordCard', () => {
  it('タイトルが表示される', async () => {
    const user = userEvent.setup()
    renderWithProviders(<TravelRecordCard {...defaultProps} />)
    expect(screen.getByText('東京旅行')).toBeInTheDocument()
  })
})
```

## 禁止事項

- `docs/api/document.yaml` を変更せずに `src/lib/api/api.ts` を手動編集しない（`pnpm tanstack-generate` で再生成する）
- `components/ui/` の shadcn/ui コンポーネントを直接改変しない。`components/common/` でラップする
