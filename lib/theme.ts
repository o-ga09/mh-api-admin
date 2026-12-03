// パレット（A/B/C）とライト/ダークの選択。html の data-palette / data-theme を切り替えるだけで、色はトークン CSS が差し替わる。
export type Palette = "a" | "b" | "c";
export type Theme = "light" | "dark";

export const PALETTES: { id: Palette; label: string; description: string }[] = [
  { id: "a", label: "A ブルー", description: "ニュートラル + ブルー" },
  { id: "b", label: "B ティール", description: "ニュートラル + ティール〜グリーン" },
  { id: "c", label: "C アンバー", description: "グラファイト + アンバー" },
];

export const STORAGE_KEY = "mh-admin-prefs";

/** <head> で描画前に実行する。保存値がなければ パレット A、テーマは OS 設定に従う。localStorage は例外を握りつぶす */
export const THEME_INIT_SCRIPT = `(function(){var d=document.documentElement,p={};try{p=JSON.parse(localStorage.getItem("${STORAGE_KEY}")||"{}")||{}}catch(e){}var pal=p.palette==="b"||p.palette==="c"?p.palette:"a";var th=p.theme==="light"||p.theme==="dark"?p.theme:(window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light");d.dataset.palette=pal;d.dataset.theme=th})();`;

const listeners = new Set<() => void>();

export function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export const getPalette = (): Palette => ((document.documentElement.dataset.palette as Palette) || "a");
export const getTheme = (): Theme => ((document.documentElement.dataset.theme as Theme) || "light");
export const getServerPalette = (): Palette => "a";
export const getServerTheme = (): Theme => "light";

function persist(patch: Partial<{ palette: Palette; theme: Theme }>) {
  try {
    const cur = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}") || {};
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    // 保存できなくても表示は切り替わる
  }
}

export function setPalette(palette: Palette) {
  document.documentElement.dataset.palette = palette;
  persist({ palette });
  listeners.forEach((l) => l());
}

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  persist({ theme });
  listeners.forEach((l) => l());
}
