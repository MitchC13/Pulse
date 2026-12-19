import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, BarChart3, Lock, MousePointerClick, Upload, UserCheck, Users, Wallet } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getKpiTargets, getPeople } from "@/lib/data";
import { getBudgets, type Campaign } from "@/lib/ops";
import { CAMPAIGN_PIPELINES, CAMPAIGN_STATUS, budgetInForce } from "@/lib/ops-labels";
import { supabaseServer } from "@/lib/supabase/server";
import { shortDate, todayISO } from "@/lib/format";
import { Badge, ButtonLink, Card, CardHeader, Empty, Notice, PageHeader, PlanBadge, Segmented, Stat } from "@/components/ui";
import { money } from "@/components/crm-bits";
import { LabelBadge, n, rate } from "@/components/ops-bits";
import { ProgressBar } from "@/components/task-bits";
import { DailySpendChart } from "@/components/ads-chart";

export const metadata: Metadata = { title: "Meta Ads" };

type ByCampaign = { campaign_id: string; currency: string; days: number; spend: number; impressions: number | null; clicks: number | null; leads: number | null };
type Summary = { first_day: string | null; last_day: string | null; by_campaign: ByCampaign[]; by_day: { day: string; currency: string; spend: number }[]; won: Record<string, number> };
type ImportRow = { id: string; file_name: string; currency: string; date_from: string; date_to: string; summary: { days?: { new: number; revised: number } }; imported_by: string | null; created_at: string };

const STALE_DAYS = 7;
const addMonths = (ym: string, k: number) => {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + k, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const lastOfMonth = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const monthLabel = (ym: string) => new Date(`${ym}-01T12:00:00Z`).toLocaleDateString("en-CA", { month: "long", year: "numeric", timeZone: "UTC" });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

export default async function MetaAdsPage({ searchParams }: PageProps<"/marketing/ads">) {
  const me = await requireMember();
  const seesMoney = me.is_founder || me.role === "marketing";
  const back = <Link href="/marketing" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent"><ArrowLeft size={14} /> Marketing</Link>;
  if (!seesMoney) {
    return (
      <>
        {back}
        <PageHeader icon={<BarChart3 />} title="Meta Ads" />
        <Notice tone="accent" title="Founders and marketing only"><span className="inline-flex items-center gap-1.5"><Lock size={13} /> Ad spend and results are visible to founders and marketing.</span></Notice>
      </>
    );
  }

  const sp = await searchParams;
  const today = todayISO();
  const supabase = await supabaseServer();
  // First call finds the data range; the month defaults to the latest month with data.
  const probe = await supabase.rpc("pulse_meta_ads_summary", { p_from: today, p_to: today });
  const range = (probe.data ?? { first_day: null, last_day: null }) as Pick<Summary, "first_day" | "last_day">;
  const asked = typeof sp.month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : null;
  const month = asked ?? (range.last_day ?? today).slice(0, 7);
  const from = `${month}-01`;
  const to = lastOfMonth(month);

  const [sumRes, campRes, budgets, targets, people, importsRes] = await Promise.all([
    supabase.rpc("pulse_meta_ads_summary", { p_from: from, p_to: to }),
    supabase.from("pulse_campaigns").select("*").eq("platform", "meta"),
    getBudgets("campaign"),
    getKpiTargets(),
    getPeople(),
    supabase.from("pulse_ad_imports").select("id, file_name, currency, date_from, date_to, summary, imported_by, created_at").order("created_at", { ascending: false }).limit(8),
  ]);
  const s = (sumRes.data ?? { first_day: null, last_day: null, by_campaign: [], by_day: [], won: {} }) as Summary;
  const campaigns = (campRes.data ?? []) as Campaign[];
  const imports = (importsRes.data ?? []) as ImportRow[];
  const camp = (id: string) => campaigns.find((c) => c.id === id);

  const header = (
    <PageHeader
      icon={<BarChart3 />}
      title="Meta Ads"
      subtitle="Results from Ads Manager exports uploaded by the team. Read-only: PULSE never connects to Meta, and never changes, pauses or spends anything there."
      actions={<ButtonLink href="/marketing/ads/import" variant="primary"><Upload size={15} /> Upload an export</ButtonLink>}
    />
  );

  const failed = probe.error ?? sumRes.error;
  if (failed) {
    return (
      <>
        {back}
        {header}
        <Notice tone="danger" title="Couldn't load Meta results">{failed.message}</Notice>
      </>
    );
  }

  if (!s.first_day) {
    return (
      <>
        {back}
        {header}
        <Card>
          <Empty title="No Meta results yet" action={<ButtonLink href="/marketing/ads/import" variant="primary"><Upload size={15} /> Upload an export</ButtonLink>}>
            Export the Campaigns tab from Ads Manager, broken down by day, and upload the CSV. Spend, clicks and leads then show here,
            on each campaign and in Reports, and the cost per customer works out from the deals credited to each campaign.
          </Empty>
        </Card>
      </>
    );
  }

  // One ad account reports in one currency; if two ever appear, each is shown on its own, never added together.
  const currencies = [...new Set(s.by_campaign.map((r) => r.currency))];
  const cur = currencies.sort((a, b) => sumBy(s.by_campaign.filter((r) => r.currency === b), "spend") - sumBy(s.by_campaign.filter((r) => r.currency === a), "spend"))[0] ?? "USD";
  const rows = s.by_campaign.filter((r) => r.currency === cur);
  const other = currencies.filter((c) => c !== cur);

  const spend = sumBy(rows, "spend");
  const leadsKnown = rows.every((r) => r.leads !== null);
  const leads = leadsKnown ? sumBy(rows, "leads") : null;
  const leadsPartial = !leadsKnown && rows.some((r) => r.leads !== null);
  const won = rows.reduce((a, r) => a + (s.won[r.campaign_id] ?? 0), 0);
  const cac = won > 0 ? spend / won : null;
  const ceiling = targets.find((t) => t.metric_key === "paid_cac" && t.period === month)?.target ?? null;
  const cacCompared = cur === "USD" && ceiling != null && cac != null;
  const impressions = rows.every((r) => r.impressions !== null) ? sumBy(rows, "impressions") : null;
  const clicks = rows.every((r) => r.clicks !== null) ? sumBy(rows, "clicks") : null;

  const planFor = (key: string) => targets.find((t) => t.metric_key === key && t.period === month)?.target ?? null;
  const funnels = [
    { key: "acquisition", label: "Acquisition", plan: planFor("acquisition_ad_spend") },
    { key: "recruiting", label: "Recruiting", plan: planFor("recruiting_ad_spend") },
  ].map((f) => ({ ...f, spend: sumBy(rows.filter((r) => camp(r.campaign_id)?.pipeline === f.key), "spend") }));
  const hasPlan = funnels.some((f) => f.plan != null);

  const noBudget = rows.filter((r) => r.spend > 0 && !budgetInForce(budgets.filter((b) => b.entity_id === r.campaign_id), today).current);
  const stale = s.last_day ? daysBetween(s.last_day, today) > STALE_DAYS : false;

  const months: string[] = [];
  for (let m = (s.last_day ?? today).slice(0, 7); m >= s.first_day.slice(0, 7) && months.length < 12; m = addMonths(m, -1)) months.push(m);
  if (!months.includes(month)) months.unshift(month);

  return (
    <>
      {back}
      {header}

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Month" items={months.map((m) => ({ label: monthLabel(m), href: `/marketing/ads?month=${m}`, active: m === month }))} />
        <span className="text-xs text-muted">Data in PULSE: {shortDate(s.first_day)} – {shortDate(s.last_day)} · {cur}</span>
      </div>

      {stale && (
        <div className="mb-5">
          <Notice tone="warn" title="Results are getting old">
            The latest day in PULSE is {shortDate(s.last_day)}. Upload a newer export so spend and cost per customer stay current.
          </Notice>
        </div>
      )}
      {other.length > 0 && (
        <div className="mb-5">
          <Notice tone="accent">Some campaigns report in {other.join(", ")}. They&apos;re left out of these totals (nothing is converted) and listed on their campaign pages.</Notice>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={`Spend · ${monthLabel(month)}`} value={money(spend, cur)} icon={<Wallet size={17} />} tile="green" sub={`${rows.length} campaign${rows.length === 1 ? "" : "s"} · ${n(impressions)} impressions`} />
        <Stat
          label="Leads"
          value={leads === null ? "Unknown" : n(leads)}
          icon={<Users size={17} />}
          tile="blue"
          sub={leads === null ? (leadsPartial ? "Some campaigns' exports had no lead column" : "The exports had no lead column") : `Cost per lead ${leads > 0 ? money(spend / leads, cur) : "—"}`}
        />
        <Stat label="Link clicks" value={n(clicks)} icon={<MousePointerClick size={17} />} tile="violet" sub={clicks != null && impressions ? `Click-through ${rate(clicks / impressions)}` : "—"} />
        <Stat
          label="Ad cost per customer"
          value={cac == null ? "—" : money(cac, cur)}
          icon={<UserCheck size={17} />}
          tile={cacCompared ? (cac! > ceiling! ? "pink" : "green") : "soft"}
          sub={
            <span className="inline-flex flex-wrap items-center gap-1.5">
              {won === 0 ? "No won deals credited to these campaigns yet" : `${won} won deal${won === 1 ? "" : "s"} credited`}
              {ceiling != null && (cur === "USD" ? <> · ceiling {money(ceiling)} <PlanBadge /></> : <> · ceiling is in USD, not compared</>)}
            </span>
          }
        />
      </div>
      {cacCompared && cac! > ceiling! && (
        <div className="-mt-2 mb-6">
          <Notice tone="danger" title="Over the cost-per-customer ceiling">
            {money(cac)} per customer against a {money(ceiling)} ceiling this month. Review spend and lead quality. PULSE won&apos;t change anything in Meta.
          </Notice>
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Spend by day" subtitle={`${monthLabel(month)}, in ${cur}. Hover a bar for the amount.`} />
            <div className="border-t border-line px-6 py-4">
              <DailySpendChart month={month} currency={cur} days={s.by_day.filter((d) => d.currency === cur)} />
            </div>
          </Card>

        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Spend against plan" subtitle={`${monthLabel(month)} · the Q1 ad spend plan`} />
            <div className="space-y-4 border-t border-line px-6 py-4">
              {!hasPlan ? (
                <p className="text-sm text-muted">No plan figure for this month.</p>
              ) : cur !== "USD" ? (
                <p className="text-sm text-muted">The plan is in USD and this account reports in {cur}, so they aren&apos;t compared (nothing is converted).</p>
              ) : (
                funnels.map((f) => (
                  <div key={f.key}>
                    <div className="mb-1.5 flex justify-between text-xs text-muted">
                      <span className="font-semibold text-text">{f.label}</span>
                      <span className="tabular">{money(f.spend)} of {f.plan != null ? money(f.plan) : "—"} <PlanBadge /></span>
                    </div>
                    {f.plan != null && f.plan > 0 && <ProgressBar value={f.spend / f.plan} tone={f.spend > f.plan ? "danger" : f.spend > f.plan * 0.9 ? "warn" : "accent"} />}
                  </div>
                ))
              )}
              <p className="text-[11px] text-faint">Meta spend only. Spend typed in by hand for other platforms isn&apos;t included here.</p>
            </div>
          </Card>

          {noBudget.length > 0 && (
            <Notice tone="warn" title="Spending without an approved budget">
              {noBudget.map((r, i) => (
                <span key={r.campaign_id}>{i > 0 && ", "}<Link href={`/marketing/campaigns/${r.campaign_id}`} className="font-semibold underline">{camp(r.campaign_id)?.name}</Link></span>
              ))}{" "}
              {noBudget.length === 1 ? "is" : "are"} spending in Meta with no approved budget in PULSE. Ask for one on the campaign page.
            </Notice>
          )}

          <Card>
            <CardHeader title="Uploads" subtitle="Each export, newest first." />
            <ul className="divide-y divide-line border-t border-line">
              {imports.map((i) => (
                <li key={i.id} className="px-6 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-text" title={i.file_name}>{i.file_name}</span>
                    <span className="shrink-0 text-xs text-muted">{shortDate(i.created_at)}</span>
                  </div>
                  <div className="text-xs text-muted">
                    {shortDate(i.date_from)} – {shortDate(i.date_to)} · {people.find((p) => p.id === i.imported_by)?.name ?? "—"}
                    {i.summary?.days ? ` · ${i.summary.days.new} new, ${i.summary.days.revised} revised days` : ""}
                  </div>
                </li>
              ))}
            </ul>
            <p className="border-t border-line px-6 py-3 text-xs text-muted">
              Live connection to Meta: not set up (see Tech → Integrations). Uploading exports works without it.
            </p>
          </Card>
        </div>
      </div>

      <div className="mt-6">
        <Card>
          <CardHeader title="Campaigns" subtitle="Customers are deals credited to the campaign and won this month. Blank leads mean the export didn't say." />
          {rows.length === 0 ? (
            <Empty title={`Nothing for ${monthLabel(month)}`}>Upload an export that covers this month.</Empty>
          ) : (
            <div className="overflow-x-auto border-t border-line">
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                    <th className="px-6 py-2 font-medium">Campaign</th>
                    <th className="px-3 py-2 text-right font-medium">Spend</th>
                    <th className="px-3 py-2 text-right font-medium">Impr.</th>
                    <th className="px-3 py-2 text-right font-medium">Clicks</th>
                    <th className="px-3 py-2 text-right font-medium">CTR</th>
                    <th className="px-3 py-2 text-right font-medium">Leads</th>
                    <th className="px-3 py-2 text-right font-medium">Per lead</th>
                    <th className="px-3 py-2 text-right font-medium">Won</th>
                    <th className="px-6 py-2 text-right font-medium">Per customer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((r) => {
                    const c = camp(r.campaign_id);
                    const w = s.won[r.campaign_id] ?? 0;
                    const b = budgetInForce(budgets.filter((x) => x.entity_id === r.campaign_id), today).current;
                    const over = b && b.period === "monthly" && b.currency === cur && r.spend > b.amount;
                    return (
                      <tr key={r.campaign_id} className="align-top">
                        <td className="px-6 py-3">
                          <Link href={`/marketing/campaigns/${r.campaign_id}`} className="font-semibold text-text hover:text-accent">{c?.name ?? "Campaign"}</Link>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                            {CAMPAIGN_PIPELINES[c?.pipeline as keyof typeof CAMPAIGN_PIPELINES] ?? c?.pipeline}
                            {c && <LabelBadge map={CAMPAIGN_STATUS} value={c.status} />}
                            {!b && r.spend > 0 && <Badge tone="warn">No approved budget</Badge>}
                            {over && <Badge tone="danger">Over monthly budget</Badge>}
                          </div>
                        </td>
                        <td className="tabular px-3 py-3 text-right font-semibold">{money(r.spend, cur)}</td>
                        <td className="tabular px-3 py-3 text-right">{n(r.impressions)}</td>
                        <td className="tabular px-3 py-3 text-right">{n(r.clicks)}</td>
                        <td className="tabular px-3 py-3 text-right">{r.clicks != null && r.impressions ? rate(r.clicks / r.impressions) : "—"}</td>
                        <td className="tabular px-3 py-3 text-right">{r.leads == null ? <span className="text-faint">Unknown</span> : n(r.leads)}</td>
                        <td className="tabular px-3 py-3 text-right">{r.leads ? money(r.spend / r.leads, cur) : "—"}</td>
                        <td className="tabular px-3 py-3 text-right">{w}</td>
                        <td className="tabular px-6 py-3 text-right">{w ? money(r.spend / w, cur) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}

function sumBy<T>(rows: T[], k: keyof T): number {
  return rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);
}
