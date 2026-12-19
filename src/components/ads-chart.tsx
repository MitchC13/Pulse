import { niceMax } from "./finance-chart";

// One series (slot 1 blue): Meta spend per day for the month. Zero-based single axis. Days with no
// imported row draw nothing; the exact numbers are in the campaign table below the chart.
const SPEND = "#257de0";

const money = (v: number, cur: string, compact = false) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: cur, currencyDisplay: cur === "USD" ? "symbol" : "code", maximumFractionDigits: compact ? 0 : 2, notation: compact && v >= 10_000 ? "compact" : "standard" }).format(v);

export function DailySpendChart({ month, days, currency, height = 200 }: { month: string; days: { day: string; spend: number }[]; currency: string; height?: number }) {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const byDay = new Map(days.map((d) => [Number(d.day.slice(8, 10)), d.spend]));
  const max = Math.max(1, ...days.map((d) => d.spend));
  const top = niceMax(max);
  const ticks = [0, top / 2, top];
  const W = 680, left = 56, right = 6, bottom = 22, pad = 8;
  const plotH = height - bottom - pad;
  const slot = (W - left - right) / n;
  const barW = Math.max(3, slot - 2); // 2px surface gap between bars
  const yOf = (v: number) => pad + plotH - (v / top) * plotH;
  const label = (d: number) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));

  return (
    <svg width="100%" viewBox={`0 0 ${W} ${height}`} role="img" aria-label={`Meta spend per day in ${month}. Totals by campaign are in the table below.`} className="block">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={W - right} y1={yOf(t)} y2={yOf(t)} stroke="#ebe8f7" strokeWidth={1} />
          <text x={left - 8} y={yOf(t) + 3.5} fontSize={10} textAnchor="end" fill="#9896b0">{money(t, currency, true)}</text>
        </g>
      ))}
      {Array.from({ length: n }, (_, i) => i + 1).map((d) => {
        const x = left + (d - 1) * slot + (slot - barW) / 2;
        const v = byDay.get(d);
        const showTick = d === 1 || d % 7 === 1;
        return (
          <g key={d}>
            {/* Hit target is the whole column, wider than the bar. */}
            {v !== undefined && (
              <g>
                <rect x={left + (d - 1) * slot} y={pad} width={slot} height={plotH} fill="transparent" />
                {v > 0 && <Bar x={x} w={barW} base={pad + plotH} h={(v / top) * plotH} />}
                <title>{`${label(d)}: ${money(v, currency)}`}</title>
              </g>
            )}
            {showTick && <text x={left + (d - 1) * slot + slot / 2} y={height - 6} fontSize={10} textAnchor="middle" fill="#9896b0">{label(d)}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function Bar({ x, w, base, h }: { x: number; w: number; base: number; h: number }) {
  const r = Math.min(4, w / 2, h);
  const t = base - h;
  // Rounded data end, square at the baseline.
  return <path d={`M${x},${base} V${t + r} Q${x},${t} ${x + r},${t} H${x + w - r} Q${x + w},${t} ${x + w},${t + r} V${base} Z`} fill={SPEND} />;
}
