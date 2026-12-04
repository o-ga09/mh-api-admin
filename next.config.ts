import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // k3s 上のコンテナで動かすため standalone 出力にする（Go の route.go の実行ファイルも .next/standalone に入る）
  output: "standalone",
  poweredByHeader: false,
  devIndicators: false,
  experimental: {
    // Go Route Handlers（app/api/admin/[...path]/route.go）。実験機能。Turbopack 必須、Go 1.24 以上が dev / build に必要
    goRoutes: true,
  },
};

export default nextConfig;
