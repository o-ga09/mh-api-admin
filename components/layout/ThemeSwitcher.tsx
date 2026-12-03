"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { getServerTheme, getTheme, setTheme, subscribe, type Theme } from "@/lib/theme";
import styles from "./ThemeSwitcher.module.css";

const THEMES: { id: Theme; label: string; icon: typeof Sun }[] = [
  { id: "light", label: "ライト", icon: Sun },
  { id: "dark", label: "ダーク", icon: Moon },
];

/** ライト/ダークの切替。選択は localStorage に保存される */
export function ThemeSwitcher() {
  const theme = useSyncExternalStore(subscribe, getTheme, getServerTheme);

  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>テーマ</legend>
      <div className={styles.seg} role="radiogroup" aria-label="テーマ">
        {THEMES.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="radio" aria-checked={theme === id} className={styles.opt} onClick={() => setTheme(id)}>
            <Icon size={14} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
