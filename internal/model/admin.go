package model

import "time"

// 操作種別。
const (
	OpCreate = "create"
	OpUpdate = "update"
	OpDelete = "delete"
)

// ステージングの状態（docs/02-spec.md §4）。承認は本番反映と同じトランザクションで確定するため、
// approved は経由せず pending から registered へ直接遷移する。
const (
	StagingPending    = "pending"
	StagingRegistered = "registered"
	StagingRejected   = "rejected"
)

// AuditLog は書き込みの監査ログ（最低限。差分は持たない）。管理画面専用スキーマにある。
type AuditLog struct {
	ID         uint64    `gorm:"column:id;primaryKey;autoIncrement"`
	At         time.Time `gorm:"column:at;type:datetime(3);not null;index:idx_audit_log_at"`
	ActorSub   string    `gorm:"column:actor_sub;size:255;not null"`
	ActorEmail string    `gorm:"column:actor_email;size:255;not null"`
	Table      string    `gorm:"column:table_name;size:64;not null;index:idx_audit_log_table,priority:1"`
	PrimaryKey string    `gorm:"column:primary_key;size:64;not null;index:idx_audit_log_table,priority:2"`
	Operation  string    `gorm:"column:operation;type:enum('create','update','delete');not null"`
	StagingID  *uint64   `gorm:"column:staging_id"` // 承認による書き込みのとき、元のステージング行
}

func (AuditLog) TableName() string { return "audit_log" }

// StagingItem は抽出結果の候補 1 件。承認されるまで本番テーブルには入らない。
type StagingItem struct {
	ID               uint64     `gorm:"column:id;primaryKey;autoIncrement"`
	JobID            string     `gorm:"column:job_id;size:64;not null;default:'';index:idx_staging_item_job"`
	MediaID          *uint64    `gorm:"column:media_id;index:idx_staging_item_media"` // 抽出元の素材（media_asset.id）
	Resource         string     `gorm:"column:resource;size:64;not null"`
	Operation        string     `gorm:"column:operation;type:enum('create','update');not null;default:create"` // create / update
	TargetID         *uint64    `gorm:"column:target_id"`                                                      // update のとき対象行の id
	Extracted        string     `gorm:"column:extracted;type:json;not null"`                                   // 抽出した JSON（API 名のオブジェクト）
	Corrected        *string    `gorm:"column:corrected;type:json"`                                            // 修正後の JSON。あれば反映時はこちらを使う
	ValidationErrors *string    `gorm:"column:validation_errors;type:json"`
	Status           string     `gorm:"column:status;type:enum('pending','registered','rejected');not null;default:pending;index:idx_staging_item_status,priority:1"`
	RejectReason     *string    `gorm:"column:reject_reason;size:500"`
	ReviewedBySub    *string    `gorm:"column:reviewed_by_sub;size:255"`
	ReviewedByEmail  *string    `gorm:"column:reviewed_by_email;size:255"`
	ReviewedAt       *time.Time `gorm:"column:reviewed_at;type:datetime(3)"`
	AppliedID        *uint64    `gorm:"column:applied_id"` // 反映した本番行の id
	CreatedAt        time.Time  `gorm:"column:created_at;type:datetime(3);not null;index:idx_staging_item_status,priority:2"`
	UpdatedAt        time.Time  `gorm:"column:updated_at;type:datetime(3);not null"`
}

func (StagingItem) TableName() string { return "staging_item" }

// Payload は反映に使う JSON（修正後があればそれ）。
func (s *StagingItem) Payload() string {
	if s.Corrected != nil && *s.Corrected != "" {
		return *s.Corrected
	}
	return s.Extracted
}

// Record は本番テーブルの 1 行。Values のキーは API 名。
type Record struct {
	ID        uint64         `json:"id"`
	Values    map[string]any `json:"values"`
	CreatedAt *time.Time     `json:"createdAt"`
	UpdatedAt *time.Time     `json:"updatedAt"`
	DeletedAt *time.Time     `json:"deletedAt"`
}

// 素材の種別。R2 のキーの先頭ディレクトリ（images/ videos/）に対応する。
const (
	MediaImage = "image"
	MediaVideo = "video"
)

// MediaAsset は R2 に置く素材 1 件のメタデータ。実体は R2（非公開バケット）にあり、DB はキーだけを持つ。
// 署名付き URL を発行した時点で作る。実際にアップロードされたかは確認しない。
type MediaAsset struct {
	ID             uint64    `gorm:"column:id;primaryKey;autoIncrement"`
	Kind           string    `gorm:"column:kind;type:enum('image','video');not null"`
	ObjectKey      string    `gorm:"column:object_key;size:255;not null;uniqueIndex:uq_media_asset_object_key"`
	Filename       string    `gorm:"column:filename;size:255;not null"` // 元のファイル名（表示用。キーには使わない）
	ContentType    string    `gorm:"column:content_type;size:100;not null"`
	SizeBytes      int64     `gorm:"column:size_bytes;not null"`
	CreatedByEmail string    `gorm:"column:created_by_email;size:255;not null"`
	CreatedAt      time.Time `gorm:"column:created_at;type:datetime(3);not null"`
	UpdatedAt      time.Time `gorm:"column:updated_at;type:datetime(3);not null"`
}

func (MediaAsset) TableName() string { return "media_asset" }

// 抽出ジョブの状態（docs/02-spec.md §4.1）。DB に保存するのは uploaded / extracting / extracted / failed の 4 つ。
// 承認・却下の結果（registered / rejected）はジョブの子であるステージングの状態から導き、API の応答でだけ使う。
const (
	JobUploaded   = "uploaded"   // 待機（ワーカーが拾うのを待っている）
	JobExtracting = "extracting" // 抽出中（Vertex AI を呼んでいる）
	JobExtracted  = "extracted"  // 抽出済み（候補をステージングへ登録した。レビュー待ち）
	JobFailed     = "failed"     // 失敗（failure_reason に理由）
	JobRegistered = "registered" // 導出: 候補が全件レビュー済みで、1 件以上が本番へ反映された
	JobRejected   = "rejected"   // 導出: 候補が全件レビュー済みで、全件が却下された
)

// ExtractionJob は素材 1 件に対する抽出ジョブ。ワーカー（internal/extract）が uploaded を拾って Vertex AI で抽出し、
// 候補を staging_item（job_id = このジョブの id の 10 進文字列）へ登録する。
// テーブルは MH-API リポジトリの PR で追加する（ADR-0009。DDL 案は docs/04-migrations.md）。
type ExtractionJob struct {
	ID            uint64  `gorm:"column:id;primaryKey;autoIncrement"`
	MediaID       uint64  `gorm:"column:media_id;not null;index:idx_extraction_job_media"` // 抽出元の素材（media_asset.id）
	Resource      string  `gorm:"column:resource;size:64;not null"`                        // 抽出するデータ種別（Resource.Name）
	Note          *string `gorm:"column:note;size:500"`                                    // 抽出のヒント（プロンプトに添える）
	Status        string  `gorm:"column:status;type:enum('uploaded','extracting','extracted','failed');not null;default:uploaded;index:idx_extraction_job_status,priority:1"`
	Model         string  `gorm:"column:model;size:100;not null"`
	Attempts      int     `gorm:"column:attempts;not null;default:0"` // 実行を開始した回数（再試行ボタン・回収を含む累計。1 回の実行内の自動再試行は数えない）
	FailureReason *string `gorm:"column:failure_reason;size:1000"`
	Candidates    int     `gorm:"column:candidates;not null;default:0"` // 登録した候補の数
	InputTokens   *int64  `gorm:"column:input_tokens"`                  // 直近の実行の使用量（費用の目安）
	OutputTokens  *int64  `gorm:"column:output_tokens"`
	// ストリーミング抽出の途中状態（docs/05-extract-streaming-form.md）。抽出中だけ書き、完了後は staging_item が正になる。
	ProgressSec    *float64   `gorm:"column:progress_sec"`                  // 動画内で最後に読み取った位置（秒）
	PartialResult  *string    `gorm:"column:partial_result;type:json"`      // 確定済みの項目・候補（JSON）
	ProgressAt     *time.Time `gorm:"column:progress_at;type:datetime(3)"`  // 上記を最後に更新した時刻
	HeartbeatAt    *time.Time `gorm:"column:heartbeat_at;type:datetime(3)"` // extracting の間、ワーカーが更新する。途絶えたジョブは再開する
	StartedAt      *time.Time `gorm:"column:started_at;type:datetime(3);index:idx_extraction_job_started"`
	FinishedAt     *time.Time `gorm:"column:finished_at;type:datetime(3)"`
	CreatedByEmail string     `gorm:"column:created_by_email;size:255;not null"`
	CreatedAt      time.Time  `gorm:"column:created_at;type:datetime(3);not null;index:idx_extraction_job_status,priority:2"`
	UpdatedAt      time.Time  `gorm:"column:updated_at;type:datetime(3);not null"`
}

func (ExtractionJob) TableName() string { return "extraction_job" }
