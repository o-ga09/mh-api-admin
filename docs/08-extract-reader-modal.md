# 動画・画像リアルタイム読み取りモーダル UI 仕様

状態: 合意済み（2026-12-20）。関連: [05-extract-streaming-form.md](05-extract-streaming-form.md) / [ADR-0004](adr/0004-vertex-ai-extraction-with-staging.md) / [ADR-0009](adr/0009-migrations-managed-in-mh-api-repo.md)

## 目的

動画・画像から複数件のデータを読み取る操作を、1 つの固定サイズモーダル内で完結させる。
種別（防具・武器・モンスター等）を事前に選ばず、ファイルを投入するだけで AI が種別を自動判定し、リアルタイムで候補カード一覧・サムネイル・タイムラインを進行表示する。

## 合意事項（2026-12-20）

| 項目 | 決定 |
|---|---|
| 種別選択・自動判定 | **種別選択不要（ケース B）**。動画・画像の投入時に代表フレーム（1〜3 枚・縮小 JPEG）をブラウザで抽出し、R2 アップロードと並列で `POST /api/admin/extraction/classify` を呼んで対象テーブルを自動判定する。誤判定時はヘッダーの種別セレクタから手動切替し、同一 `mediaId` で再アップロードなしに再抽出する |
| モーダルサイズ | **親・子モーダルとも固定サイズ**。候補が増えてもモーダル外枠やフッターは動かず、右ペインの候補一覧・子モーダルの編集フォームのみ内部スクロールする |
| 保存の挙動（案 B） | 基本は **「N件を承認待ちに保存」**（除外された候補を `reject`、修正された候補を `saveCorrected`）。全件の検証エラーが 0 件のときに限り、確認ダイアログ付きで **「N件を承認して本番へ反映」**（既存の `POST /api/admin/staging/approve-batch`）も選べる |
| `/data/[table]/new` の既存 UI | **そのまま併存**。`/data/[table]` 一覧画面・サイドバー・`/extract/upload` からモーダルを起動できるようにする |
| 候補サムネイル・ROI 枠 | ブラウザのオフスクリーン `<canvas>` で `sec`（`timestampSec`）と `bbox`（`[ymin, xmin, ymax, xmax]`、0〜1000）から自動クロップサムネイル＆全体フレームを切り出し、動画プレビュー上に紫の ROI 枠オーバーレイを表示。子モーダルで「全体を見る / 切り出しに戻す」を切替可能（`bbox` 未取得時は全体フレームにフォールバック） |
| 中止（キャンセル） | `POST /api/admin/extraction/jobs/{id}/cancel` で待機中・抽出中のジョブを停止し、途中候補を破棄して `failed`（操作者による中止）へ確定する（DB マイグレーション不要） |

## 設計

### Go
- `POST /api/admin/extraction/classify`（`internal/extract/classify.go`）：代表フレーム 1〜3 枚（PNG/JPEG/WebP、base64）から、全 15 テーブルの `enum` で対象 `resource` と `confidence`・`reason` を `ThinkingLevelMinimal` で高速判定する。DB 変更なし。
- 既存の `POST /api/admin/extraction/jobs`・`GET /api/admin/extraction/jobs/{id}/events`（SSE）・`PUT /api/admin/staging/{id}/corrected`・`POST /api/admin/staging/{id}/reject`・`POST /api/admin/staging/approve-batch` をそのまま活用する。

### Next.js
- `lib/media/frame-capture.ts`: オフスクリーン `<video>` / `<img>` + `<canvas>` で、自動判定用の代表フレーム（最大 3 枚・幅 480px JPEG）と、候補ごとのサムネイル Blob URL を直列キューで生成・破棄する。
- `lib/domain/extract-fill.ts`: 除外フラグ（`excluded`）、カード表示用サマリー生成、保存時の一括検証集計を純粋関数として追加。
- `components/extract/reader/`: 親モーダル（`ExtractReaderModal`）・左ペイン（`MediaScanPane`）・右ペイン（`CandidateCardList`）・子モーダル（`CandidateDetailDialog`）を配置。
