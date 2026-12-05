package extract

import (
	"context"
	"errors"
	"fmt"
	"io"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"

	"github.com/o-ga09/mh-api-admin/internal/config"
)

// R2Fetcher は R2（S3 互換）から素材の実体を取得する。
type R2Fetcher struct {
	bucket string
	client *s3.Client
}

// NewR2Fetcher は media.NewS3Presigner と同じ接続設定（リージョン auto、パススタイル）で R2 に接続する。
func NewR2Fetcher(cfg config.R2) *R2Fetcher {
	return &R2Fetcher{bucket: cfg.Bucket, client: s3.New(s3.Options{
		Region:       "auto",
		BaseEndpoint: aws.String(cfg.Endpoint()),
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, ""),
		UsePathStyle: true,
	})}
}

// Fetch は key のオブジェクトを max バイトまで読む。Content-Length が max を超えれば本体を読まずに ErrTooLarge、
// オブジェクトが無ければ ErrNotFound を返す。
func (f *R2Fetcher) Fetch(ctx context.Context, key string, max int64) ([]byte, error) {
	out, err := f.client.GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(f.bucket), Key: aws.String(key)})
	if err != nil {
		var nsk *types.NoSuchKey
		if errors.As(err, &nsk) {
			return nil, ErrNotFound
		}
		return nil, fmt.Errorf("get object: %w", err)
	}
	defer func() { _ = out.Body.Close() }()
	if out.ContentLength != nil && *out.ContentLength > max {
		return nil, ErrTooLarge
	}
	// ContentLength が当てにならなくても上限を超えて読まない（1 バイト余分に読んで超過を検出する）。
	b, err := io.ReadAll(io.LimitReader(out.Body, max+1))
	if err != nil {
		return nil, fmt.Errorf("read object: %w", err)
	}
	if int64(len(b)) > max {
		return nil, ErrTooLarge
	}
	return b, nil
}
