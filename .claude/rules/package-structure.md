# パッケージ分割ルール

## 命名規則

- パッケージ名はディレクトリ名と一致させる（`internal/service/` → `package service`）
- パッケージ名は単数形・小文字・短く
- alias は衝突回避にのみ使う
- 真偽値を返すメソッドは `Can~` で始めない。`Readable()` / `Writable()` のように形容詞や状態で表す。`Is~` / `Has~` は状態の問い合わせに使ってよい

## ディレクトリ

```
internal/         # アプリ本体（役割は architecture.md の表）
├── app/ audit/ config/ db/ handler/ httpapi/ media/ middleware/
├── model/ repository/ service/ staging/ testdb/
app/              # Next.js App Router（(admin) 配下が管理画面、api/proxy が中継、login）
components/       # ui（共通部品）/ layout / views（画面本体）/ providers / auth / ...
lib/              # api（API クライアント・署名・エラー変換）/ queries / domain / auth ほか
styles/           # デザイントークン（tokens/*.css）
mocks/            # MSW ハンドラ
docs/             # 要件・仕様・ADR・OpenAPI
```

## ファイル分割の基準

- 1 ファイルが 300 行を超えたら分割を検討する
- Go は役割ごとに既存パッケージへ足す。新パッケージは「既存に入らない責務」のときだけ作る
- Next.js は 1 ファイル = 1 コンポーネント。共通部品は `components/ui`、画面本体は `components/views`

## 禁止パターン

- `utils/`, `helpers/`, `common/` のような曖昧なパッケージ名は作らない
- 循環 import 禁止
- グローバル変数でインスタンスを共有しない。コンストラクタで依存注入する
- `init()` 関数の使用禁止
