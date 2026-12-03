import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import "../styles/styles.css";
import "../styles/admin.css";

export const metadata: Metadata = {
  title: { default: "MH-API Admin", template: "%s | MH-API Admin" },
  description: "MH-API のオーナー専用管理画面",
  robots: { index: false, follow: false, nocache: true },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // data-palette / data-theme は描画前のスクリプトが設定するため、サーバー出力との差を許容する
    <html lang="ja" data-palette="a" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
