// Package db は Read 用・Write 用の 2 つの GORM 接続を持つ（ADR-0003）。
// 通常は Read を使い、書き込みのときだけ Write を使う。
package db

import (
	"context"
	"fmt"
	"time"

	"github.com/go-sql-driver/mysql"
	gormmysql "gorm.io/driver/mysql"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"github.com/o-ga09/mh-api-admin/api/internal/config"
)

// Conns は Read / Write の接続の組。
type Conns struct {
	Read  *gorm.DB
	Write *gorm.DB
}

// DSN は 1 ユーザー分の DSN を作る。DB 名は本番（MH-API）のスキーマ。
func DSN(c config.DB, user, password string) string {
	mc := mysql.NewConfig()
	mc.User = user
	mc.Passwd = password
	mc.Net = "tcp"
	mc.Addr = fmt.Sprintf("%s:%d", c.Host, c.Port)
	mc.DBName = c.Name
	mc.ParseTime = true
	mc.Loc = time.UTC
	mc.Collation = "utf8mb4_unicode_ci"
	mc.TLSConfig = c.TLS
	mc.Timeout = 5 * time.Second
	mc.ReadTimeout = 15 * time.Second
	mc.WriteTimeout = 15 * time.Second
	return mc.FormatDSN()
}

func open(dsn string, maxConns int, lifetime time.Duration) (*gorm.DB, error) {
	g, err := gorm.Open(gormmysql.Open(dsn), &gorm.Config{
		Logger:  logger.Default.LogMode(logger.Silent),
		NowFunc: func() time.Time { return time.Now().UTC() },
	})
	if err != nil {
		return nil, err
	}
	sqlDB, err := g.DB()
	if err != nil {
		return nil, err
	}
	sqlDB.SetMaxOpenConns(maxConns)
	sqlDB.SetMaxIdleConns(maxConns)
	sqlDB.SetConnMaxLifetime(lifetime)
	return g, nil
}

// Open は Read / Write の接続を作る。接続自体は遅延して張られる（Ping は呼び出し側）。
func Open(c config.DB) (*Conns, error) {
	r, err := open(DSN(c, c.ReadUser, c.ReadPassword), c.ReadMaxConns, c.ConnLifetime)
	if err != nil {
		return nil, fmt.Errorf("open read connection: %w", err)
	}
	w, err := open(DSN(c, c.WriteUser, c.WritePassword), c.WriteMaxConns, c.ConnLifetime)
	if err != nil {
		return nil, fmt.Errorf("open write connection: %w", err)
	}
	return &Conns{Read: r, Write: w}, nil
}

// Ping は Read 接続で SELECT 1 を実行する。ヘルスはこれだけ（Write 接続は使わない）。
func (c *Conns) Ping(ctx context.Context) error {
	var one int
	return c.Read.WithContext(ctx).Raw("SELECT 1").Scan(&one).Error
}

func (c *Conns) Close() error {
	var first error
	for _, g := range []*gorm.DB{c.Read, c.Write} {
		if g == nil {
			continue
		}
		if s, err := g.DB(); err == nil {
			if err := s.Close(); err != nil && first == nil {
				first = err
			}
		}
	}
	return first
}
