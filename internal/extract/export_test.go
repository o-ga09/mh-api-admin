package extract

import (
	"context"
	"time"
)

// SetSleep はテストで待ち時間を差し替える。
func SetSleep(w *Worker, f func(context.Context, time.Duration) error) { w.sleep = f }
