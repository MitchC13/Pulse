import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireFounder } from "@/lib/auth";
import { getScenarios } from "@/lib/scenarios";
import { supabaseServer } from "@/lib/supabase/server";
import { computeScenario } from "@/lib/finance/engine";
import { dateTime, pct, usd, cad } from "@/lib/format";
import { Badge, ButtonLink, Card, CardHeader, Empty, Notice, PageHeader, PlanBadge, Stat } from "@/components/ui";
import { CollectionsCostsChart } from "@/components/finance-chart";
import { PnlTable } from "@/components/pnl-table";

export const metadata: Metadata = { title: "Finance" };

export default async function FinancePage() {
  await requireFounder();
  const scenarios = await getScenarios();
  const supabase = await supabaseServer();
  const [{ data: snaps }, { data: comp }, { count: payments }] = await Promise.all([
    supabase.from("pulse_scenario_snapshots").select("id,label,calc_version,created_at,scenario_id").order("created_at", { ascending: false }).limit(10),
    supabase.from("pulse_compensation").select("id,kind,amount,currency,basis,status,note,person_id,pulse_people(name)"),
    supabase.from("pulse_payment_events").select("id", { count: "exact", head: true }),
  ]);
  const base = scenarios.find((s) => s.kind === "base");
  if (!base) {
    return (
      <>
        <PageHeader title="Finance" />
        <Notice tone="danger">The base scenario is missing. Re-run the seed migration.</Notice>
      </>
    );
  }
  const r = computeScenario({ assumptions: base.assumptions, months: base.months });
  const t = r.totals;
  const results = scenarios.map((s) => ({ s, r: computeScenario({ assumptions: s.assumptions, months: s.months }) }));
  const reserve = base.assumptions.cash_reserve_usd;

  return (
    <>
      <PageHeader
        eyebrow="Founders only · two-factor verified"
        title="Finance"
        subtitle="The Q1 plan and what-if scenarios. Every number here is a PLAN until accounting is connected. Unknown inputs stay unknown; they are never treated as zero."
        actions={
          <ButtonLink href={`/finance/scenarios/new?from=${base.id}`} variant="primary">
            <Plus size={15} /> New scenario
          </ButtonLink>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Q1 gross collections" value={usd(t.gross_collections)} badge={<PlanBadge />} sub={`${usd(r.months[0]?.gross_collections)} → ${usd(r.months.at(-1)?.gross_collections)} per month`} />
        <Stat label="Q1 operating profit" value={usd(t.operating_profit)} badge={<PlanBadge />} sub={`${pct(t.operating_margin)} margin · ${cad(t.operating_profit_cad)}`} />
        <Stat label="Exit MRR (March)" value={usd(t.exit_mrr)} badge={<PlanBadge />} sub={`${usd(t.exit_arr)} run-rate ARR`} />
        <Stat label="Actual collections" value={<span className="text-faint">Unknown</span>} sub="QuickBooks isn't connected yet (Phase 2)" href="/tech" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Collections vs costs" subtitle={base.name} action={<PlanBadge />} />
          <div className="p-5">
            <CollectionsCostsChart months={r.months.map((m) => ({ period: m.period, gross: m.gross_collections, costs: m.total_operating_costs, profit: m.operating_profit }))} />
          </div>
        </Card>
        <Card>
          <CardHeader title="Guardrails" subtitle="From the base assumptions." />
          <dl className="divide-y divide-line text-[13px]">
            <G label="Cash reserve floor" value={usd(reserve)} />
            <G label="Paid CAC ceiling" value={usd(base.assumptions.paid_cac_ceiling_usd)} />
            <G label="SEO minimum gross margin" value={pct(base.assumptions.seo_min_gross_margin, 0)} />
            <G label="SEO planned gross margin" value={pct(base.assumptions.seo_price_usd && base.assumptions.seo_direct_cost_usd !== null ? 1 - base.assumptions.seo_direct_cost_usd / base.assumptions.seo_price_usd : null, 0)} />
            <G label="Held-call close rate" value={pct(base.assumptions.held_call_close_rate, 0)} />
            <G label="Planning FX" value={base.assumptions.fx_cad_per_usd ? `US$1 = C$${base.assumptions.fx_cad_per_usd}` : "—"} />
            <G label="Cash on hand" value={<span className="text-faint">Unknown</span>} />
          </dl>
          <div className="border-t border-line px-5 py-3 text-xs text-faint">Runway and the paid-spend gate need actual cash and attributed customers. They switch on when accounting and HighLevel are connected.</div>
        </Card>
      </div>

      {r.warnings.length > 0 && (
        <div className="mt-6 space-y-2">
          {r.warnings.map((w) => <Notice key={w} tone="plan">{w}</Notice>)}
        </div>
      )}

      <Card className="mt-6">
        <CardHeader title="Monthly projection" subtitle={`${base.name} · ${base.notes ?? ""}`} action={<PlanBadge />} />
        <PnlTable r={r} />
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Scenarios" subtitle="The base case is read-only. Copy it to explore." />
          <ul className="divide-y divide-line">
            {results.map(({ s, r: sr }) => (
              <li key={s.id}>
                <Link href={`/finance/scenarios/${s.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-canvas/70">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium text-text">
                      {s.name}
                      <Badge tone={s.kind === "base" ? "accent" : s.kind === "downside" ? "danger" : s.kind === "upside" ? "good" : "muted"}>{s.kind}</Badge>
                    </div>
                    <div className="mt-0.5 text-xs text-faint">{s.months.length} months · updated {dateTime(s.updated_at)}</div>
                  </div>
                  <div className="text-right">
                    <div className="tabular text-sm font-semibold">{usd(sr.totals.operating_profit)}</div>
                    <div className="text-[11px] text-faint">profit · {usd(sr.totals.exit_mrr)} MRR</div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader title="Snapshots" subtitle="Frozen inputs and outputs with the calculation version. Can't be edited." />
          {snaps?.length ? (
            <ul className="divide-y divide-line">
              {snaps.map((sn) => (
                <li key={sn.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13px]">
                  <Link href={`/finance/scenarios/${sn.scenario_id}`} className="font-medium hover:underline">{sn.label}</Link>
                  <span className="text-xs text-faint">{scenarios.find((s) => s.id === sn.scenario_id)?.name} · {dateTime(sn.created_at)} · {sn.calc_version}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No snapshots yet">Open a scenario and save a snapshot before sharing numbers, so you can always show exactly what you presented.</Empty>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader title="Compensation on record" subtitle="Founder-only. Changes require approval and an effective date." />
        {comp?.length ? (
          <table className="w-full text-[13px]">
            <tbody className="divide-y divide-line">
              {comp.map((c) => (
                <tr key={c.id}>
                  <td className="px-5 py-2.5 font-medium">{(c.pulse_people as unknown as { name: string } | null)?.name}</td>
                  <td className="px-3 py-2.5 text-muted">{c.kind.replaceAll("_", " ")}</td>
                  <td className="px-3 py-2.5 tabular">{c.amount === null ? "Unknown" : `${c.currency === "CAD" ? "C" : ""}${usd(Number(c.amount))}`} {c.basis}</td>
                  <td className="px-5 py-2.5"><Badge tone={c.status === "confirmed" ? "good" : "warn"}>{c.status}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty title="No compensation records" />
        )}
      </Card>
      <p className="mt-4 text-xs text-faint">Payment events received: {payments ?? 0}. No provider is connected, so none are expected.</p>
    </>
  );
}

function G({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-5 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="tabular font-medium text-text">{value}</dd>
    </div>
  );
}
