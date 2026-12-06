import { Database, FileUp, HeartPulse, History, LayoutDashboard, ListChecks, ScanSearch, Upload, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** 現在地の判定を前方一致にする */
  prefix?: boolean;
  /** バッジに出す件数のキー */
  badge?: "staging";
}

export interface NavSection {
  label: string;
  items: NavItem[];
}

export const NAV: NavSection[] = [
  { label: "MAIN", items: [{ href: "/", label: "ダッシュボード", icon: LayoutDashboard }] },
  {
    label: "DATA",
    items: [
      { href: "/data", label: "データ管理", icon: Database, prefix: true },
      { href: "/import", label: "CSV 取り込み", icon: FileUp },
    ],
  },
  {
    label: "EXTRACT",
    items: [
      { href: "/extract/upload", label: "素材アップロード", icon: Upload },
      { href: "/extract/jobs", label: "抽出ジョブ", icon: ScanSearch, prefix: true },
      { href: "/staging", label: "承認待ち", icon: ListChecks, badge: "staging" },
    ],
  },
  {
    label: "OPS",
    items: [
      { href: "/health", label: "ヘルス", icon: HeartPulse },
      { href: "/audit", label: "監査ログ", icon: History },
    ],
  },
];
