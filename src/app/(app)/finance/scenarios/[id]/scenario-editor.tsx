"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { computeScenario, extendMonths, scaleVolume, type Assumptions, type MonthDrivers } from "@/lib/finance/engine";
import { monthLabel, pct, usd } from "@/lib/format";
import { Badge, Button, Card, CardHeader, Field, Notice, PlanBadge, cn, inputClass } from "@/components/ui";
import { CollectionsCostsChart } from "@/components/finance-chart";
import { PnlTable } from "@/components/pnl-table";
import { saveScenario } from "../../../actions";

type Kind = "base" | "downside" | "upside" | "custom";
interface Initial { id: string | null; based_on: string | null; name: string; kind: Kind; notes: string; assumptions: Assumptions; months: MonthDrivers[] }

const A_FIELDS: { key: keyof Assumptions; label: string; unit: "usd" | "cad" | "rate" | "num" }[] = [
  { key: "acquisition_price_usd", label: "Acquisition price", unit: "usd" },
  { key: "recruiting_price_usd", label: "Recruiting price", unit: "usd" },
  { key: "acquisition_coaching_price_usd", label: "Acq. coaching / mo", unit: "usd" },
  { key: "recruiting_coaching_price_usd", label: "Rec. coaching / mo", unit: "usd" },
  { key: "seo_price_usd", label: "SEO/AEO / mo", unit: "usd" },
  { key: "isaac_per_install_cad", label: "Isaac per install (CAD)", unit: "cad" },
  { key: "fx_cad_per_usd", label: "Planning FX (CAD per USD)", unit: "num" },
  { key: "acquisition_coaching_direct_cost_usd", label: "Acq. coaching cost / mo", unit: "usd" },
  { key: "recruiting_coaching_direct_cost_usd", label: "Rec. coaching cost / mo", unit: "usd" },
  { key: "seo_direct_cost_usd", label: "SEO cost / mo", unit: "usd" },
  { key: "closer_commission_rate", label: "Closer commission", unit: "rate" },
  { key: "partner_commission_rate", label: "Partner commission", unit: "rate" },
  { key: "held_call_close_rate", label: "Held-call close rate", unit: "rate" },
  { key: "cash_reserve_usd", label: "Cash reserve floor", unit: "usd" },
];

const M_FIELDS: { key: keyof MonthDrivers; label: string; group: "Volume" | "Spend" }[] = [
  { key: "acquisition_installs", label: "Acquisition installs", group: "Volume" },
  { key: "recruiting_installs", label: "Recruiting installs", group: "Volume" },
  { key: "active_acquisition_coaching", label: "Active acq. coaching", group: "Volume" },
  { key: "active_recruiting_coaching", label: "Active rec. coaching", group: "Volume" },
  { key: "active_seo_accounts", label: "Active SEO accounts", group: "Volume" },
  { key: "partner_acquisition_sales_included", label: "Partner-sourced sales", group: "Volume" },
  { key: "acquisition_ads_usd", label: "Acquisition ads", group: "Spend" },
  { key: "recruiting_ads_usd", label: "Recruiting ads", group: "Spend" },
  { key: "fixed_overhead_usd", label: "Fixed overhead", group: "Spend" },
  { key: "incremental_tools_usd", label: "Extra tools", group: "Spend" },
  { key: "sdr_pilot_usd", label: "SDR pilot", group: "Spend" },
  { key: "event_budget_usd", label: "Event", group: "Spend" },
];

const parse = (s: string): number | null => {
  const t = s.trim().replace(/[$,\s]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export function ScenarioEditor({ initial, readOnly, base }: { initial: Initial; readOnly: boolean; base: { id: string; name: string; assumptions: Assumptions; months: MonthDrivers[] } }) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [kind, setKind] = useState<Kind>(initial.kind);
  const [notes, setNotes] = useState(initial.notes);
  const [a, setA] = useState<Assumptions>(initial.assumptions);
  const [months, setMonths] = useState<MonthDrivers[]>(initial.months);
  const [dirty, setDirty] = useState(initial.id === null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const r = useMemo(() => computeScenario({ assumptions: a, months }), [a, months]);
  const b = useMemo(() => computeScenario({ assumptions: base.assumptions, months: base.months }), [base]);
  const touch = () => { setDirty(true); setMsg(null); };

  const setAssumption = (k: keyof Assumptions, v: number | null | boolean) => { setA((p) => ({ ...p, [k]: v })); touch(); };
  const setCell = (i: number, k: keyof MonthDrivers, v: number | null) => {
    setMonths((p) => p.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
    touch();
  };

  const save = (asNew: boolean) =>
    start(async () => {
      const res = await saveScenario({
        id: asNew ? null : initial.id,
        based_on: asNew ? initial.id ?? initial.based_on : initial.based_on,
        name: asNew && initial.id ? `${name} (copy)` : name,
        kind: kind === "base" ? "custom" : kind,
        notes: notes || null,
        assumptions: a,
        months,
      });
      if (!res.ok) return setMsg({ ok: false, text: res.message });
      setDirty(false);
      setMsg({ ok: true, text: "Saved." });
      if (res.id !== initial.id) router.push(`/finance/scenarios/${res.id}`);
      else router.refresh();
    });

  const delta = (x: number | null, y: number | null) => (x === null || y === null ? null : x - y);
  const comparable = months.length === base.months.length;

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-faint">
            Scenario <PlanBadge /> {readOnly && <Badge tone="accent">Read-only base case</Badge>} {dirty && !readOnly && <Badge tone="warn">Unsaved changes</Badge>}
          </div>
          {readOnly ? (
            <h1 className="text-[22px] font-semibold tracking-tight">{name}</h1>
          ) : (
            <input value={name} onChange={(e) => { setName(e.target.value); touch(); }} aria-label="Scenario name" className="w-full max-w-xl rounded-xl border border-transparent bg-transparent px-2 -ml-2 text-[30px] font-extrabold tracking-[-0.03em] hover:border-line focus:border-accent focus:outline-none" />
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {readOnly ? (
            <Button variant="primary" onClick={() => save(true)} disabled={pending}>{pending ? "Saving…" : "Save as new scenario"}</Button>
          ) : (
            <>
              {initial.id && <Button onClick={() => save(true)} disabled={pending}>Save as copy</Button>}
              <Button variant="primary" onClick={() => save(false)} disabled={pending || !dirty}>{pending ? "Saving…" : "Save"}</Button>
            </>
          )}
        </div>
      </div>
      {readOnly && <div className="mb-4"><Notice tone="accent">This is the roadmap base case. Edit freely to explore; saving creates a new scenario and leaves the base untouched.</Notice></div>}
      {msg && <div className="mb-4"><Notice tone={msg.ok ? "good" : "danger"}>{msg.text}</Notice></div>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Gross collections" v={r.totals.gross_collections} d={comparable ? delta(r.totals.gross_collections, b.totals.gross_collections) : null} />
        <Kpi label="Operating costs" v={r.totals.total_operating_costs} d={comparable ? delta(r.totals.total_operating_costs, b.totals.total_operating_costs) : null} invert />
        <Kpi label="Operating profit" v={r.totals.operating_profit} d={comparable ? delta(r.totals.operating_profit, b.totals.operating_profit) : null} sub={pct(r.totals.operating_margin)} />
        <Kpi label="Exit MRR" v={r.totals.exit_mrr} d={comparable ? delta(r.totals.exit_mrr, b.totals.exit_mrr) : null} sub={`${usd(r.totals.exit_arr)} ARR`} />
        <Kpi label="Held calls needed" v={r.totals.held_calls_needed} count sub={`${r.totals.installs ?? "—"} installs`} />
      </div>
      {!comparable && <p className="mt-2 text-xs text-faint">Deltas vs the base case are hidden because this scenario covers {months.length} months and the base covers {base.months.length}.</p>}
      {r.totals.missing.length > 0 && (
        <div className="mt-4"><Notice tone="warn" title="Some inputs are unknown">Totals that depend on them show “—”. Missing: {r.totals.missing.join(", ")}.</Notice></div>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader
            title="Monthly drivers"
            subtitle="Blank means unknown."
            action={
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="ghost" onClick={() => { setMonths((m) => scaleVolume(m, 0.75)); touch(); }}>Volume −25%</Button>
                <Button size="sm" variant="ghost" onClick={() => { setMonths((m) => scaleVolume(m, 1.25)); touch(); }}>Volume +25%</Button>
                {months.length < 24 && <Button size="sm" variant="ghost" onClick={() => { setMonths((m) => extendMonths(m, 24)); touch(); }}>Extend to 24 months</Button>}
                {months.length > base.months.length && <Button size="sm" variant="ghost" onClick={() => { setMonths((m) => m.slice(0, base.months.length)); touch(); }}>Back to {base.months.length}</Button>}
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="text-[13px]">
              <thead>
                <tr className="border-b border-line text-[11px] uppercase tracking-wide text-faint">
                  <th className="sticky left-0 z-10 bg-surface px-4 py-2 text-left font-medium">Driver</th>
                  {months.map((m) => <th key={m.period} className="px-1.5 py-2 text-right font-medium">{monthLabel(m.period)}</th>)}
                </tr>
              </thead>
              <tbody>
                {(["Volume", "Spend"] as const).map((g) => [
                  <tr key={g}><td colSpan={months.length + 1} className="sticky left-0 bg-canvas/60 px-4 py-1 text-[11px] font-semibold uppercase tracking-wide text-muted">{g}{g === "Spend" ? " (USD)" : ""}</td></tr>,
                  ...M_FIELDS.filter((f) => f.group === g).map((f) => (
                    <tr key={f.key}>
                      <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-surface px-4 py-1 text-left font-normal text-text">{f.label}</th>
                      {months.map((m, i) => (
                        <td key={m.period} className="px-1 py-1">
                          <NumInput value={m[f.key] as number | null} disabled={false} onChange={(v) => setCell(i, f.key, v)} label={`${f.label}, ${monthLabel(m.period)}`} />
                        </td>
                      ))}
                    </tr>
                  )),
                ])}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Assumptions" subtitle="Rates as decimals (0.10 = 10%)." />
            <div className="grid grid-cols-2 gap-3 p-5">
              {A_FIELDS.map((f) => (
                <Field key={f.key} label={f.label} htmlFor={`a-${f.key}`} hint={f.unit === "rate" && typeof a[f.key] === "number" ? pct(a[f.key] as number, 0) : undefined}>
                  <NumInput id={`a-${f.key}`} value={a[f.key] as number | null} onChange={(v) => setAssumption(f.key, v)} label={f.label} wide />
                </Field>
              ))}
              <label className="col-span-2 flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={a.isaac_fee_applies_to_recruiting} onChange={(e) => setAssumption("isaac_fee_applies_to_recruiting", e.target.checked)} className="size-4" />
                Isaac&apos;s per-install fee also applies to Recruiting <Badge tone="warn">assumed</Badge>
              </label>
            </div>
          </Card>
          <Card>
            <CardHeader title="Notes & type" />
            <div className="space-y-3 p-5">
              <Field label="Type" htmlFor="kind">
                <select id="kind" value={kind === "base" ? "custom" : kind} onChange={(e) => { setKind(e.target.value as Kind); touch(); }} className={inputClass}>
                  <option value="custom">Custom</option>
                  <option value="downside">Downside</option>
                  <option value="upside">Upside</option>
                </select>
              </Field>
              <Field label="Notes" htmlFor="notes">
                <textarea id="notes" rows={3} value={notes} onChange={(e) => { setNotes(e.target.value); touch(); }} className={inputClass} placeholder="What's different and why" />
              </Field>
            </div>
          </Card>
        </div>
      </div>

      <Card className="mt-6">
        <CardHeader title="Collections vs costs" action={<PlanBadge />} />
        <div className="p-5">
          <CollectionsCostsChart months={r.months.map((m) => ({ period: m.period, gross: m.gross_collections, costs: m.total_operating_costs, profit: m.operating_profit }))} />
        </div>
      </Card>
      <Card className="mt-6">
        <CardHeader title="Projection" subtitle={`Calculated live · ${r.calc_version}`} action={<PlanBadge />} />
        <PnlTable r={r} />
      </Card>
      {r.warnings.map((w) => <p key={w} className="mt-3 text-xs text-faint">{w}</p>)}
    </>
  );
}

function Kpi({ label, v, d, sub, invert, count }: { label: string; v: number | null; d?: number | null; sub?: string; invert?: boolean; count?: boolean }) {
  const good = d !== null && d !== undefined && (invert ? d < 0 : d > 0);
  const bad = d !== null && d !== undefined && (invert ? d > 0 : d < 0);
  return (
    <Card deco className="p-5">
      <div className="eyebrow text-faint">{label}</div>
      <div className="mt-2.5 tabular text-[26px] font-extrabold tracking-[-0.03em]">{count ? (v ?? "—") : usd(v)}</div>
      <div className="mt-1 flex flex-wrap gap-x-2 text-[11px]">
        {d !== null && d !== undefined && Math.abs(d) >= 0.5 && (
          <span className={cn("tabular", good && "text-good", bad && "text-danger")}>{d > 0 ? "+" : "−"}{usd(Math.abs(d))} vs base</span>
        )}
        {sub && <span className="text-faint">{sub}</span>}
      </div>
    </Card>
  );
}

function NumInput({ value, onChange, label, id, wide, disabled }: { value: number | null; onChange: (v: number | null) => void; label: string; id?: string; wide?: boolean; disabled?: boolean }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setText(value === null ? "" : String(value));
  }
  return (
    <input
      id={id}
      aria-label={label}
      inputMode="decimal"
      disabled={disabled}
      value={text}
      placeholder="?"
      onChange={(e) => {
        setText(e.target.value);
        const v = parse(e.target.value);
        if (e.target.value.trim() === "" || v !== null) {
          setLast(v);
          onChange(v);
        }
      }}
      className={cn(
        "h-9 rounded-xl border border-line bg-surface px-2.5 text-right text-[13px] tabular focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15",
        wide ? "w-full" : "w-[84px]",
        value === null && "border-warn/50 bg-warn-soft/40",
      )}
    />
  );
}
