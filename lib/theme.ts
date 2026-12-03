// ライト/ダークの選択。html の data-theme を切り替えるだけで、色はトークン CSS が差し替わる。
export type Theme = "light" | "dark";

export const STORAGE_KEY = "mh-admin-prefs";

/** <head> で描画前に実行する。保存値がなければ OS 設定に従う。localStorage は例外を握りつぶす */
export const THEME_INIT_SCRIPT = `(function(){var p={};try{p=JSON.parse(localStorage.getItem("${STORAGE_KEY}")||"{}")||{}}catch(e){}var th=p.theme==="light"||p.theme==="dark"?p.theme:(window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");document.documentElement.dataset.theme=th})();`;

const listeners = new Set<() => void>();

export function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export const getTheme = (): Theme => ((document.documentElement.dataset.theme as Theme) || "light");
export const getServerTheme = (): Theme => "light";

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ theme }));
  } catch {
    // 保存できなくても表示は切り替わる
  }
  listeners.forEach((l) => l());
}
