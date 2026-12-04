const dateTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const fullDateTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

/** ISO 8601 を日本時間で表示する。値が無い（null）・解釈できないときは「—」 */
const fmt = (f: Intl.DateTimeFormat, iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? f.format(d) : "—";
};

export const formatDateTime = (iso: string | null | undefined) => fmt(dateTime, iso);
export const formatFullDateTime = (iso: string | null | undefined) => fmt(fullDateTime, iso);
export const formatMs = (ms: number | null) => (ms === null ? "—" : `${ms} ms`);
