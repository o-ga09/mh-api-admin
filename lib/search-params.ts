export type SearchParams = Record<string, string | string[] | undefined>;

/** searchParams の値（同じキーが複数あると配列）から先頭の文字列を取る */
export const first = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);

/** ページ番号。数値でない・1 未満・小数は 1 または切り捨てにする（API の 400 を避ける） */
export const pageParam = (v: string | string[] | undefined): number => {
  const n = Math.floor(Number(first(v)));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 1_000_000) : 1;
};
