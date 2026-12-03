import type { MetadataRoute } from "next";

// 検索エンジンに載せない（ADR-0001）
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
