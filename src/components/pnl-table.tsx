import { COST_LINES, REVENUE_LINES, type ScenarioResult } from "@/lib/finance/engine";
import { monthLabel, pct, usd, cad, num } from "@/lib/format";
import { cn } from "./ui";

/** Monthly operating projection. Unknown values show as "—", never zero. */
export function PnlTable({ r }: { r: ScenarioResult }) {
  const m = r.months;
  const T = r.totals as unknown as Record<string, number | null>;
  const cell = (v: number | null, bold = false, tone?: "neg") => (
    <td className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular", bold && "font-semibold", tone === "neg" && v !== null && v < 0 && "text-danger", v === null && "text-faint")}>
      {usd(v)}
    </td>
  );
  const row = (label: string, key: string, opts: { bold?: boolean; indent?: boolean; neg?: boolean } = {}) => (
    <tr key={key} className={cn(opts.bold && "bg-canvas/60")}>
      <th scope="row" className={cn("whitespace-nowrap px-4 py-1.5 text-left font-normal text-text", opts.indent && "pl-7 text-muted", opts.bold && "font-semibold")}>{label}</th>
      {m.map((x) => <MonthCell key={x.period} v={(x as unknown as Record<string, number | null>)[key]} bold={opts.bold} neg={opts.neg} />)}
      {cell(T[key] ?? null, true, opts.neg ? "neg" : undefined)}
    </tr>
  );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-[13px]">
        <thead>
          <tr className="border-b border-line text-[11px] uppercase tracking-wide text-faint">
            <th className="px-4 py-2 text-left font-medium">USD</th>
            {m.map((x) => <th key={x.period} className="px-3 py-2 text-right font-medium">{monthLabel(x.period)}</th>)}
            <th className="px-3 py-2 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {REVENUE_LINES.map(([k, l]) => row(l, k, { indent: true }))}
          {row("Gross collections", "gross_collections", { bold: true })}
          {COST_LINES.map(([k, l]) => row(l, k, { indent: true }))}
          {row("Total operating costs", "total_operating_costs", { bold: true })}
          {row("Operating profit", "operating_profit", { bold: true, neg: true })}
          <tr>
            <th scope="row" className="px-4 py-1.5 text-left font-normal text-muted">Operating margin</th>
            {m.map((x) => <td key={x.period} className="px-3 py-1.5 text-right tabular text-muted">{pct(x.operating_margin)}</td>)}
            <td className="px-3 py-1.5 text-right tabular font-semibold">{pct(r.totals.operating_margin)}</td>
          </tr>
          <tr>
            <th scope="row" className="px-4 py-1.5 text-left font-normal text-muted">Operating profit (CAD, planning FX)</th>
            {m.map((x) => <td key={x.period} className="whitespace-nowrap px-3 py-1.5 text-right tabular text-muted">{cad(x.operating_profit_cad)}</td>)}
            <td className="whitespace-nowrap px-3 py-1.5 text-right tabular font-semibold">{cad(r.totals.operating_profit_cad)}</td>
          </tr>
          <tr className="border-t border-line">
            <th scope="row" className="px-4 py-1.5 text-left font-normal text-muted">Exit MRR</th>
            {m.map((x) => <td key={x.period} className="px-3 py-1.5 text-right tabular text-muted">{usd(x.exit_mrr)}</td>)}
            <td className="px-3 py-1.5 text-right tabular font-semibold">{usd(r.totals.exit_mrr)}</td>
          </tr>
          <tr>
            <th scope="row" className="px-4 py-1.5 text-left font-normal text-muted">Installs · held calls needed</th>
            {m.map((x) => <td key={x.period} className="whitespace-nowrap px-3 py-1.5 text-right tabular text-muted">{num(x.installs)} · {num(x.held_calls_needed)}</td>)}
            <td className="whitespace-nowrap px-3 py-1.5 text-right tabular font-semibold">{num(r.totals.installs)} · {num(r.totals.held_calls_needed)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function MonthCell({ v, bold, neg }: { v: number | null | undefined; bold?: boolean; neg?: boolean }) {
  const val = v ?? null;
  return (
    <td className={cn("whitespace-nowrap px-3 py-1.5 text-right tabular", bold && "font-semibold", neg && val !== null && val < 0 && "text-danger", val === null && "text-faint")} title={val === null ? "Unknown input" : undefined}>
      {usd(val)}
    </td>
  );
}
