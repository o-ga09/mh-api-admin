---
name: code-review
description: >
  コードレビューを行うスキル。変更内容を🛑（必須修正）🟡（推奨修正）🟢（提案）の3レベルで評価し、
  問題がなければLGTMバッジを付与してGitHubでApproveする。
  「レビューして」「このPRをレビューして」「コードレビューをお願い」「変更を確認して」
  「PRをチェックして」「差分を見て」と言われたときに必ずこのスキルを使用すること。
  Goバックエンド・Next.jsフロントエンド・Flutterモバイルのレビューに対応。プロジェクトの .claude/rules/ を基準にする。
  GitHubのPR番号が与えられた場合はそのPRを、なければ現在のブランチの差分をレビューする。
---

# コードレビュースキル

変更内容を3段階のレベルで評価し、結果をレポート出力する。問題がなければLGTMとしてApproveする。

---

## レビューレベル定義

| レベル | 意味 | 対応方針 |
|---|---|---|
| 🛑 MUST | 必ず修正が必要。マージ不可。 | バグ・セキュリティ脆弱性・仕様違反・ビルド/テスト破壊・データ破損リスク |
| 🟡 SHOULD | 修正を強く推奨。マージは可能だが対応を期待。 | パフォーマンス問題・保守性低下・エラーハンドリング漏れ・ベストプラクティス違反 |
| 🟢 NIT | 提案・好みの問題。対応は任意。 | 命名改善・コメント追加・スタイル統一・リファクタリング提案 |

🛑 が1件でもある場合は LGTM/Approve しない。
🟡 のみの場合は、内容の重大度をユーザーに伝えた上で Approve するか確認する。

---

## Step 1: レビュー対象の取得

### PR番号が指定された場合

**GitHub MCP が使える場合（推奨）:**
```
mcp_github_get_pull_request(owner="<owner>", repo="<repo>", pull_number=<番号>)
mcp_github_list_pull_request_files(owner="<owner>", repo="<repo>", pull_number=<番号>)
```

**`gh` コマンドを使う場合:**
```bash
gh pr view <番号> --json title,body,files,commits
gh pr diff <番号>
```

### 現在のブランチの変更を対象にする場合

```bash
git diff main...HEAD --name-only   # 変更ファイル一覧
git diff main...HEAD               # 変更の詳細
git log main...HEAD --oneline      # コミット履歴
```

---

## Step 2: レビュー観点

### 全言語共通

- [ ] **セキュリティ**: SQLインジェクション・XSS・機密情報のハードコード・認証/認可漏れ
- [ ] **エラーハンドリング**: エラーが握りつぶされていないか・適切なエラーメッセージか
- [ ] **テスト**: 変更に対応したテストが存在するか・テストが意味のある検証をしているか
- [ ] **仕様準拠**: PRの説明・Issueの要件を満たしているか
- [ ] **破壊的変更**: API仕様の変更・DBスキーマ変更が適切にドキュメント化されているか

### Golangバックエンド固有

- [ ] **エラー処理**（`.claude/rules/error-handling.md`）: `err != nil` の確認漏れ・`pkg/errors` の `Wrap` / `Make*Error` を使っているか（`fmt.Errorf` / `errors.New` の直接使用は指摘）
- [ ] **nil安全性**: nilポインタデリファレンスのリスク
- [ ] **goroutineリーク**: `context` のキャンセル伝播・`sync.WaitGroup` の適切な使用
- [ ] **リソース解放**: `defer f.Close()` などのリソース解放漏れ
- [ ] **コンテキスト伝播**（`context-propagation.md`）: ctx が第一引数か・`context.Background()` / `TODO()` を途中で作っていないか
- [ ] **ロギング**: 適切なログレベルと情報が記録されているか
- [ ] **データベース / トランザクション**（`transaction.md`）: N+1・複数テーブル書き込みが `RunInTx` で囲まれ `txCtx` を使っているか・バリデーションがトランザクション外か
- [ ] **アーキテクチャ**（`architecture.md` / `package-structure.md`）: 依存方向（domain が外側を import しない）・メソッド内の nil ガード禁止・インターフェースは domain 層
- [ ] **テスト**（`testing.md`）: `moq` 生成モックのみ・`t.Context()`・`time.Sleep` 禁止
- [ ] **API スキーマ**: `docs/api/document.yaml` 変更時にフロントの `pnpm tanstack-generate` / モバイルの `make generate` が反映されているか
- [ ] **命名規則**: Go の命名規則（exported/unexported の使い分け）
- [ ] **`go vet` / `staticcheck`**: 静的解析で検出できる問題

### Next.jsフロントエンド固有（`.claude/rules/frontend.md`）

- [ ] `page.tsx` は Server Component・`use client` は最小スコープ
- [ ] データ取得は orval 生成フック（`axios` 直接 import 禁止）・`src/lib/api/api.ts` の手動編集なし
- [ ] shadcn/ui（`components/ui/`）を直接改変していない・任意値の Tailwind クラス（`bg-[#...]`）を使っていない

#### 共通のReact観点

- [ ] **型安全性**: TypeScript の型定義が適切か・`any` の不用意な使用
- [ ] **再レンダリング**: 不必要な再レンダリングが発生しないか（`useMemo`/`useCallback` の適切な使用）
- [ ] **useEffect の依存配列**: 依存配列の漏れ・無限ループのリスク
- [ ] **アクセシビリティ**: `alt` 属性・`aria-*` 属性・キーボード操作対応
- [ ] **エラーバウンダリ**: 非同期エラーの適切なハンドリング
- [ ] **XSS対策**: `dangerouslySetInnerHTML` の不用意な使用
- [ ] **パフォーマンス**: 重い処理が render 内に直接書かれていないか
- [ ] **コンポーネント設計**: 単一責任・適切な粒度
- [ ] **API呼び出し**: ローディング・エラー・成功状態の適切なハンドリング

---

## Step 3: レビュー結果の出力

以下の形式でレビュー結果を出力する。

```markdown
## コードレビュー結果

**対象**: <PRタイトルまたはブランチ名>
**レビュー日時**: <日時>

---

### サマリー

| レベル | 件数 |
|---|---|
| 🛑 MUST | N件 |
| 🟡 SHOULD | N件 |
| 🟢 NIT | N件 |

---

### 指摘事項

#### 🛑 MUST（必須修正）

**[ファイル名:行番号]** 指摘内容

> ```go
> // 問題のあるコード
> ```

修正案: <具体的な修正方法>

---

#### 🟡 SHOULD（推奨修正）

**[ファイル名:行番号]** 指摘内容

修正案: <具体的な修正方法>

---

#### 🟢 NIT（提案）

**[ファイル名:行番号]** 提案内容

---

### 総評

<変更全体についての所感。良い点も積極的に記載する。>
```

---

## Step 4: 問題がない場合のLGTM

🛑 が0件の場合、以下のLGTMメッセージを出力する。

```markdown
---

![LGTM](https://img.shields.io/badge/review-LGTM%20%E2%9C%85-brightgreen)

コードレビューの結果、問題は見当たりません。マージ可能です。
```

🛑 が0件かつ🟡 が0件の場合は即座にApproveを実行する。
🟡 のみある場合はユーザーに確認を取ってからApproveを検討する。

---

## Step 5: GitHubでApprove

### GitHub MCP が使える場合（推奨）

```
mcp_github_create_pull_request_review(
  owner="<owner>",
  repo="<repo>",
  pull_number=<番号>,
  event="APPROVE",
  body="LGTM ✅\n\n変更内容を確認しました。問題ありません。"
)
```

### `gh` コマンドを使う場合

```bash
gh pr review <番号> --approve --body "LGTM ✅

変更内容を確認しました。問題ありません。"
```

---

### Flutterモバイル固有（`.claude/rules/mobile.md`）

- [ ] Provider は UseCase をコンストラクタで受け取る（リポジトリ直持ち禁止）・Provider が `BuildContext` を保持しない
- [ ] `lib/core/api/generated/` を手動編集していない
- [ ] iOS は Cupertino 準拠・タッチターゲット 44pt 以上（`DESIGN.md` §13）

---

## レビュー観点の補足

### 良い点も明記する

問題点だけでなく、優れた実装や工夫されている点も積極的に記載する。
これによりレビュイーがどの方向性が良かったかを学べる。

### 指摘は具体的に

「命名が良くない」ではなく「`data` より `userList` の方が意図が明確になります」のように具体的に書く。
修正案が明確でないと対応コストが上がるため、可能な限りコードスニペットを添える。

### コンテキストを考慮する

そのコードが存在する背景（技術的制約・期限・実験的な変更）を考慮する。
完璧主義よりも「このPRの目的を達成しているか」を優先する。
