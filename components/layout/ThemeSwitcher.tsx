"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { PALETTES, getPalette, getServerPalette, getServerTheme, getTheme, setPalette, setTheme, subscribe, type Theme } from "@/lib/theme";
import styles from "./ThemeSwitcher.module.css";

/** パレット（A/B/C）とライト/ダークの切替。選択は localStorage に保存される */
export function ThemeSwitcher() {
  const palette = useSyncExternalStore(subscribe, getPalette, getServerPalette);
  const theme = useSyncExternalStore(subscribe, getTheme, getServerTheme);
  const themes: { id: Theme; label: string; icon: typeof Sun }[] = [
    { id: "light", label: "ライト", icon: Sun },
    { id: "dark", label: "ダーク", icon: Moon },
  ];

  return (
    <div className={styles.wrap}>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>配色パターン</legend>
        <div className={styles.seg} role="radiogroup" aria-label="配色パターン">
          {PALETTES.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={palette === p.id} aria-label={`${p.label}（${p.description}）`} title={p.description} className={styles.opt} onClick={() => setPalette(p.id)}>
              {/* スイッチ自身に data-palette / data-theme を付け、そのパターンの主色を見せる */}
              <span className={styles.swatch} data-palette={p.id} data-theme={theme} aria-hidden="true" />
              {p.id.toUpperCase()}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>テーマ</legend>
        <div className={styles.seg} role="radiogroup" aria-label="テーマ">
          {themes.map(({ id, label, icon: Icon }) => (
            <button key={id} type="button" role="radio" aria-checked={theme === id} className={styles.opt} onClick={() => setTheme(id)}>
              <Icon size={14} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
