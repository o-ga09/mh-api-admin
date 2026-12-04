"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, use, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { NAV } from "./nav";
import { ThemeSwitcher } from "./ThemeSwitcher";
import styles from "./AppShell.module.css";

export interface ShellNavTable {
  key: string;
  label: string;
}

interface Props {
  children: ReactNode;
  /** ログイン中の操作者（表示用） */
  user: { name: string; email: string };
  /** サインアウトの Server Action */
  signOutAction: () => Promise<void>;
  /** 承認待ちの件数。API の応答を待たずにシェルを表示するため Promise で受け取る。取得できなかったときは null（バッジを出さない） */
  stagingCount: Promise<number | null>;
  dataTables: ShellNavTable[];
}

function CountBadge({ count }: { count: Promise<number | null> }) {
  const n = use(count) ?? 0;
  return n > 0 ? (
    <span className={styles.badge} aria-label={`${n} 件`}>
      {n}
    </span>
  ) : null;
}

/** 左にサイドメニュー、右にメイン画面。タブレット幅以下ではメニューを折りたたむ（ログイン画面は使わない） */
export function AppShell({ children, user, signOutAction, stagingCount, dataTables }: Props) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const isActive = (href: string, prefix?: boolean) => (href === "/" ? pathname === "/" : prefix ? pathname === href || pathname.startsWith(`${href}/`) : pathname === href);
  const close = () => setOpen(false);

  return (
    <div className={styles.shell}>
      <a href="#content" className={styles.skip}>
        メインコンテンツへ移動
      </a>
      <aside id="side-menu" className={styles.sidebar} data-open={open} aria-label="サイドメニュー">
        <div className={styles.brand}>
          <Link href="/" className={styles.brandName} onClick={close}>
            MH-API Admin
            <span className={styles.brandSub}>OWNER CONSOLE</span>
          </Link>
          <Button variant="ghost" size="sm" iconOnly className={styles.closeBtn} aria-label="メニューを閉じる" onClick={close}>
            <X size={18} />
          </Button>
        </div>
        <nav className={styles.nav} aria-label="メイン">
          {NAV.map((section) => (
            <div key={section.label}>
              <p className={styles.sectionLabel}>{section.label}</p>
              <ul className={styles.list}>
                {section.items.map((item) => {
                  const active = isActive(item.href, item.prefix);
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <Link href={item.href} className={styles.link} aria-current={active && pathname === item.href ? "page" : undefined} data-active={active} onClick={close}>
                        <Icon size={18} aria-hidden="true" />
                        {item.label}
                        {item.badge === "staging" ? (
                          <Suspense fallback={null}>
                            <CountBadge count={stagingCount} />
                          </Suspense>
                        ) : null}
                      </Link>
                      {item.href === "/data" && active ? (
                        <ul className={styles.sub}>
                          {dataTables.map((t) => (
                            <li key={t.key}>
                              <Link href={`/data/${t.key}`} className={styles.subLink} aria-current={pathname === `/data/${t.key}` || pathname.startsWith(`/data/${t.key}/`) ? "page" : undefined} onClick={close}>
                                {t.label}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className={styles.footer}>
          <ThemeSwitcher />
          <div className={styles.user}>
            <div>
              <span className={styles.userName}>{user.name}</span>
              <span className={styles.userMeta}>オーナー</span>
            </div>
            <form action={signOutAction}>
              <button type="submit" className={styles.signout}>
                サインアウト
              </button>
            </form>
          </div>
        </div>
      </aside>
      {open ? <div className={styles.scrim} onClick={close} aria-hidden="true" /> : null}
      <div className={styles.main}>
        <div className={styles.topbar}>
          <Button variant="secondary" size="sm" iconOnly aria-label="メニューを開く" aria-expanded={open} aria-controls="side-menu" onClick={() => setOpen(true)}>
            <Menu size={18} />
          </Button>
          <span className={styles.topTitle}>MH-API Admin</span>
        </div>
        <main id="content" className={styles.content}>
          {children}
        </main>
      </div>
    </div>
  );
}
