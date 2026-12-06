# CSV 取り込み

CSV の行を、管理画面から承認待ち（ステージング）へ登録し、承認して本番テーブルへ反映する機能。画面は「CSV 取り込み」（`/import`）。

## 流れ

1. データ種別を選び、CSV ファイルを選んで「承認待ちに登録」。CSV の形式（列・整数・列数）に誤りがあれば、**1 件も登録せず**行番号つきで拒否する
2. 登録した候補は `pending` でステージングに入る（本番は変わらない）。登録ごとに**ジョブ**（`csv-<データ種別>-<日時>`）にまとまる
3. 「このジョブをすべて承認」で、確認ダイアログの後に本番へ反映する。1 件ずつ検証・反映し、通らない候補は `pending` のまま残して一覧に出す。承認待ちの画面（`/staging`）から、1 件ずつ修正・承認・却下もできる

承認待ちの画面は、`/staging?jobId=<ジョブ ID>` でジョブ（CSV 取り込み 1 回分）に絞り込める。一覧の各行のジョブ ID、または取り込み結果の「このジョブの承認待ちを見る」から入る。絞り込み中は、取り込み画面と同じ「このジョブをすべて承認」が使える。ほかの CSV の候補と混ざらない。一覧のヘッダのチェックボックスで、そのページの承認できる候補（検証エラーでないもの）を全選択できる。

手入力の CRUD と違い、CSV は一度に大量の行を入れるため、抽出結果と同じステージング承認を挟む（[ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md)）。

## CSV の形式

- 文字コードは UTF-8（Excel が付ける BOM は読み飛ばす）。区切りはカンマ。セル内のカンマ・引用符・改行は、引用符で囲む（RFC 4180）
- **1 行目はヘッダ**で、項目名（**API 名**。`GET /api/admin/resources` の項目名。MH-API の列名の誤字ではなく `rarity` / `sharpness` など）。順は問わない。**必須項目の列は必須**。定義にない列・重複した列は拒否する
- **空のセルは「値なし」**。必須項目が空の行は、検証エラーとして登録し（承認画面で修正できる）、そのままでは承認できない
- 整数項目（`level` / `defense` など）は 10 進の整数。それ以外は文字列
- 1 回で **5,000 行**・本文 **1 MiB** まで。超える場合はファイルを分ける

## 既存の行の扱い（更新）

- 業務 ID を持つ種別（`skill_id` など。`GET /resources` の `businessId`）: その ID が本番にあれば、**値が違う項目だけ**を更新の候補（`operation: update`）として登録する。承認すると、その項目だけが本番に反映される（業務 ID は変更できない）。CSV に無い列・空のセルは更新しない（空にする更新はできない）。同じ内容なら登録しない
- 業務 ID を持たない種別（`armor_skill` / `armor_required_item` / `weakness` / `ranking`）: 更新の対象を決められないため、CSV の行と全項目が一致する行が本番にあれば登録しない（更新はできない。データ管理の編集画面で行う）

結果には「うち N 件は既存の行の更新」「N 件は本番に既に同じ内容があるため登録しませんでした」と出る。

## 取り込みの順序

承認時に参照先の存在を確認するため、**参照される側から取り込み、承認する**（例: `skill` → `skill_level`、`armor` / `skill` / `item` → `armor_skill` / `armor_required_item`）。参照先が未承認だと、その行は承認に失敗して `pending` のまま残る。参照先を承認した後に、承認待ちから 1 件ずつ承認するか、新しく同じ CSV を取り込み直す（承認済みの行は「既に本番にある」ので登録されない）。

## 一括承認の動き

`POST /api/admin/staging/approve-batch` は、1 回に最大 500 件を id の昇順に処理し、`hasMore` が `true` の間、画面が `lastId` を `afterId` に渡して繰り返す。失敗した候補を繰り返し処理しないための取り決め。1 件ごとにトランザクションで確定するので、途中で止まっても承認済みの分はそのまま。実データ（7,700 件超）で、1 件あたり約 2 ms。

## API

- `POST /api/admin/import/csv`: CSV を登録する（`{ resource, csv }` → `{ jobId, resource, total, submitted, updated, skipped }`）
- `POST /api/admin/staging/approve-batch`: ジョブの一括承認（`{ jobId, afterId?, limit? }` → `{ approved, failed[], failedCount, lastId, hasMore }`）

詳細は [openapi.yaml](api/openapi.yaml)。実装は `internal/csvimport`（CSV の解析）、`internal/staging`（`ImportCSV` / `ApproveJob`）、`internal/httpapi/handlers_import.go`、画面は `components/views/CsvImportView.tsx`。

## 検証

- `go test ./internal/csvimport/ ./internal/staging/ ./internal/httpapi/`（実 MySQL が必要なテストを含む）、`pnpm test`
- 実データの CSV（`cmd/mhdb-import` が作ったもの）で、取り込み → 一括承認まで通す: `CSV_DIR=/path/to/csv go test ./internal/staging/ -run RealCSV`（CSV の形式だけなら `./internal/csvimport/ -run RealCSV`）。実データはカプコンの著作物で、リポジトリには置かない
