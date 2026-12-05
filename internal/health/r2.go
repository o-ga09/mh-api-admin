package health

import (
	"context"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"

	"github.com/o-ga09/mh-api-admin/internal/config"
)

// S3Bucket は R2（S3 互換）のバケットに HeadBucket する。接続設定は internal/media の署名付き URL と同じ（config.R2）。
type S3Bucket struct {
	bucket string
	client *s3.Client
}

func NewS3Bucket(cfg config.R2) *S3Bucket {
	c := s3.New(s3.Options{
		Region:       "auto",
		BaseEndpoint: aws.String(cfg.Endpoint()),
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, ""),
		UsePathStyle: true,
	})
	return &S3Bucket{bucket: cfg.Bucket, client: c}
}

func (b *S3Bucket) HeadBucket(ctx context.Context) error {
	_, err := b.client.HeadBucket(ctx, &s3.HeadBucketInput{Bucket: aws.String(b.bucket)})
	return err
}
