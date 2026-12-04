import type { HealthSample } from "@/lib/domain/types";

/** 応答時間の折れ線。色はトークン変数。値は aria-label と下の表で読めるようにする */
export function LineChart({ samples, height = 140, label }: { samples: HealthSample[]; height?: number; label: string }) {
  const width = 1100;
  const pad = { l: 36, r: 20, t: 8, b: 20 };
  const values = samples.map((s) => s.responseMs ?? 0);
  const max = Math.max(...values, 100);
  const ceil = Math.ceil(max / 100) * 100;
  const x = (i: number) => pad.l + (i / Math.max(1, samples.length - 1)) * (width - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / ceil) * (height - pad.t - pad.b);
  const path = samples.map((s, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(s.responseMs ?? 0).toFixed(1)}`).join(" ");
  const area = `${path} L${x(samples.length - 1).toFixed(1)},${height - pad.b} L${x(0).toFixed(1)},${height - pad.b} Z`;
  const ticks = [0, ceil / 2, ceil];
  const hhmm = (iso: string) => new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} style={{ width: "100%", height: "auto", display: "block" }}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} stroke="var(--color-border)" strokeWidth="1" />
          <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="var(--color-text-muted)">
            {t}
          </text>
        </g>
      ))}
      <path d={area} fill="var(--color-primary-bg)" opacity="0.8" />
      <path d={path} fill="none" stroke="var(--color-primary-ink)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {samples.map((s, i) => (i % 6 === 0 || i === samples.length - 1 ? (
        <text key={s.at} x={x(i)} y={height - 5} textAnchor={i === samples.length - 1 ? "end" : "middle"} fontSize="10" fill="var(--color-text-muted)">
          {hhmm(s.at)}
        </text>
      ) : null))}
      <circle cx={x(samples.length - 1)} cy={y(values[values.length - 1])} r="4" fill="var(--color-primary-ink)" stroke="var(--color-sheet-bg)" strokeWidth="2" />
    </svg>
  );
}
