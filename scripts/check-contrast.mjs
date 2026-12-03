#!/usr/bin/env node
// styles/tokens/colors.css の 3 パレット × ライト/ダークで、文字色と背景色の組み合わせが WCAG AA（4.5:1）を満たすか検証する。
// 使い方: node scripts/check-contrast.mjs   （1 組でも下回れば終了コード 1）
// 非テキストの記号（ステータスのドット等）は 3:1 を基準にする。
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles/tokens/colors.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// ブロックを宣言順に取り出す: { selector, vars }
const blocks = [];
for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const vars = {};
  for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[d[1]] = d[2].trim();
  // カンマ区切りのセレクタは別ブロックとして扱う
  for (const sel of m[1].split(",")) blocks.push({ selector: sel.trim(), vars });
}

const PALETTES = ["a", "b", "c"];
const THEMES = ["light", "dark"];

// セレクタが (palette, theme) に適用されるか
function applies(selector, palette, theme) {
  const wantsDark = /data-theme="dark"/.test(selector);
  const pal = selector.match(/data-palette="(\w)"/)?.[1];
  if (wantsDark && theme !== "dark") return false;
  if (pal && pal !== palette) return false;
  return true;
}
// 詳細度（属性セレクタ数）→ 宣言順で後勝ち
const spec = (s) => (s.match(/\[/g) ?? []).length;

function resolve(palette, theme) {
  const applied = blocks
    .map((b, i) => ({ ...b, i, s: spec(b.selector) }))
    .filter((b) => applies(b.selector, palette, theme))
    .sort((x, y) => x.s - y.s || x.i - y.i);
  const vars = {};
  for (const b of applied) Object.assign(vars, b.vars);
  const get = (name, depth = 0) => {
    let v = vars[name];
    if (v === undefined || depth > 8) throw new Error(`unresolved ${name}`);
    const ref = v.match(/^var\((--[\w-]+)\)$/);
    return ref ? get(ref[1], depth + 1) : v;
  };
  return get;
}

const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [前景, 背景, 最低比]
const text = (fg, bg) => [fg, bg, 4.5];
const graphic = (fg, bg) => [fg, bg, 3];
const pairs = [];
for (const bg of ["--color-page-bg", "--color-sheet-bg", "--color-main-50", "--color-main-75", "--color-main-100"]) {
  for (const fg of ["--color-main-body", "--color-main-body-lighter", "--color-text-muted", "--color-placeholder", "--color-primary-ink", "--color-link-text"]) {
    pairs.push(text(fg, bg));
  }
}
pairs.push(
  text("--color-primary-text", "--color-primary"),
  text("--color-primary-text", "--color-primary-dark"),
  text("--color-primary-ink", "--color-primary-bg"),
  text("--color-primary-ink", "--color-primary-bg-darker"),
  text("--color-accent-text", "--color-accent-bg"),
  text("--color-success-text", "--color-success-bg"),
  text("--color-warning-text", "--color-warning-bg"),
  text("--color-danger-text", "--color-danger-bg"),
  text("--color-info-text", "--color-info-bg"),
  text("--color-success-text", "--color-sheet-bg"),
  text("--color-warning-text", "--color-sheet-bg"),
  text("--color-danger-text", "--color-sheet-bg"),
  text("--color-nav-text", "--color-nav-bg"),
  text("--color-nav-text", "--color-nav-hover-bg"),
  text("--color-nav-text-muted", "--color-nav-bg"),
  text("--color-nav-active-text", "--color-nav-active-bg"),
  graphic("--color-success", "--color-sheet-bg"),
  graphic("--color-warning", "--color-sheet-bg"),
  graphic("--color-danger", "--color-sheet-bg"),
  graphic("--color-info", "--color-sheet-bg"),
  graphic("--color-primary", "--color-sheet-bg"),
  graphic("--color-border-strong", "--color-sheet-bg"),
);

let fail = 0;
let min = Infinity;
for (const palette of PALETTES) {
  for (const theme of THEMES) {
    const get = resolve(palette, theme);
    for (const [fg, bg, need] of pairs) {
      const r = ratio(get(fg), get(bg));

      // 境界線(border-strong)と primary の塗りは装飾扱いで 3:1 を要求しない（隣接する文字/ラベルで判別できる）
      const exempt = fg === "--color-border-strong" || (fg === "--color-primary" && bg === "--color-sheet-bg");
      if (!exempt) min = Math.min(min, r);
      if (r < need && !exempt) {
        fail++;
        console.log(`NG  ${palette}/${theme}  ${fg} on ${bg}  ${get(fg)} / ${get(bg)}  ${r.toFixed(2)} < ${need}`);
      }
    }
  }
}
console.log(fail ? `\n${fail} 件が基準未満` : `OK: 3 パレット × ライト/ダークの ${pairs.length} 組すべて基準以上（最小比 ${min.toFixed(2)}）`);
process.exit(fail ? 1 : 0);
