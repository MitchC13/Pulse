import { monthLabel, usd } from "@/lib/format";

// Two series from the validated default categorical slots (1 blue, 2 orange).
const COLLECTIONS = "#257de0";
const COSTS = "#f47230";

export interface ChartMonth {
  period: string;
  gross: number | null;
  costs: number | null;
  profit: number | null;
}

/** Grouped bars: planned collections vs operating costs per month. One y-axis, zero-based. */
export function CollectionsCostsChart({ months, height = 220 }: { months: ChartMonth[]; height?: number }) {
  const max = Math.max(1, ...months.flatMap((m) => [m.gross ?? 0, m.costs ?? 0]));
  const nice = niceMax(max);
  const ticks = [0, nice / 4, nice / 2, (3 * nice) / 4, nice];
  // Short ranges stretch to the card (scaled via viewBox); long ranges scroll at a fixed width.
  const fits = months.length <= 8;
  const W = fits ? 660 : months.length * 64 + 60;
  const left = 52, bottom = 24, top = 8;
  const plotH = height - bottom - top;
  const slot = (W - left - 8) / months.length;
  const barW = Math.min(30, (slot - 14) / 2);
  const y = (v: number) => top + plotH - (v / nice) * plotH;

  const bar = (x: number, v: number | null, color: string, label: string, m: ChartMonth) => {
    if (v === null) {
      return (
        <g key={label}>
          <rect x={x} y={top + plotH - 14} width={barW} height={14} fill="none" stroke="#9896b0" strokeDasharray="3 2" rx={4} />
          <title>{`${monthLabel(m.period)} · ${label}: unknown`}</title>
        </g>
      );
    }
    const h = Math.max(0, (v / nice) * plotH);
    const r = Math.min(4, h / 2, barW / 2);
    const yTop = top + plotH - h;
    // Rounded data end, square at the baseline.
    const d = `M${x},${top + plotH} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${top + plotH} Z`;
    return (
      <path key={label} d={d} fill={color}>
        <title>{`${monthLabel(m.period)}\nCollections ${usd(m.gross)}\nCosts ${usd(m.costs)}\nOperating profit ${usd(m.profit)}`}</title>
      </path>
    );
  };

  return (
    <div>
      <div className="mb-2 flex gap-4 text-[11px] text-muted" aria-hidden>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: COLLECTIONS }} /> Gross collections</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: COSTS }} /> Operating costs</span>
      </div>
      <div className="overflow-x-auto">
        <svg width={fits ? "100%" : W} viewBox={`0 0 ${W} ${height}`} role="img" aria-label="Planned collections and costs by month. Values in the table below." className="block">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={left} x2={W - 4} y1={y(t)} y2={y(t)} stroke="#ebe8f7" strokeWidth={1} />
              <text x={left - 8} y={y(t) + 3.5} fontSize={10} textAnchor="end" fill="#9896b0">{usd(t, { compact: true })}</text>
            </g>
          ))}
          {months.map((m, i) => {
            const cx = left + slot * i + slot / 2;
            return (
              <g key={m.period} className="[&:hover>rect:first-child]:fill-[#f3f1fc]">
                <rect x={left + slot * i} y={top} width={slot} height={plotH} fill="transparent" />
                {bar(cx - barW - 1, m.gross, COLLECTIONS, "Collections", m)}
                {bar(cx + 1, m.costs, COSTS, "Costs", m)}
                <text x={cx} y={height - 6} fontSize={10.5} textAnchor="middle" fill="#5d5b7a">{monthLabel(m.period)}</text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export function niceMax(v: number) {
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 4, 5, 8, 10]) if (m * exp >= v) return m * exp;
  return 10 * exp;
}
