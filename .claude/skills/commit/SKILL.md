---
name: commit
description: >
  変更内容を分析してConventional Commitsの規約に従ったコミットメッセージを自動生成し、コミットするスキル。
  「コミットして」「変更をコミットして」「commitして」「コミットメッセージを作って」「変更を保存して」
  「ステージングしてコミット」「git commitして」と言われたときに必ずこのスキルを使用すること。
  feat/fix/chore/refactor/test/docs/perf/style/ci のプレフィックスを自動判定する。
  Go 管理 API・Next.js 管理画面に対応。
---

# コミットスキル

変更内容を分析してConventional Commitsの規約に従ったコミットを行うワークフロー。

## 絶対ルール（違反したコミットは作らない）

1. **Conventional Commits形式は必須。** subject行は必ず `<type>(<scope>): <説明>` または `<type>: <説明>` の形式にする。type は Step 2 の表にある9種（feat/fix/refactor/test/docs/chore/perf/style/ci）のみ。それ以外のtypeや形式外のメッセージ（例: `更新`, `WIP`, `Update README`）でのコミットは禁止。
2. **Co-Authored-By トレーラーは必須。** 最終行に `Co-Authored-By: Claude <noreply@anthropic.com>` を必ず入れる。セッションのシステムリマインダーが具体的なモデル名入りのトレーラーを指定している場合は、そちらを優先する。
3. ユーザーから形式外のメッセージを直接指定された場合は、そのままコミットせず、規約に沿った形に直した案を提示して確認する。

コミット実行前に、作成したメッセージが上記1・2を満たしているかセルフチェックすること。満たしていなければコミットせずメッセージを直す。

---

## Step 1: 変更内容の確認

```bash
# 現在の状態を確認
git status

# ステージ済みとステージ前の変更を確認
git diff          # 未ステージの変更
git diff --cached # ステージ済みの変更
```

未ステージのファイルがあっても確認不要。そのまま全変更をステージして進む。

ただし、以下のように**明らかに不自然な差分の組み合わせ**がある場合はコミット前にユーザーへ確認する:
- Go の変更に `package.json` / `package-lock.json` が混入
- フロントエンドの変更に `.go` ファイルが混入
- ブランチが `main` のまま（先に `<type>/<description>` ブランチを切る）
- `.env` や秘密鍵など機密情報が含まれている

それ以外は確認なしで進める。

---

## Step 2: type の判定

変更内容を見て最も適切な type を選ぶ。複数の変更が混在する場合は主たる変更の type を使い、詳細は本文に記載する。

| type | 使いどころ | 例 |
|---|---|---|
| `feat` | 新機能・新しいAPIエンドポイント・新コンポーネント | ログイン機能を追加 |
| `fix` | バグ修正・誤ったロジックの修正 | nil参照パニックを修正 |
| `refactor` | 動作を変えずにコードを改善 | Serviceレイヤの責務を分割 |
| `test` | テスト追加・修正（プロダクションコードの変更なし） | ユーザー取得のテストを追加 |
| `docs` | READMEやコメントのみの変更 | APIドキュメントを更新 |
| `chore` | 依存関係更新・ビルド設定・自動生成ファイル | go.mod の依存を更新 |
| `perf` | パフォーマンス改善（N+1解消・クエリ最適化など） | N+1クエリを解消 |
| `style` | フォーマット・インデント（動作変更なし） | gofmt/Prettier適用 |
| `ci` | GitHub Actions・Dockerfileなどのみ変更 | CIのGoバージョンを更新 |

---

## Step 3: scope の判定

変更のスコープを括弧内に記載する。省略も可能だが、モノレポや変更範囲が明確なときは記載する。

**Go の例:**
- `(api)` — HTTP ハンドラ・ルーティング（`internal/httpapi`, `internal/handler`）
- `(service)` — 業務ロジック（`internal/service`）
- `(repository)` — データアクセス（`internal/repository`）
- `(model)` — 型・項目定義・検証
- `(middleware)` — 認証・署名検証
- `(staging)` / `(media)` / `(audit)` — ステージング・R2 素材・監査ログ

**Next.js・その他の例:**
- `(ui)` — `components/ui` の共通部品
- `(views)` — `components/views` の画面本体
- `(lib)` — `lib/` のクライアント・クエリ・ドメイン
- `(docs)` / `(claude)` — ドキュメント・`.claude/` 設定
- `(ci)` / `(infra)` — GitHub Actions・Dockerfile・k3s 関連

---

## Step 4: コミットメッセージの作成

**フォーマット:**
```
<type>(<scope>): <subject>

[body（任意）]

[footer（任意）]
```

**subject のルール:**
- 50文字以内
- 動詞の原形で始める（英語の場合: add, fix, update, remove など）
- 日本語（直近のコミットは `ci: infra へ PR を作らず main に直接 push する (#27)` のように日本語）
- 末尾にピリオドをつけない

**body のルール（任意）:**
- なぜこの変更が必要か、何を変えたかの補足
- 72文字で折り返す

**footer:**
- Co-Author（**必須**）: 必ず最終行に以下のトレーラーを入れる。他のfooterがある場合はその後ろに置く。

  ```
  Co-Authored-By: Claude <noreply@anthropic.com>
  ```

- Issue参照（任意）: `Closes #123`
- 破壊的変更（任意）: `BREAKING CHANGE: <説明>`

**コミットメッセージの例:**

```
feat(api): add user authentication endpoint

JWTを用いたログイン・ログアウトのエンドポイントを追加。
ミドルウェアで認証チェックを行い、未認証時は401を返す。

Closes #42

Co-Authored-By: Claude <noreply@anthropic.com>
```

```
fix(repository): prevent nil pointer panic on empty result

DBが0件を返す場合にnil参照パニックが発生していたため、
空スライスを返すように修正。

Co-Authored-By: Claude <noreply@anthropic.com>
```

```
feat(ui): add user profile page

ユーザーのプロフィール情報を表示するページコンポーネントを追加。
アバター画像・名前・自己紹介文を表示する。

Co-Authored-By: Claude <noreply@anthropic.com>
```

---

## Step 5: ステージングとコミットの実行

```bash
# 特定ファイルをステージ（推奨）
git add <file1> <file2> ...

# または全変更をステージ（機密情報がないことを確認してから）
git add -A

# コミット（Co-Authored-By トレーラーは必ず最終行に含める）
git commit -m "$(cat <<'EOF'
<type>(<scope>): <subject>

<body（任意）>

<footer（任意）>

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

コミット直前に以下を確認する（満たさない場合はコミットしない）:

- [ ] subject行が `<type>(<scope>): <説明>` または `<type>: <説明>` 形式（正規表現: `^(feat|fix|refactor|test|docs|chore|perf|style|ci)(\([a-z0-9-]+\))?: .+`）
- [ ] 最終行が `Co-Authored-By: Claude <noreply@anthropic.com>`

コミット後に `git log -1 --format='%s%n%n%b'` で subject の形式と Co-Authored-By トレーラーが記録されているか確認する。漏れていた場合は `git commit --amend` で修正する。

---

## 複数の変更が混在する場合

意味的に異なる変更（例: バグ修正 + 新機能）が混在している場合は、ユーザーに分割コミットを提案する。

```bash
# 特定ファイルのみステージして個別にコミット（各コミットにもCo-Authored-Byを入れる）
git add internal/handler/user.go
git commit -m "$(cat <<'EOF'
fix(api): handle empty user list correctly

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"

git add internal/service/payment.go
git commit -m "$(cat <<'EOF'
feat(service): add payment calculation logic

Co-Authored-By: Claude <noreply@anthropic.com>
EOF
)"
```

分割するかどうかの最終判断はユーザーに委ねる。
