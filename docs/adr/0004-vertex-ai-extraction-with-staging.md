---
status: "accepted (ステージングの置き場を別スキーマとする部分は ADR-0010 が置き換え)"
date: 2026-12-03
decision-makers: o-ga09
---

# Vertex AI でゲーム画像・動画からデータを抽出し、ステージング承認を挟む

## Context and Problem Statement

ゲームの画像・動画からモンスターや武器などのデータを起こす作業は、手入力だと手間とミスが多い。Vertex AI で抽出したい。ただし AI の抽出結果は誤りを含みうる。結果を本番 DB へどう反映するか。

## Decision Drivers

* 手入力の手間を減らしたい
* 誤った抽出結果が、本番データ（公開 API の応答）へ混ざるのを防ぎたい
* 抽出の根拠（元素材）を後から追えること

## Considered Options

* Vertex AI で抽出し、ステージングでオーナーが承認してから本番へ登録する
* Vertex AI で抽出し、レビュー画面で確認したら直接本番へ登録する
* 自動で本番へ登録する（無確認）

## Decision Outcome

Chosen option: "Vertex AI で抽出し、ステージングでオーナーが承認してから本番へ登録する"（オーナー承認済み）, because 抽出結果と本番データを分け、承認のたびに本番へ入る内容を確認できるから。

- 抽出は、画像・動画を Vertex AI（Gemini）へ渡し、候補を得る。**動画はフレームを切り出さず、そのまま Vertex AI に渡す**（オーナー承認 2026-12-03。[99-open-questions.md](../99-open-questions.md) Q1）。R2 の元素材を Vertex AI へ渡す経路（署名付き URL の取得とアップロード、またはファイル API の利用）は実装時に決める
- **出力は JSON スキーマを指定して受け取る**（オーナー承認 2026-12-03）。スキーマの項目は対象素材ごとに実装時に定め、受け取った JSON は 手入力と同じ検証（[02-spec.md](../02-spec.md) §4.3）を通す
- 候補はステージングに置き、元素材と並べて確認・修正してから承認する
- 承認後、手入力と同じ検証と書き込み経路で本番 MySQL へ登録する
- 無確認の自動登録は行わない
- **ステージング承認は挟む**（オーナー承認 2026-12-03。[99-open-questions.md](../99-open-questions.md) Q4）
  - ステージングの置き場は、本番と同じ MySQL サーバー内の、管理画面専用の別スキーマ。（2026-12-05: 取り消し。本番と同じ DB に置く。[ADR-0010](0010-admin-tables-in-mh-api-database.md)）MH-API 本体のスキーマ（`db/migrations` の対象）には置かない
  - 承認フローの対象は、画像・動画の抽出結果のみ。手入力の CRUD には承認フローを設けず、書き込み前の確認ダイアログ（差分表示）のみとする
- **モデルは `gemini-4-hydrogen`**（オーナー承認 2026-12-03。オーナー表記の「Grmini4Hydrogen」は Gemini 4 Hydrogen のこと）。伝え聞いている仕様は、Vertex AI で利用可、動画・画像入力と structured output に対応、思考レベル low〜xhigh、入力 1.05M トークン。ただし出典はサードパーティの記事のため、Vertex AI の Model Garden / 公式ドキュメントでモデル ID とリージョン提供を実装前に確認する（[実装前チェックリスト](../03-pre-implementation-checklist.md)）
- **抽出対象素材は最初から全て対応する**（オーナー承認 2026-12-03）。MH-API の既存データ種別すべて（`db/migrations` から読み取れる範囲: モンスター、武器、防具、スキル、アイテム、フィールド、部位、弱点、種族、楽曲、商品、ランキングなど）
- 抽出ジョブの実行は、まず同期で実装する。動画で関数の実行時間などの制限を超える場合は、関数の外の非同期ジョブに切り出す（実行基盤はその時点で決める。k3s クラスタ内のジョブなどを含めて検討する）（オーナー承認 2026-12-03）。（2026-12-05: 実行基盤は k3s で常駐プロセスになったため、DB のジョブ行 + サーバー内のワーカー goroutine による非同期実行で実装した。下記「実装（2026-12-05）」）
- 素材ごとの JSON スキーマは、実装時に DB テーブル（`db/migrations` の定義）から導出する。使用量の上限は GCP 側の月額予算アラートで設定する（オーナー承認 2026-12-03）
- モデル ID・リージョン提供の確認は、[03-pre-implementation-checklist.md](../03-pre-implementation-checklist.md) で行う

### Consequences

* Good, because 誤った抽出結果が本番に入る前に止められる
* Good, because ステージングに置くことで、本番の Read / Write 分離（[ADR-0003](0003-direct-production-mysql-access.md)）とも相性がよい
* Good, because 管理画面専用スキーマに置くため、MH-API 本体のスキーマ・マイグレーションに影響しない（2026-12-05: 取り消し。同一 DB のため、承認時の反映を同一トランザクションにできる点が利点になる。ADR-0010）
* Bad, because 承認の手間が1段増え、ステージング用スキーマと承認画面を作る必要がある
* Bad, because ステージングが本番と同じ MySQL サーバーにあるため、障害や接続数の面では本番と運命を共にする
* Bad, because Vertex AI の利用料が発生する。上限の設定が要る

### Confirmation

承認されていない抽出結果が、本番の公開 API（`/v1/...`）に現れないことを確認する。

## Pros and Cons of the Options

### ステージング承認を挟む

* Good, because 安全
* Bad, because 実装と操作が増える

### レビュー後に直接本番へ登録する

* Good, because 単純で、操作が少ない
* Bad, because レビューで見落とした誤りがそのまま本番に入る。戻すには手で直す必要がある

### 無確認の自動登録

* Good, because 手間がない
* Bad, because 誤りが検知されずに公開される。採用しない

## 実装（2026-12-05。Issue #15 のバックエンド）

オーナー承認済みの方針（k3s では常駐プロセスなので Vercel の関数時間の制限はない）に従い、次のとおり実装した。区別: 「公式で確認済み」は Vertex AI の公式ドキュメント（[Gemini 4 Hydrogen](https://cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/4-hydrogen)、最終更新 2026-12-04）と Go SDK（`google.golang.org/genai` v1.80.0）のソースで確認した事実。「実機未確認」は、実際の Vertex AI・R2 に接続して確かめていない事項。

### 公式で確認済み
- モデル ID は `gemini-4-hydrogen`（GA、2026-11-12 リリース）。提供は `global`・マルチリージョン `us`・`eu`。入力は画像・動画・音声・テキスト、出力はテキスト。structured output に対応。コンテキスト 1,048,576 トークン、最大出力 1,048,576 トークン。Count Tokens API に対応
- 入力の上限: GenerateContent は 500 MiB（圧縮）。inline の 1 部品は 256 MB まで、Cloud Storage の 1 ファイルは 2 GiB まで、**公開 HTTP(S) URL の 1 ファイルは 15 MiB まで**。画像は PNG・JPEG・WebP・HEIC・HEIF（**GIF は対象外**）。動画は mp4・webm・mov ほか。長さは音声つきで約 45 分、音声なしで約 1 時間、1 リクエストあたり最大 10 本
- Go SDK は `genai.NewClient` に `Backend: genai.BackendVertexAI`・`Project`・`Location` を渡して使う。認証はアプリケーションのデフォルト認証情報（`GOOGLE_APPLICATION_CREDENTIALS` のサービスアカウントキーなど）。出力は `GenerateContentConfig.ResponseMIMEType = "application/json"` と `ResponseJsonSchema`（JSON Schema）で縛れる。思考レベルは `ThinkingConfig.ThinkingLevel`（minimal〜xhigh）。モデルの温度などは固定で、指定しても無視される
- SDK が組み立てるリクエスト（パス `…/projects/{project}/locations/{location}/publishers/google/models/gemini-4-hydrogen:generateContent`、`inlineData`、`responseJsonSchema`、`thinkingConfig`）は、httptest のサーバーに向けたテスト（`internal/extract/vertex_test.go`）で確認した

### 決めたこと
- **ジョブ**: テーブル `extraction_job`（定義の元は `internal/model/admin.go`。本番への追加は MH-API の PR。DDL 案は [04-migrations.md](../04-migrations.md)）。状態は `uploaded`（待機）→ `extracting`（抽出中）→ `extracted`（レビュー待ち）／`failed`。候補が全件レビュー済みになると、API の応答では `registered`（1 件以上を本番へ反映）／`rejected`（全件却下）と導出して返す（DB には保存しない。UI のモックの状態と対応）
- **実行**: サーバー内のワーカー（`internal/extract`）。待機中のジョブを一定間隔（`EXTRACT_POLL_INTERVAL`）とジョブの作成直後に探し、同時実行は `EXTRACT_CONCURRENCY`（既定 1）まで。取得は条件付き UPDATE で、複数のプロセスが同じジョブを二重に実行しない。1 回の抽出は `EXTRACT_TIMEOUT`（既定 10 分）で打ち切り、一時的なエラー（429・5xx・ネットワーク・出力の形式不正）は間隔を倍にしながら `EXTRACT_MAX_ATTEMPTS`（既定 3）回まで再試行、永続的なエラー（400・権限・モデルなし・ブロック・候補 0 件など）は再試行せず失敗にして理由を保存する
- **回復**: 抽出中は `heartbeat_at` を `EXTRACT_HEARTBEAT_INTERVAL` ごとに更新し、`EXTRACT_STALE_AFTER`（既定 2 分）途絶えたジョブは、起動時だけでなく常に、待機に戻して再開する（ローリング更新で古い Pod が動いていても二重実行しない）。1 つのジョブは 5 回まで実行できる（再試行ボタンを含む）
- **終了**: SIGTERM / SIGINT を受けたら新しいジョブを拾わず、実行中のジョブを `EXTRACT_SHUTDOWN_GRACE`（既定 15 秒）待ち、間に合わなければ中断して待機に戻す。**ただし Next.js は Go のプロセスを止めるとき、標準入力を閉じてから 21 秒後に SIGKILL するだけで、シグナルは送らない**（`next/dist/server/lib/native-route.external.js`）。この場合の実行中のジョブは heartbeat の途絶で回収され、再実行される。また **Go のプロセスは最初の Go ルートへのリクエストで起動する**ので、再起動直後は、画面を開く・API が呼ばれるまでワーカーが動かない（待機中のジョブは、その後すぐ拾われる）
- **素材の渡し方**: R2 からサーバーが GetObject で取得し、**inline で渡す**。署名付き URL を渡す経路は公開 HTTP(S) URL の 15 MiB 上限があり動画に向かない。Cloud Storage へ置く案は、新しい GCP リソースと R2 → GCS のコピーが要るので採らなかった。上限は `EXTRACT_MAX_INPUT_BYTES`（既定 50 MiB。公式の inline 上限 256 MB 以下に制限）。超える素材は、ジョブの作成時に 422、取得時に失敗として理由を保存する。**メモリ**: 素材をバイト列で持ち、リクエストの JSON で base64 にするので、ピークは素材の約 4 倍（これは見積もりで、実測していない）。現在の Deployment のメモリ上限は 512Mi（Next.js を含む）なので、既定は小さくしてある。動画を扱うには、メモリ上限を上げて（infra の PR）、上限と同時実行数を合わせて設定する（例: 上限 1Gi、`EXTRACT_MAX_INPUT_BYTES=104857600`、`EXTRACT_CONCURRENCY=1`）
- **長さ・トークン上限**: 動画の長さは取得せず、Vertex AI が 400 を返したときに「入力トークン上限（1,048,576）の超過または形式の問題の可能性」として失敗にする。画像は PNG・JPEG・WebP のみ（GIF はジョブの作成時に 422）
- **出力スキーマ**: `{"candidates": [<項目のオブジェクト>]}`。項目の名前・型・必須・下限は `internal/model/definitions.go`（= MH-API の `db/migrations` の写し）から導く（`extract.SchemaFor`）。素材から分かるはずのない項目（業務 ID・他テーブルへの参照）は、必須でも出力の必須にしない（モデルに作らせて誤りが入るのを避ける。空なら検証エラーとして候補に残り、レビューで入力する）。文字数の上限は response schema が対応していないので説明に書き、受け取った後の検証で守らせる。**配列の `maxItems` も付けない**（2026-12-05 に実機で確認: `gemini-4-hydrogen`（`global`）は、`candidates` に `maxItems` を付けると、項目が 3 つ以上のオブジェクトで 400 `Request contains an invalid argument.` にする。外すと通る）。件数の上限は受け取った後（`Parse`）で守る
- **結果の検証**: 出力が JSON でない・形が違う・件数が多すぎる場合は失敗（再試行の対象）。項目ごとの検証（型・必須・長さ）は手入力と同じ `Resource.Validate` で、エラーは拒否せず候補の `validation_errors` に残す（レビューで直せる。承認時に再検証し、誤りがあれば承認できない）。候補は 1 つのトランザクションでステージングへ登録し、ジョブを `extracted` にする（途中で失敗したら候補は 1 件も残らない）
- **使用量の上限**: 24 時間あたりに作成したジョブの数を `EXTRACT_DAILY_LIMIT`（既定 50）で制限し、超えると 429。同じジョブの再試行は 1 件として数える。GCP 側の月額予算アラートは別途必要（Issue #15 のチェック項目。コードでは設定できない）。入力・出力のトークン数はジョブに記録する
- **未設定**: `VERTEX_PROJECT` か R2 の接続情報が無いと、ジョブの作成・再試行は 503（`unavailable`）。ワーカーは起動しない。ジョブの一覧・取得と素材の一覧は DB だけで動く
- **監査ログ**: 本番テーブルを変更しない操作（ジョブの作成・再試行、候補の登録、修正後データの保存）は、既存の方針（ステージングの作成と同じ）どおり記録しない。本番へ反映する承認が記録される。ジョブには作成者の email を持たせる

### 実機未確認
- 実際の Vertex AI での `gemini-4-hydrogen` の呼び出し（認証、クォータ、structured output の挙動、動画の長さの上限、料金）。テストは Fake と httptest のみ
- 実際の R2 からの取得（`R2Fetcher` は httptest の S3 互換サーバーでのみ確認）
- 本番の DB に `extraction_job` テーブルが無いと、ジョブの API は動かない（MH-API の PR が先に要る）

## More Information

- [02-spec.md](../02-spec.md) §4 抽出フロー
- 2026-12-05: 実行基盤は Vercel から自宅 k3s クラスタに変わった（[ADR-0008](0008-run-on-k3s-instead-of-vercel.md)）。本文の「関数の実行時間などの制限」は Vercel の関数の制限を指しており、k3s 上では Vercel の制限はない。同期で実装するか、プロセス内・別 Job の非同期にするかは、Vertex AI の実装（Issue #15）の時点で決める。Vertex AI の抽出とジョブ管理は未実装（ステージングの手動登録 API と、R2 の署名付き URL の発行までが実装済み）。ステージングの置き場を「別スキーマ」とした点は、本番の `ADMIN_DB_NAME` が `DB_NAME` と同じ `mh-api-db` であることから、[ADR-0010](0010-admin-tables-in-mh-api-database.md) で取り消した（MH-API 本体と同じ DB に置く）
