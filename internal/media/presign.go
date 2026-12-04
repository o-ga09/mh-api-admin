package media

import (
	"context"
	"fmt"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"

	"github.com/o-ga09/mh-api-admin/internal/config"
)

// Presigner は R2 の署名付き URL を作る。署名はローカルで計算するだけで、R2 には接続しない。
type Presigner interface {
	// PresignPut は PUT 用。Content-Type と Content-Length を署名に含めるので、
	// 申告と異なる型・サイズの本体は R2 が拒否する。headers は PUT 時に必ず付けるヘッダー。
	PresignPut(ctx context.Context, key, contentType string, size int64, expiry time.Duration) (url string, headers map[string]string, err error)
	PresignGet(ctx context.Context, key string, expiry time.Duration) (url string, err error)
}

// S3Presigner は aws-sdk-go-v2 の S3 presign を R2（S3 互換）向けに使う。
type S3Presigner struct {
	bucket string
	client *s3.PresignClient
}

// NewS3Presigner は https://<account>.r2.cloudflarestorage.com、リージョン auto で署名する。
func NewS3Presigner(cfg config.R2) *S3Presigner {
	c := s3.New(s3.Options{
		Region:       "auto",
		BaseEndpoint: aws.String(cfg.Endpoint()),
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, ""),
		UsePathStyle: true, // https://<endpoint>/<bucket>/<key>
	})
	return &S3Presigner{bucket: cfg.Bucket, client: s3.NewPresignClient(c)}
}

func (p *S3Presigner) PresignPut(ctx context.Context, key, contentType string, size int64, expiry time.Duration) (string, map[string]string, error) {
	req, err := p.client.PresignPutObject(ctx, &s3.PutObjectInput{
		Bucket:        aws.String(p.bucket),
		Key:           aws.String(key),
		ContentType:   aws.String(contentType),
		ContentLength: aws.Int64(size),
	}, s3.WithPresignExpires(expiry))
	if err != nil {
		return "", nil, fmt.Errorf("presign put: %w", err)
	}
	return req.URL, map[string]string{"Content-Type": contentType}, nil
}

func (p *S3Presigner) PresignGet(ctx context.Context, key string, expiry time.Duration) (string, error) {
	req, err := p.client.PresignGetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(p.bucket),
		Key:    aws.String(key),
	}, s3.WithPresignExpires(expiry))
	if err != nil {
		return "", fmt.Errorf("presign get: %w", err)
	}
	return req.URL, nil
}
