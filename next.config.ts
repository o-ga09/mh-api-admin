import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  experimental: {
    // Go Route Handlers（app/api/admin/[...path]/route.go）。実験機能。Turbopack 必須、Go 1.24 以上が dev / build に必要
    goRoutes: true,
  },
};

export default nextConfig;
