const dateTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const fullDateTime = new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatFullDateTime = (iso: string) => fullDateTime.format(new Date(iso));
export const formatMs = (ms: number | null) => (ms === null ? "—" : `${ms} ms`);
