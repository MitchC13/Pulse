import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, CalendarDays, Lock, Megaphone, Presentation, Wallet } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getKpiTargets, getPeople } from "@/lib/data";
import { getAttributionCounts, getBudgets, getCampaigns, getPartners, getWorkshops, type ContentItem, type Spend } from "@/lib/ops";
import {
  CAMPAIGN_PIPELINES, CAMPAIGN_STATUS, CHANNELS, CONTENT_STATUS, PLATFORMS, WORKSHOP_KINDS, WORKSHOP_STATUS, addDays, budgetInForce, weekStart,
} from "@/lib/ops-labels";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime, shortDate, todayISO } from "@/lib/format";
import { Avatar, Badge, ButtonLink, Card, CardHeader, Empty, Field, Notice, PageHeader, PlanBadge, Segmented, Stat, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PersonOptions, money } from "@/components/crm-bits";
import { DealCount, LabelBadge, Options, hidden, n, rate } from "@/components/ops-bits";
import { createCampaign, createContent, createWorkshops, moveContent, updateContent, updateWorkshop } from "../ops-actions";

export const metadata: Metadata = { title: "Marketing" };

const TABS = ["campaigns", "content", "workshops"] as const;

export default async function MarketingPage({ searchParams }: PageProps<"/marketing">) {
  const me = await requireMember();
  const sp = await searchParams;
  const tab = TABS.find((t) => t === sp.tab) ?? "campaigns";
  const supabase = await supabaseServer();
  const [campaigns, budgets, workshops, partners, people, counts, targets, spendRes, contentRes] = await Promise.all([
    getCampaigns(), getBudgets("campaign"), getWorkshops(), getPartners(), getPeople(), getAttributionCounts(), getKpiTargets(),
    supabase.from("pulse_campaign_spend").select("*").order("week_start", { ascending: false }),
    supabase.from("pulse_content_items").select("*").order("planned_for", { ascending: true, nullsFirst: false }).limit(1000),
  ]);
  const spend = (spendRes.data ?? []) as Spend[];
  const content = (contentRes.data ?? []) as ContentItem[];
  const seesMoney = me.is_founder || me.role === "marketing";
  const canRun = seesMoney;
  const today = todayISO();
  const month = today.slice(0, 7);

  const spentThisMonth = (c: "USD" | "CAD") => spend.filter((s) => s.currency === c && s.week_start.slice(0, 7) === month).reduce((a, s) => a + s.spend, 0);
  const anySpendThisMonth = spend.some((s) => s.week_start.slice(0, 7) === month);
  const plan = targets.filter((t) => (t.metric_key === "acquisition_ad_spend" || t.metric_key === "recruiting_ad_spend") && t.period === month).reduce((a, t) => a + (t.target ?? 0), 0);
  const hasPlan = targets.some((t) => (t.metric_key === "acquisition_ad_spend" || t.metric_key === "recruiting_ad_spend") && t.period === month);
  const live = campaigns.filter((c) => c.status === "live");
  const weekEnd = addDays(weekStart(today), 6);
  const thisWeek = content.filter((c) => c.planned_for && c.planned_for >= weekStart(today) && c.planned_for <= weekEnd && c.status !== "archived");
  const nextWorkshop = [...workshops].filter((w) => w.status === "scheduled" && w.starts_at >= new Date().toISOString()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];

  return (
    <>
      <PageHeader
        icon={<Megaphone />}
        title="Marketing"
        subtitle="Campaigns, the content calendar and the weekly workshops. Numbers are entered by the team or uploaded from ad platform exports; nothing is synced, posted or spent from here."
        actions={seesMoney ? <ButtonLink href="/marketing/ads"><BarChart3 size={15} /> Meta Ads</ButtonLink> : undefined}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Live campaigns" value={live.length} icon={<Megaphone size={17} />} tile="violet" sub={`${campaigns.length} in total`} href="/marketing" />
        {seesMoney ? (
          <Stat
            label="Spend this month"
            value={anySpendThisMonth ? money(spentThisMonth("USD")) : "None entered"}
            icon={<Wallet size={17} />}
            tile="green"
            sub={
              <span className="inline-flex flex-wrap items-center gap-1.5">
                {spentThisMonth("CAD") > 0 && <span>+ {money(spentThisMonth("CAD"), "CAD")} ·</span>}
                {hasPlan ? <>Plan {money(plan)} <PlanBadge /></> : "No plan figure for this month"}
              </span>
            }
          />
        ) : (
          <Stat label="Spend this month" value={<Lock size={22} className="text-faint" />} icon={<Wallet size={17} />} tile="soft" sub="Founders and marketing only" />
        )}
        <Stat label="Content this week" value={thisWeek.length} icon={<CalendarDays size={17} />} tile="blue" sub={`${thisWeek.filter((c) => c.status === "published").length} published · ${thisWeek.filter((c) => c.status === "in_review").length} in review`} href="/marketing?tab=content" />
        <Stat
          label="Next workshop"
          value={nextWorkshop ? shortDate(nextWorkshop.starts_at.slice(0, 10)) : "None"}
          icon={<Presentation size={17} />}
          tile="pink"
          sub={nextWorkshop ? `${nextWorkshop.title} · ${dateTime(nextWorkshop.starts_at).split(",").pop()?.trim()}` : "Schedule them in Workshops"}
          href="/marketing?tab=workshops"
        />
      </div>

      <div className="mb-5">
        <Segmented
          label="Marketing sections"
          items={[
            { label: "Campaigns", href: "/marketing", active: tab === "campaigns", count: campaigns.length },
            { label: "Content calendar", href: "/marketing?tab=content", active: tab === "content", count: content.filter((c) => c.status !== "archived").length },
            { label: "Workshops", href: "/marketing?tab=workshops", active: tab === "workshops", count: workshops.length },
          ]}
        />
      </div>

      {tab === "campaigns" && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <Card>
            <CardHeader title="Campaigns" subtitle="Each one ties spend, its approved budget and the deals it brought in." />
            {campaigns.length === 0 ? (
              <Empty title="No campaigns yet">{canRun ? "Add the campaigns running in Meta or Google so spend and deals can be tied to them." : "Marketing adds campaigns here."}</Empty>
            ) : (
              <div className="overflow-x-auto border-t border-line">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                      <th className="px-6 py-2 font-medium">Campaign</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      {seesMoney && <th className="px-3 py-2 text-right font-medium">Budget</th>}
                      {seesMoney && <th className="px-3 py-2 text-right font-medium">Spent</th>}
                      <th className="px-3 py-2 font-medium">Deals</th>
                      <th className="px-6 py-2 font-medium">Owner</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {campaigns.map((c) => {
                      const b = budgetInForce(budgets.filter((x) => x.entity_id === c.id), today);
                      const total = spend.filter((s) => s.campaign_id === c.id).reduce((a, s) => a + s.spend, 0);
                      const cnt = counts.campaign[c.id];
                      return (
                        <tr key={c.id} className="align-top">
                          <td className="px-6 py-3">
                            <Link href={`/marketing/campaigns/${c.id}`} className="font-semibold text-text hover:text-accent">{c.name}</Link>
                            <div className="text-xs text-muted">{PLATFORMS[c.platform as keyof typeof PLATFORMS] ?? c.platform} · {CAMPAIGN_PIPELINES[c.pipeline as keyof typeof CAMPAIGN_PIPELINES] ?? c.pipeline}</div>
                          </td>
                          <td className="px-3 py-3"><LabelBadge map={CAMPAIGN_STATUS} value={c.status} />{b.pending && <Badge tone="warn" className="ml-1">Budget pending</Badge>}</td>
                          {seesMoney && <td className="tabular px-3 py-3 text-right">{b.current ? `${money(b.current.amount, b.current.currency)}${b.current.period === "monthly" ? "/mo" : ""}` : <span className="text-faint">None</span>}</td>}
                          {seesMoney && <td className="tabular px-3 py-3 text-right">{spend.some((s) => s.campaign_id === c.id) ? money(total, c.currency) : <span className="text-faint">—</span>}</td>}
                          <td className="px-3 py-3 text-xs text-muted"><DealCount n={cnt?.deals ?? 0} won={cnt?.won ?? 0} href={`/sales?campaign=${c.id}`} /></td>
                          <td className="px-6 py-3"><span className="inline-flex items-center gap-1.5 text-xs"><Avatar name={people.find((p) => p.id === c.owner_person_id)?.name} size={18} />{people.find((p) => p.id === c.owner_person_id)?.name ?? "—"}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <div className="space-y-6">
            {canRun ? (
              <Card>
                <CardHeader title="New campaign" subtitle="Draft first. It can go live once its budget is approved." />
                <ActionForm action={createCampaign} className="space-y-3 border-t border-line px-6 py-4">
                  <Field label="Name" htmlFor="c-name"><input id="c-name" name="name" required maxLength={200} className={inputClass} placeholder="e.g. Acquisition webinar – January" /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Platform" htmlFor="c-plat"><select id="c-plat" name="platform" className={inputClass}><Options map={PLATFORMS} /></select></Field>
                    <Field label="Pipeline" htmlFor="c-pipe"><select id="c-pipe" name="pipeline" className={inputClass}><Options map={CAMPAIGN_PIPELINES} /></select></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Business" htmlFor="c-biz"><select id="c-biz" name="business_id" className={inputClass}><option value="TLD">TLD</option><option value="AGENCY">Agency</option><option value="SHARED">Shared</option></select></Field>
                    <Field label="Currency" htmlFor="c-cur" hint="Spend and budget stay in this currency."><select id="c-cur" name="currency" className={inputClass}><option>USD</option><option>CAD</option></select></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Starts" htmlFor="c-start"><input id="c-start" name="start_date" type="date" className={inputClass} /></Field>
                    <Field label="Ends" htmlFor="c-end"><input id="c-end" name="end_date" type="date" className={inputClass} /></Field>
                  </div>
                  <Field label="Owner" htmlFor="c-owner"><select id="c-owner" name="owner_person_id" defaultValue={me.person_id} className={inputClass}><PersonOptions people={people} roles={["founder", "marketing"]} /></select></Field>
                  <Field label="Platform campaign ID" htmlFor="c-ref" hint="Optional. Typed in; PULSE doesn't connect to the ad account yet."><input id="c-ref" name="external_ref" maxLength={200} className={inputClass} /></Field>
                  <SubmitButton>Create campaign</SubmitButton>
                </ActionForm>
              </Card>
            ) : (
              <Notice tone="accent" title="View only">Founders and marketing add campaigns and see spend.</Notice>
            )}
            <Notice tone="plan" title="No ad account is connected">
              Spend and leads are typed in weekly from Ads Manager. Once Meta read access is approved (see <Link href="/tech" className="underline">Tech</Link>), they&apos;ll come in automatically and be labelled with their sync time.
            </Notice>
          </div>
        </div>
      )}

      {tab === "content" && <ContentTab content={content} people={people} campaigns={campaigns} canRun={canRun} meId={me.person_id} today={today} sp={sp} />}

      {tab === "workshops" && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            <WorkshopFunnel workshops={workshops} counts={counts.workshop} today={today} />
            <Card>
              <CardHeader title="Workshops" subtitle="Tuesdays Acquisition, Thursdays Recruiting. Record the counts after each one; blank means not recorded, not zero." />
              {workshops.length === 0 ? (
                <Empty title="Nothing scheduled">{canRun ? "Schedule the weekly workshops on the right." : "Marketing schedules workshops."}</Empty>
              ) : (
                <ul className="divide-y divide-line border-t border-line">
                  {[...workshops].sort((a, b) => {
                    const fa = a.starts_at >= new Date().toISOString(), fb = b.starts_at >= new Date().toISOString();
                    return fa === fb ? (fa ? a.starts_at.localeCompare(b.starts_at) : b.starts_at.localeCompare(a.starts_at)) : fa ? -1 : 1;
                  }).slice(0, 40).map((w) => {
                    const cnt = counts.workshop[w.id];
                    const past = w.starts_at < new Date().toISOString();
                    return (
                      <li key={w.id} className="px-6 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="tabular w-28 text-xs font-semibold text-ink-3">{dateTime(w.starts_at)}</span>
                          <span className="min-w-0 flex-1 text-sm font-semibold text-text">{w.title}{w.partner_id && <span className="font-normal text-muted"> · with {partners.find((p) => p.id === w.partner_id)?.name}</span>}</span>
                          <LabelBadge map={WORKSHOP_STATUS} value={w.status} />
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 pl-0 text-xs text-muted sm:pl-[120px]">
                          <span>Registered {n(w.registered)}</span>
                          <span>Attended {n(w.attended)}{w.registered && w.attended != null ? ` (${rate(w.attended / w.registered)})` : ""}</span>
                          <span>Calls booked {n(w.booked)}</span>
                          <DealCount n={cnt?.deals ?? 0} won={cnt?.won ?? 0} href={`/sales?workshop=${w.id}`} />
                        </div>
                        <details className="mt-2 sm:pl-[120px]">
                          <summary className="cursor-pointer text-xs font-semibold text-accent">{past && w.status === "scheduled" ? "Record how it went" : "Edit"}</summary>
                          <ActionForm action={updateWorkshop} className="mt-2 space-y-3">
                            {hidden("id", w.id)}
                            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                              <Field label="Status" htmlFor={`w-st-${w.id}`}>
                                <select id={`w-st-${w.id}`} name="status" defaultValue={past && w.status === "scheduled" ? "held" : w.status} className={inputClass}><Options map={WORKSHOP_STATUS} /></select>
                              </Field>
                              <Field label="Registered" htmlFor={`w-r-${w.id}`}><input id={`w-r-${w.id}`} name="registered" inputMode="numeric" defaultValue={w.registered ?? ""} className={inputClass} /></Field>
                              <Field label="Attended" htmlFor={`w-a-${w.id}`}><input id={`w-a-${w.id}`} name="attended" inputMode="numeric" defaultValue={w.attended ?? ""} disabled={!past} className={inputClass} /></Field>
                              <Field label="Calls booked" htmlFor={`w-b-${w.id}`}><input id={`w-b-${w.id}`} name="booked" inputMode="numeric" defaultValue={w.booked ?? ""} disabled={!past} className={inputClass} /></Field>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <Field label="Co-hosted with partner" htmlFor={`w-p-${w.id}`}>
                                <select id={`w-p-${w.id}`} name="partner_id" defaultValue={w.partner_id ?? ""} className={inputClass}><option value="">None</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                              </Field>
                              <Field label="Promoted by campaign" htmlFor={`w-c-${w.id}`}>
                                <select id={`w-c-${w.id}`} name="campaign_id" defaultValue={w.campaign_id ?? ""} className={inputClass}><option value="">None</option>{campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                              </Field>
                            </div>
                            <Field label="Recording link" htmlFor={`w-rec-${w.id}`}><input id={`w-rec-${w.id}`} name="recording_url" defaultValue={w.recording_url ?? ""} className={inputClass} placeholder="https://" /></Field>
                            <Field label="Notes" htmlFor={`w-n-${w.id}`}><textarea id={`w-n-${w.id}`} name="notes" rows={2} defaultValue={w.notes ?? ""} className={inputClass} /></Field>
                            {!past && <p className="text-xs text-faint">Attendance and bookings open once it has started.</p>}
                            <SubmitButton size="sm">Save</SubmitButton>
                          </ActionForm>
                        </details>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </div>
          {canRun ? (
            <Card className="self-start">
              <CardHeader title="Schedule workshops" subtitle="Repeats weekly. Existing ones at the same time are skipped." />
              <ActionForm action={createWorkshops} resetOnSuccess className="space-y-3 border-t border-line px-6 py-4">
                <Field label="Workshop" htmlFor="w-kind"><select id="w-kind" name="kind" className={inputClass}><Options map={WORKSHOP_KINDS} /></select></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="First date" htmlFor="w-date"><input id="w-date" name="date" type="date" required className={inputClass} /></Field>
                  <Field label="Time (Toronto)" htmlFor="w-time"><input id="w-time" name="time" type="time" required defaultValue="12:00" className={inputClass} /></Field>
                </div>
                <Field label="Repeat for how many weeks" htmlFor="w-weeks"><input id="w-weeks" name="weeks" inputMode="numeric" defaultValue="4" className={inputClass} /></Field>
                <Field label="Host" htmlFor="w-host"><select id="w-host" name="host_person_id" className={inputClass}><PersonOptions people={people} /></select></Field>
                <Field label="Title (optional)" htmlFor="w-title"><input id="w-title" name="title" maxLength={200} className={inputClass} placeholder="Defaults to the workshop type" /></Field>
                <SubmitButton>Schedule</SubmitButton>
              </ActionForm>
            </Card>
          ) : (
            <Notice tone="accent" title="Recording counts">Sales and the host can record attendance and bookings. Marketing schedules workshops.</Notice>
          )}
        </div>
      )}
    </>
  );
}

function WorkshopFunnel({ workshops, counts, today }: { workshops: Awaited<ReturnType<typeof getWorkshops>>; counts: Record<string, { deals: number; won: number }>; today: string }) {
  const from = addDays(today, -90);
  const held = workshops.filter((w) => w.status === "held" && w.starts_at.slice(0, 10) >= from);
  const sum = (k: "registered" | "attended" | "booked") => {
    const vals = held.map((w) => w[k]).filter((v): v is number => v != null);
    return vals.length ? vals.reduce((a, b) => a + b, 0) : null;
  };
  const won = held.reduce((a, w) => a + (counts[w.id]?.won ?? 0), 0);
  const steps = [
    { label: "Registered", v: sum("registered") },
    { label: "Attended", v: sum("attended") },
    { label: "Calls booked", v: sum("booked") },
    { label: "Won", v: held.length ? won : null },
  ];
  const max = Math.max(1, ...steps.map((s) => s.v ?? 0));
  return (
    <Card>
      <CardHeader title="Last 90 days" subtitle={`${held.length} workshop${held.length === 1 ? "" : "s"} held. Won counts deals credited to a workshop.`} />
      <div className="grid gap-3 border-t border-line px-6 py-4 sm:grid-cols-4">
        {steps.map((s, i) => (
          <div key={s.label}>
            <div className="text-xs text-muted">{s.label}</div>
            <div className="tabular text-2xl font-extrabold tracking-[-0.03em] text-ink">{n(s.v)}</div>
            <div className="mt-1.5 h-1.5 rounded-full bg-canvas"><div className="h-1.5 rounded-full bg-accent" style={{ width: `${((s.v ?? 0) / max) * 100}%` }} /></div>
            {i > 0 && steps[i - 1].v ? <div className="mt-1 text-[11px] text-faint">{rate((s.v ?? 0) / (steps[i - 1].v as number))} of previous</div> : null}
          </div>
        ))}
      </div>
    </Card>
  );
}

const CONTENT_VIEWS = ["upcoming", "review", "ideas", "published"] as const;

function ContentTab({
  content, people, campaigns, canRun, meId, today, sp,
}: {
  content: ContentItem[]; people: Awaited<ReturnType<typeof getPeople>>; campaigns: Awaited<ReturnType<typeof getCampaigns>>; canRun: boolean; meId: string; today: string;
  sp: Record<string, string | string[] | undefined>;
}) {
  const view = CONTENT_VIEWS.find((v) => v === sp.view) ?? "upcoming";
  const who = (id: string | null) => people.find((p) => p.id === id)?.name ?? "—";
  let list: ContentItem[];
  if (view === "upcoming") list = content.filter((c) => c.planned_for && c.planned_for >= addDays(today, -7) && !["archived", "idea"].includes(c.status));
  else if (view === "review") list = content.filter((c) => c.status === "in_review" || c.status === "drafting");
  else if (view === "ideas") list = content.filter((c) => c.status === "idea" || (!c.planned_for && c.status !== "published" && c.status !== "archived"));
  else list = content.filter((c) => c.status === "published").sort((a, b) => (b.published_on ?? "").localeCompare(a.published_on ?? ""));
  // Group the calendar by week.
  const groups = new Map<string, ContentItem[]>();
  for (const c of list) {
    const k = view === "upcoming" && c.planned_for ? weekStart(c.planned_for) : "all";
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const href = (v: string) => `/marketing?tab=content${v === "upcoming" ? "" : `&view=${v}`}`;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <Card>
        <CardHeader title="Content calendar" subtitle="Idea → draft → review → approved → scheduled → published. Editing approved words sends it back to review." />
        <div className="px-6 pb-4">
          <Segmented
            label="Content view"
            items={[
              { label: "Calendar", href: href("upcoming"), active: view === "upcoming" },
              { label: "Needs review", href: href("review"), active: view === "review", count: content.filter((c) => c.status === "in_review").length },
              { label: "Ideas", href: href("ideas"), active: view === "ideas" },
              { label: "Published", href: href("published"), active: view === "published" },
            ]}
          />
        </div>
        {list.length === 0 ? (
          <Empty title="Nothing here">{view === "upcoming" ? "Give items a planned date to see them on the calendar." : undefined}</Empty>
        ) : (
          [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([wk, items]) => (
            <div key={wk} className="border-t border-line">
              {wk !== "all" && <div className="bg-[#f8f7fe] px-6 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-faint">Week of {shortDate(wk)}{wk === weekStart(today) ? " · this week" : ""}</div>}
              <ul className="divide-y divide-line">
                {items.sort((a, b) => (a.planned_for ?? "").localeCompare(b.planned_for ?? "")).map((c) => (
                  <li key={c.id} className="px-6 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="tabular w-20 text-xs text-muted">{c.status === "published" ? shortDate(c.published_on) : shortDate(c.planned_for)}</span>
                      <span className="min-w-0 flex-1 text-sm font-semibold text-text">{c.title}</span>
                      <Badge tone="muted">{CHANNELS[c.channel as keyof typeof CHANNELS] ?? c.channel}{c.format ? ` · ${c.format}` : ""}</Badge>
                      <LabelBadge map={CONTENT_STATUS} value={c.status} />
                    </div>
                    <div className="mt-0.5 text-xs text-muted sm:pl-[88px]">
                      {who(c.owner_person_id)}{c.pillar ? ` · ${c.pillar}` : ""}
                      {c.approved_at && ` · approved by ${who(c.approved_by)}`}
                      {c.published_url && <> · <a href={c.published_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">View post</a></>}
                    </div>
                    <ContentEditor c={c} people={people} campaigns={campaigns} canRun={canRun} meId={meId} />
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </Card>
      {canRun ? (
        <Card className="self-start">
          <CardHeader title="Add content" />
          <ActionForm action={createContent} resetOnSuccess className="space-y-3 border-t border-line px-6 py-4">
            <Field label="Title" htmlFor="ct-title"><input id="ct-title" name="title" required maxLength={300} className={inputClass} placeholder="e.g. 3 mistakes MLOs make with Meta ads" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Channel" htmlFor="ct-ch"><select id="ct-ch" name="channel" className={inputClass}><Options map={CHANNELS} /></select></Field>
              <Field label="Format" htmlFor="ct-fmt"><input id="ct-fmt" name="format" maxLength={60} className={inputClass} placeholder="Reel, carousel…" /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Planned for" htmlFor="ct-date"><input id="ct-date" name="planned_for" type="date" className={inputClass} /></Field>
              <Field label="Pillar" htmlFor="ct-pillar"><input id="ct-pillar" name="pillar" maxLength={80} className={inputClass} placeholder="Educate, proof…" /></Field>
            </div>
            <Field label="Owner" htmlFor="ct-owner"><select id="ct-owner" name="owner_person_id" defaultValue={meId} className={inputClass}><PersonOptions people={people} /></select></Field>
            <SubmitButton>Add</SubmitButton>
          </ActionForm>
        </Card>
      ) : (
        <Notice tone="accent" title="View only">Founders and marketing add content. If you own an item you can edit it.</Notice>
      )}
    </div>
  );
}

function ContentEditor({ c, people, campaigns, canRun, meId }: { c: ContentItem; people: Awaited<ReturnType<typeof getPeople>>; campaigns: Awaited<ReturnType<typeof getCampaigns>>; canRun: boolean; meId: string }) {
  const canEdit = canRun || c.owner_person_id === meId;
  if (!canEdit) return null;
  const next: Record<string, { to: string; label: string } | null> = {
    idea: { to: "drafting", label: "Start drafting" },
    drafting: { to: "in_review", label: "Send for review" },
    in_review: canRun ? { to: "approved", label: "Approve" } : null,
    approved: c.planned_for ? { to: "scheduled", label: "Mark scheduled" } : null,
    scheduled: { to: "published", label: "Mark published" },
  };
  const step = next[c.status];
  return (
    <div className="mt-2 flex flex-wrap items-start gap-2 sm:pl-[88px]">
      {step && (
        <ActionForm action={moveContent} className="space-y-0">
          {hidden("id", c.id)}
          {hidden("status", step.to)}
          <SubmitButton size="sm" variant="secondary">{step.label}</SubmitButton>
        </ActionForm>
      )}
      <details className="w-full">
        <summary className="cursor-pointer text-xs font-semibold text-accent">Edit details</summary>
        <ActionForm action={updateContent} className="mt-2 space-y-3">
          {hidden("id", c.id)}
          <Field label="Title" htmlFor={`ce-t-${c.id}`}><input id={`ce-t-${c.id}`} name="title" defaultValue={c.title} required maxLength={300} className={inputClass} /></Field>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Field label="Channel" htmlFor={`ce-ch-${c.id}`}><select id={`ce-ch-${c.id}`} name="channel" defaultValue={c.channel} className={inputClass}><Options map={CHANNELS} /></select></Field>
            <Field label="Format" htmlFor={`ce-f-${c.id}`}><input id={`ce-f-${c.id}`} name="format" defaultValue={c.format ?? ""} maxLength={60} className={inputClass} /></Field>
            <Field label="Planned for" htmlFor={`ce-d-${c.id}`}><input id={`ce-d-${c.id}`} name="planned_for" type="date" defaultValue={c.planned_for ?? ""} className={inputClass} /></Field>
            <Field label="Status" htmlFor={`ce-s-${c.id}`}>
              <select id={`ce-s-${c.id}`} name="status" defaultValue={c.status} className={inputClass}>
                {Object.entries(CONTENT_STATUS).filter(([k]) => canRun || !["approved"].includes(k) || c.status === k).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Caption / script" htmlFor={`ce-cap-${c.id}`}><textarea id={`ce-cap-${c.id}`} name="caption" rows={3} defaultValue={c.caption ?? ""} className={inputClass} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Call to action" htmlFor={`ce-cta-${c.id}`}><input id={`ce-cta-${c.id}`} name="cta" defaultValue={c.cta ?? ""} maxLength={500} className={inputClass} /></Field>
            <Field label="Pillar" htmlFor={`ce-p-${c.id}`}><input id={`ce-p-${c.id}`} name="pillar" defaultValue={c.pillar ?? ""} maxLength={80} className={inputClass} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Asset link (Drive, Canva…)" htmlFor={`ce-a-${c.id}`}><input id={`ce-a-${c.id}`} name="asset_url" defaultValue={c.asset_url ?? ""} className={inputClass} placeholder="https://" /></Field>
            <Field label="Published link" htmlFor={`ce-u-${c.id}`}><input id={`ce-u-${c.id}`} name="published_url" defaultValue={c.published_url ?? ""} className={inputClass} placeholder="https://" /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Owner" htmlFor={`ce-o-${c.id}`}><select id={`ce-o-${c.id}`} name="owner_person_id" defaultValue={c.owner_person_id ?? ""} disabled={!canRun} className={inputClass}><PersonOptions people={people} /></select></Field>
            <Field label="Campaign" htmlFor={`ce-c-${c.id}`}><select id={`ce-c-${c.id}`} name="campaign_id" defaultValue={c.campaign_id ?? ""} className={inputClass}><option value="">None</option>{campaigns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          </div>
          <input type="hidden" name="business_id" value={c.business_id} />
          <Field label="Notes" htmlFor={`ce-n-${c.id}`}><textarea id={`ce-n-${c.id}`} name="notes" rows={2} defaultValue={c.notes ?? ""} className={inputClass} /></Field>
          <SubmitButton size="sm">Save</SubmitButton>
        </ActionForm>
      </details>
    </div>
  );
}

