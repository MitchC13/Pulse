import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Megaphone } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getCrm } from "@/lib/crm";
import { getKpiTargets, getPeople, getWorkGraph } from "@/lib/data";
import { getBudgets, getWorkshops, type Campaign, type ContentItem, type Spend } from "@/lib/ops";
import { CAMPAIGN_PIPELINES, CAMPAIGN_STATUS, CHANNELS, CONTENT_STATUS, PLATFORMS, budgetInForce, weekStart } from "@/lib/ops-labels";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime, shortDate, todayISO } from "@/lib/format";
import { Badge, BusinessBadge, Card, CardHeader, Empty, Field, Notice, PageHeader, PlanBadge, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { KeyValue, PersonOptions, money } from "@/components/crm-bits";
import { ProgressBar } from "@/components/task-bits";
import { BudgetPanel, CreditedDeals, LabelBadge, LinkedTasks, Options, hidden, n } from "@/components/ops-bits";
import { deleteSpend, recordSpend, updateCampaign } from "../../../ops-actions";

export const metadata: Metadata = { title: "Campaign" };

export default async function CampaignPage({ params }: PageProps<"/marketing/campaigns/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const me = await requireMember();
  const supabase = await supabaseServer();
  const { data } = await supabase.from("pulse_campaigns").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const c = data as Campaign;
  const [budgets, people, graph, crm, workshops, targets, spendRes, contentRes] = await Promise.all([
    getBudgets("campaign"), getPeople(), getWorkGraph(), getCrm(), getWorkshops(), getKpiTargets(),
    supabase.from("pulse_campaign_spend").select("*").eq("campaign_id", id).order("week_start", { ascending: false }),
    supabase.from("pulse_content_items").select("*").eq("campaign_id", id).order("planned_for"),
  ]);
  const seesMoney = me.is_founder || me.role === "marketing";
  const spend = (spendRes.data ?? []) as Spend[];
  const content = (contentRes.data ?? []) as ContentItem[];
  const rows = budgets.filter((b) => b.entity_id === id);
  const today = todayISO();
  const { current } = budgetInForce(rows, today);
  const month = today.slice(0, 7);
  const spentMonth = spend.filter((s) => s.week_start.slice(0, 7) === month).reduce((a, s) => a + s.spend, 0);
  const spentTotal = spend.reduce((a, s) => a + s.spend, 0);
  const leadsKnown = spend.filter((s) => s.leads != null);
  const leads = leadsKnown.length ? leadsKnown.reduce((a, s) => a + (s.leads ?? 0), 0) : null;
  const deals = crm.opportunities.filter((o) => o.campaign_id === id);
  const won = deals.filter((d) => d.stage === "won").length;
  const pacingBase = current ? (current.period === "monthly" ? spentMonth : spentTotal) : null;
  const pacing = current && pacingBase != null && current.amount > 0 ? pacingBase / current.amount : null;
  const planKey = c.pipeline === "recruiting" ? "recruiting_ad_spend" : "acquisition_ad_spend";
  const plan = targets.find((t) => t.metric_key === planKey && t.period === month);
  const tasks = graph.tasks.filter((t) => t.campaign_id === id);
  const promoted = workshops.filter((w) => w.campaign_id === id);
  const who = (pid: string | null) => people.find((p) => p.id === pid)?.name ?? "—";

  return (
    <>
      <Link href="/marketing" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent"><ArrowLeft size={14} /> Marketing</Link>
      <PageHeader
        icon={<Megaphone />}
        title={c.name}
        subtitle={`${PLATFORMS[c.platform as keyof typeof PLATFORMS] ?? c.platform} · ${CAMPAIGN_PIPELINES[c.pipeline as keyof typeof CAMPAIGN_PIPELINES] ?? c.pipeline} · owned by ${who(c.owner_person_id)}`}
        actions={<span className="flex items-center gap-2"><BusinessBadge id={c.business_id} /><LabelBadge map={CAMPAIGN_STATUS} value={c.status} /></span>}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          {seesMoney ? (
            <Card>
              <CardHeader title="Spend" subtitle={c.platform === "meta" ? `Weekly totals in ${c.currency}. Weeks from a Meta Ads export are filled in by the upload; other weeks are typed in. A blank leads cell means not recorded, not zero.` : `Entered weekly from ${PLATFORMS[c.platform as keyof typeof PLATFORMS] ?? "the platform"} in ${c.currency}. A blank leads cell means not recorded, not zero.`} />
              <div className="grid gap-4 border-t border-line px-6 py-4 sm:grid-cols-4">
                <div><div className="text-xs text-muted">This month</div><div className="tabular text-xl font-extrabold text-ink">{money(spentMonth, c.currency)}</div></div>
                <div><div className="text-xs text-muted">All time</div><div className="tabular text-xl font-extrabold text-ink">{spend.length ? money(spentTotal, c.currency) : "—"}</div></div>
                <div><div className="text-xs text-muted">Cost per lead</div><div className="tabular text-xl font-extrabold text-ink">{leads ? money(leadsKnown.reduce((a, s) => a + s.spend, 0) / leads, c.currency) : "—"}</div></div>
                <div><div className="text-xs text-muted">Cost per won deal</div><div className="tabular text-xl font-extrabold text-ink">{won ? money(spentTotal / won, c.currency) : "—"}</div></div>
              </div>
              {current && pacing != null && (
                <div className="border-t border-line px-6 py-3">
                  <div className="mb-1.5 flex justify-between text-xs text-muted">
                    <span>{current.period === "monthly" ? "This month against the monthly budget" : "Against the total budget"}</span>
                    <span className="tabular">{money(pacingBase, c.currency)} of {money(current.amount, current.currency)}</span>
                  </div>
                  <ProgressBar value={Math.min(1, pacing)} tone={pacing > 1 ? "danger" : pacing > 0.9 ? "warn" : "accent"} />
                  {pacing > 1 && <p className="mt-1.5 text-xs font-semibold text-danger">Over the approved budget. Ask for a change or pause the campaign in the ad platform.</p>}
                </div>
              )}
              {plan && (
                <div className="border-t border-line px-6 py-3 text-xs text-muted">
                  The {month} plan for all {CAMPAIGN_PIPELINES[c.pipeline as keyof typeof CAMPAIGN_PIPELINES]?.toLowerCase() ?? ""} ads is {money(plan.target)} <PlanBadge />
                </div>
              )}
              {spend.length === 0 ? (
                <Empty title="No weeks entered" />
              ) : (
                <div className="overflow-x-auto border-t border-line">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                        <th className="px-6 py-2 font-medium">Week of</th>
                        <th className="px-3 py-2 text-right font-medium">Spend</th>
                        <th className="px-3 py-2 text-right font-medium">Leads</th>
                        <th className="px-3 py-2 font-medium">Note</th>
                        <th className="px-6 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {spend.map((s) => (
                        <tr key={s.id}>
                          <td className="tabular px-6 py-2.5">{shortDate(s.week_start)}</td>
                          <td className="tabular px-3 py-2.5 text-right">{money(s.spend, s.currency)}</td>
                          <td className="tabular px-3 py-2.5 text-right">{n(s.leads)}</td>
                          <td className="px-3 py-2.5 text-xs text-muted">{s.source === "meta_export" ? <Badge tone="accent">From Meta export</Badge> : s.note ?? ""}</td>
                          <td className="px-6 py-2.5 text-right">
                            {s.source === "meta_export" ? (
                              <span className="text-xs text-faint" title="Upload a newer export to change this week">Locked</span>
                            ) : (
                              <ActionForm action={deleteSpend} className="space-y-0">
                                {hidden("id", s.id)}
                                <SubmitButton size="sm" variant="ghost" pendingLabel="…">Remove</SubmitButton>
                              </ActionForm>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">+ Enter a week</summary>
                <ActionForm action={recordSpend} resetOnSuccess className="mt-3 space-y-3">
                  {hidden("campaign_id", id)}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Any day in the week" htmlFor="sp-week" hint="Saved against that week's Monday."><input id="sp-week" name="week" type="date" required max={today} defaultValue={weekStart(today)} className={inputClass} /></Field>
                    <Field label={`Spend (${c.currency})`} htmlFor="sp-amt"><input id="sp-amt" name="spend" inputMode="decimal" required className={inputClass} placeholder="0" /></Field>
                    <Field label="Leads" htmlFor="sp-leads" hint="Blank if unknown."><input id="sp-leads" name="leads" inputMode="numeric" className={inputClass} /></Field>
                  </div>
                  <Field label="Note" htmlFor="sp-note"><input id="sp-note" name="note" maxLength={500} className={inputClass} /></Field>
                  <p className="text-xs text-faint">Entering the same week again replaces it.</p>
                  <SubmitButton size="sm">Save week</SubmitButton>
                </ActionForm>
              </details>
            </Card>
          ) : (
            <Notice tone="accent" title="Spend is private">
              <span className="inline-flex items-center gap-1.5"><Lock size={13} /> Ad spend and budgets are visible to founders and marketing.</span>
            </Notice>
          )}

          <CreditedDeals deals={deals} href={`/sales?campaign=${id}`} what="campaign" />

          <LinkedTasks tasks={tasks} linkType="campaign" linkId={id} people={people} canAssign={me.is_founder} meId={me.person_id} businessId={c.business_id} />

          <Card>
            <CardHeader title="Content and workshops" subtitle="Calendar items and workshops tied to this campaign." />
            {content.length + promoted.length === 0 ? (
              <Empty title="Nothing linked">Pick this campaign on a content item or a workshop.</Empty>
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {content.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2 px-6 py-2.5 text-sm">
                    <span className="tabular w-20 text-xs text-muted">{shortDate(x.planned_for)}</span>
                    <span className="min-w-0 flex-1 font-medium text-text">{x.title}</span>
                    <Badge tone="muted">{CHANNELS[x.channel as keyof typeof CHANNELS] ?? x.channel}</Badge>
                    <LabelBadge map={CONTENT_STATUS} value={x.status} />
                  </li>
                ))}
                {promoted.map((w) => (
                  <li key={w.id} className="flex flex-wrap items-center gap-2 px-6 py-2.5 text-sm">
                    <span className="tabular w-20 text-xs text-muted">{shortDate(w.starts_at.slice(0, 10))}</span>
                    <span className="min-w-0 flex-1 font-medium text-text">{w.title}</span>
                    <span className="text-xs text-muted">{dateTime(w.starts_at).split(",").pop()} · registered {n(w.registered)} · attended {n(w.attended)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          {seesMoney && (
            <BudgetPanel entityType="campaign" entityId={id} rows={rows} currency={c.currency} canPropose={seesMoney} periodChoice />
          )}
          <Card>
            <CardHeader title="Details" />
            <div className="border-t border-line px-6 py-4">
              <KeyValue
                items={[
                  { label: "Runs", value: c.start_date ? `${shortDate(c.start_date)} – ${c.end_date ? shortDate(c.end_date) : "open"}` : "Dates not set" },
                  { label: "Currency", value: c.currency },
                  { label: "Platform ID", value: c.external_ref ?? "—" },
                  { label: "Objective", value: c.objective ?? "—" },
                ]}
              />
              {c.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{c.notes}</p>}
            </div>
            {seesMoney && (
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">Edit campaign</summary>
                <ActionForm action={updateCampaign} className="mt-3 space-y-3">
                  {hidden("id", id)}
                  <Field label="Name" htmlFor="ec-name"><input id="ec-name" name="name" defaultValue={c.name} required maxLength={200} className={inputClass} /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Status" htmlFor="ec-status" hint="Live needs an approved budget."><select id="ec-status" name="status" defaultValue={c.status} className={inputClass}><Options map={CAMPAIGN_STATUS} /></select></Field>
                    <Field label="Currency" htmlFor="ec-cur" hint="Locked once spend or a budget exists."><select id="ec-cur" name="currency" defaultValue={c.currency} className={inputClass}><option>USD</option><option>CAD</option></select></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Platform" htmlFor="ec-plat"><select id="ec-plat" name="platform" defaultValue={c.platform} className={inputClass}><Options map={PLATFORMS} /></select></Field>
                    <Field label="Pipeline" htmlFor="ec-pipe"><select id="ec-pipe" name="pipeline" defaultValue={c.pipeline} className={inputClass}><Options map={CAMPAIGN_PIPELINES} /></select></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Starts" htmlFor="ec-start"><input id="ec-start" name="start_date" type="date" defaultValue={c.start_date ?? ""} className={inputClass} /></Field>
                    <Field label="Ends" htmlFor="ec-end"><input id="ec-end" name="end_date" type="date" defaultValue={c.end_date ?? ""} className={inputClass} /></Field>
                  </div>
                  <Field label="Business" htmlFor="ec-biz"><select id="ec-biz" name="business_id" defaultValue={c.business_id} className={inputClass}><option value="TLD">TLD</option><option value="AGENCY">Agency</option><option value="SHARED">Shared</option></select></Field>
                  <Field label="Owner" htmlFor="ec-owner"><select id="ec-owner" name="owner_person_id" defaultValue={c.owner_person_id ?? ""} className={inputClass}><PersonOptions people={people} roles={["founder", "marketing"]} /></select></Field>
                  <Field label="Objective" htmlFor="ec-obj"><input id="ec-obj" name="objective" defaultValue={c.objective ?? ""} maxLength={300} className={inputClass} /></Field>
                  <Field label="Platform campaign ID" htmlFor="ec-ref"><input id="ec-ref" name="external_ref" defaultValue={c.external_ref ?? ""} maxLength={200} className={inputClass} /></Field>
                  <Field label="Notes" htmlFor="ec-notes"><textarea id="ec-notes" name="notes" rows={3} defaultValue={c.notes ?? ""} className={inputClass} /></Field>
                  <SubmitButton size="sm">Save</SubmitButton>
                </ActionForm>
              </details>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
