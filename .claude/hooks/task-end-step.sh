#!/bin/bash
# Stop フック: 変更のあった領域だけ整形・静的解析を実行し、完了を通知する。
# 失敗しても Claude をブロックしない（常に exit 0）。

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

changed() { [ -n "$(git status --porcelain "$1/" 2>/dev/null)" ]; }

if changed backend; then
  (cd backend && gofmt -w . && go vet ./... && golangci-lint run) >&2 || true
fi

if changed frontend; then
  (cd frontend && pnpm run format:fix && pnpm run lint) >&2 || true
fi

if changed mobile; then
  (cd mobile && dart format . && flutter analyze) >&2 || true
fi

osascript -e 'display notification "リンター・フォーマッターの実行が完了しました" with title "Claude Code" subtitle "作業終了" sound name "Glass"' >/dev/null 2>&1 || true
exit 0
