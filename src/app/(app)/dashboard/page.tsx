import type { Metadata } from "next";
import {
  BriefcaseBusiness, CalendarRange, CircleDollarSign, Cpu, Handshake, LayoutDashboard, Megaphone, PartyPopper, Repeat, UsersRound, Wrench,
} from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getKpiTargets, getPendingApprovalCount, getWorkGraph } from "@/lib/data";
import { funnelMetrics, getCrm } from "@/lib/crm";
import { getAttributionCounts, getEvents, getPartners, getTools, getWorkshops, type ContentItem, type Spend } from "@/lib/ops";
import { summarizeCollected, type CollectedRow } from "@/lib/collected";
import { supabaseServer } from "@/lib/supabase/server";
import { num, pct, shortDate, todayISO, usd } from "@/lib/format";
import {
  PERIODS, firstPlanMonth, inPeriod, monthlyValue, parsePeriod, periodRange, planValue, recentMonths, shortMonth, sumByCurrency,
} from "@/lib/dashboard";
import { Big, Box, MiniBars, NoActuals, PlanLine, Row, SERIES_BLUE, SERIES_ORANGE, money } from "@/components/dashboard-bits";
import { FounderOnlyBadge, Notice, PageHeader, Segmented } from "@/components/ui";

export const metadata: Metadata = { title: "Dashboard" };

const OPEN_ENGAGEMENT = new Set(["onboarding", "active"]);
const COACHING = ["TLD-COACH", "TLD-RCOACH"];

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const me = await requireMember();
  const sp = await searchParams;
  const today = todayISO();
  const period = periodRange(parsePeriod(sp.period), today);
  const seesSpend = me.is_founder || me.role === "marketing";
  const supabase = await supabaseServer();

  // Everything is read as the signed-in person: row-level security decides what comes back,
  // and founder-only boxes are not built at all for anyone else.
  const [crm, graph, kpis, approvals, workshops, partners, events, counts, tools, contentRes, spendRes, collectedRes] = await Promise.all([
    getCrm(),
    getWorkGraph(),
    getKpiTargets(),
    getPendingApprovalCount(),
    getWorkshops(),
    getPartners(),
    getEvents(),
    getAttributionCounts(),
    getTools(),
    supabase.from("pulse_content_items").select("status,published_on").limit(5000),
    seesSpend ? supabase.from("pulse_campaign_spend").select("week_start,spend,currency,leads") : Promise.resolve({ data: [] }),
    me.is_founder ? supabase.rpc("pulse_collected_summary") : Promise.resolve({ data: null }),
  ]);

  const planStart = firstPlanMonth(kpis);
  const noPlan = planStart && planStart > period.months.at(-1)! ? `No plan yet · plan starts ${shortMonth(planStart)} ${planStart.slice(0, 4)}` : "No plan target for this period";
  const plan = (keys: string | string[], mode: "sum" | "last") => planValue(kpis, keys, period.months, mode);
  const chartMonths = recentMonths(today, 6);

  // ------------------------------------------------------------------ revenue (founders)
  const colData = (collectedRes.data ?? { rows: [], customers: 0, first: null }) as { rows: CollectedRow[]; customers: number; first: string | null };
  const collectedRows = colData.rows.map((x) => ({ ...x, amount: Number(x.amount), payments: Number(x.payments) }));
  const collected = summarizeCollected(collectedRows, today, { customers: Number(colData.customers ?? 0), first: colData.first });
  const collectedInPeriod = sumByCurrency(collectedRows.filter((r) => period.months.includes(r.month)).map((r) => ({ amount: r.amount, currency: r.currency })));
  const collectedCurrencies = Object.keys(collectedInPeriod).sort();
  const revenueSeries = (["USD", "CAD"] as const)
    .filter((c) => collected.currencies.includes(c))
    .map((c) => ({ currency: c, values: chartMonths.map((m) => collected.months.find((x) => x.month === m)?.byCurrency[c] ?? null) }));

  // Contracted recurring revenue: open monthly or annual engagements, per currency.
  const recurring = crm.engagements.filter((e) => OPEN_ENGAGEMENT.has(e.status) && monthlyValue(e.billing, e.sold_amount) > 0);
  const mrr = sumByCurrency(recurring.map((e) => ({ amount: monthlyValue(e.billing, e.sold_amount), currency: e.currency })));
  const mrrCurrencies = Object.keys(mrr).sort();

  // ------------------------------------------------------------------ sales
  const oppsInPeriod = crm.opportunities.filter((o) => inPeriod(o.created_at, period));
  const funnel = funnelMetrics(oppsInPeriod, crm.heldIds);
  const wonInPeriod = crm.opportunities.filter((o) => o.stage === "won" && inPeriod(o.closed_at, period));
  const openAll = funnelMetrics(crm.opportunities, crm.heldIds);
  const wonByMonth = chartMonths.map((m) => crm.opportunities.filter((o) => o.stage === "won" && o.closed_at?.startsWith(m)).length);
  const overdueNext = crm.opportunities.filter((o) => o.nextOverdue).length;

  // ------------------------------------------------------------------ marketing
  const workshopsHeld = workshops.filter((w) => w.status === "held" && inPeriod(w.starts_at, period));
  const sumOf = (xs: (number | null)[]) => (xs.some((x) => x !== null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null);
  const registered = sumOf(workshopsHeld.map((w) => w.registered));
  const attended = sumOf(workshopsHeld.map((w) => w.attended));
  const bookedFromWorkshops = sumOf(workshopsHeld.map((w) => w.booked));
  const published = ((contentRes.data ?? []) as Pick<ContentItem, "status" | "published_on">[]).filter((c) => c.status === "published" && inPeriod(c.published_on, period)).length;
  const spendRows = ((spendRes.data ?? []) as Pick<Spend, "week_start" | "spend" | "currency" | "leads">[]).filter((s) => inPeriod(s.week_start, period));
  const spend = sumByCurrency(spendRows.map((s) => ({ amount: Number(s.spend), currency: s.currency })));
  const spendCurrencies = Object.keys(spend).sort();

  // ------------------------------------------------------------------ clients and ascension
  const openEng = crm.engagements.filter((e) => OPEN_ENGAGEMENT.has(e.status));
  const activeClients = new Set(openEng.map((e) => e.account_id)).size;
  const coachingMembers = openEng.filter((e) => COACHING.includes(e.offer_id)).length;
  const seoAccounts = openEng.filter((e) => e.offer_id === "AG-SEO").length;
  const newEngagements = crm.engagements.filter((e) => inPeriod(e.start_date, period)).length;
  const offersPerClient = new Map<string, Set<string>>();
  for (const e of crm.engagements.filter((x) => x.status !== "cancelled")) {
    const set = offersPerClient.get(e.account_id) ?? new Set<string>();
    set.add(e.offer_id);
    offersPerClient.set(e.account_id, set);
  }
  const ascended = [...offersPerClient.values()].filter((s) => s.size >= 2).length;
  const paused = crm.engagements.filter((e) => e.status === "paused").length;

  // ------------------------------------------------------------------ delivery
  const onboarding = crm.engagements.filter((e) => e.status === "onboarding").length;
  const deliveryTasks = graph.tasks.filter((t) => t.engagement_id && t.state !== "done" && t.state !== "cancelled");
  const deliveryOverdue = deliveryTasks.filter((t) => t.overdue).length;
  const deliveryBlocked = deliveryTasks.filter((t) => t.state === "blocked").length;

  // ------------------------------------------------------------------ roadmap
  const required = graph.tasks.filter((t) => t.required && t.state !== "cancelled" && !t.engagement_id);
  const requiredDone = required.filter((t) => t.state === "done").length;
  const blocked = graph.tasks.filter((t) => t.state === "blocked").length;
  const overdue = graph.tasks.filter((t) => t.overdue && t.state !== "blocked").length;
  const nextMilestone = graph.milestones.find((m) => m.due_date && m.due_date >= today) ?? null;

  // ------------------------------------------------------------------ partners and events
  const partnersLive = partners.filter((p) => p.status === "pilot" || p.status === "active").length;
  const partnersTalking = partners.filter((p) => p.status === "discovery" || p.status === "negotiating").length;
  const partnerDeals = Object.values(counts.partner).reduce((a, c) => ({ deals: a.deals + c.deals, won: a.won + c.won }), { deals: 0, won: 0 });
  const upcoming = events.filter((e) => e.starts_at && e.starts_at.slice(0, 10) >= today && e.status !== "cancelled").sort((a, b) => a.starts_at!.localeCompare(b.starts_at!));
  const eventsInPeriod = events.filter((e) => inPeriod(e.starts_at, period) && e.status !== "cancelled").length;

  // ------------------------------------------------------------------ tech
  const byState = (s: string[]) => tools.integrations.filter((i) => s.includes(i.state)).length;
  const connected = byState(["connected"]);
  const needsAttention = byState(["stale", "error"]);
  const sandbox = byState(["sandbox"]);
  const notConnected = byState(["not_connected", "disabled"]);

  const count = (v: number) => num(v);
  const plural = (v: number, word: string) => `${num(v)} ${word}${v === 1 ? "" : "s"}`;
  const usdFmt = (v: number) => usd(v);

  return (
    <>
      <PageHeader
        icon={<LayoutDashboard />}
        title="Dashboard"
        subtitle={
          <>
            The whole company in one place, for <span className="font-medium text-ink">{period.label}</span>. Every box links to the page behind its numbers.
            {!me.is_founder && " Money boxes are founder-only, so you won't see them."}
          </>
        }
        actions={<Segmented label="Period" items={PERIODS.map((p) => ({ label: p.label, href: p.id === "month" ? "/dashboard" : `/dashboard?period=${p.id}`, active: p.id === period.kind }))} />}
      />

      {!me.is_founder && (
        <div className="mb-6">
          <Notice tone="accent" title="What you see here">Sales and customer numbers include only the deals and customers you can open in PULSE.</Notice>
        </div>
      )}

      {me.is_founder && (
        <section aria-label="Money" className="mb-8 grid gap-5 lg:grid-cols-3">
          <Box
            title="Revenue collected"
            icon={<CircleDollarSign size={16} />}
            tile="violet"
            href="/finance"
            linkLabel="Finance"
            badge={<FounderOnlyBadge />}
            className="lg:col-span-2"
            footer="Confirmed payments only. CAD and USD are kept separate, never converted. LendMate's ~$50k CAD a month isn't tracked in PULSE yet."
          >
            <div className="flex flex-wrap gap-x-10 gap-y-3">
              {collectedCurrencies.length ? (
                collectedCurrencies.map((c) => <Big key={c} value={money(collectedInPeriod[c], c)} sub={`${c} collected · ${period.label}`} />)
              ) : (
                <Big value="—" sub={`No confirmed payments in ${period.label}`} />
              )}
            </div>
            <PlanLine plan={plan("gross_collections", "sum")} format={usdFmt} noPlanNote={noPlan} />
            {revenueSeries.length ? (
              <div className={revenueSeries.length > 1 ? "grid gap-4 sm:grid-cols-2" : ""}>
                {revenueSeries.map((s, i) => (
                  <MiniBars key={s.currency} months={chartMonths} values={s.values} color={i === 0 ? SERIES_BLUE : SERIES_ORANGE} format={(v) => money(v, s.currency)} label={`${s.currency} collected, last 6 months`} />
                ))}
              </div>
            ) : (
              <NoActuals>No payments recorded yet. Record or import payments on the Finance and Customers pages and the trend appears here.</NoActuals>
            )}
          </Box>

          <Box title="Recurring revenue" icon={<Repeat size={16} />} tile="green" href="/customers" linkLabel="Customers" badge={<FounderOnlyBadge />}>
            <div className="flex flex-wrap gap-x-8 gap-y-3">
              {mrrCurrencies.length ? (
                mrrCurrencies.map((c) => <Big key={c} value={money(mrr[c], c)} sub={`${c} a month, contracted`} />)
              ) : (
                <Big value="—" sub="No active recurring clients recorded" />
              )}
            </div>
            <Row label="Recurring clients" value={count(recurring.length)} />
            <PlanLine plan={plan("exit_mrr", "last")} format={usdFmt} noPlanNote={noPlan} />
            <NoActuals>Counts active monthly and annual engagements. Billing systems aren&apos;t connected, so this is what&apos;s recorded, not what was charged.</NoActuals>
          </Box>
        </section>
      )}

      <section aria-label="Operations" className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Box title="Sales and pipeline" icon={<BriefcaseBusiness size={16} />} tile="blue" href="/sales" linkLabel="Sales">
          <Big value={count(wonInPeriod.length)} sub={`Deals won · ${period.label}`} />
          <div className="space-y-1.5">
            <Row label="New deals this period" value={count(oppsInPeriod.length)} />
            <Row label="Calls held (of those)" value={count(funnel.held)} />
            <Row label="Close rate (of those)" value={funnel.closeRate === null ? "Unknown" : pct(funnel.closeRate)} tone={funnel.closeRate === null ? "muted" : undefined} />
            <Row label="Open pipeline now" value={`${count(openAll.open)} · ${usd(openAll.pipelineValue)}`} />
            {overdueNext > 0 && <Row label="Next steps overdue" value={count(overdueNext)} tone="danger" />}
          </div>
          <PlanLine plan={plan(["acquisition_installs", "recruiting_installs"], "sum")} format={(v) => plural(v, "install")} noPlanNote={noPlan} />
          <MiniBars months={chartMonths} values={wonByMonth} color={SERIES_BLUE} format={(v) => `${num(v)} won`} label="Deals won, last 6 months" />
        </Box>

        <Box title="Marketing" icon={<Megaphone size={16} />} tile="pink" href="/marketing" linkLabel="Marketing">
          <Big value={count(workshopsHeld.length)} sub={`Workshops held · ${period.label}`} />
          <div className="space-y-1.5">
            <Row label="Registered" value={registered === null ? "Not recorded" : num(registered)} tone={registered === null ? "muted" : undefined} />
            <Row label="Attended" value={attended === null ? "Not recorded" : num(attended)} tone={attended === null ? "muted" : undefined} />
            <Row label="Calls booked from workshops" value={bookedFromWorkshops === null ? "Not recorded" : num(bookedFromWorkshops)} tone={bookedFromWorkshops === null ? "muted" : undefined} />
            <Row label="Content published" value={count(published)} />
            {seesSpend && (
              <Row
                label="Ad spend"
                href="/marketing/ads"
                value={spendCurrencies.length ? spendCurrencies.map((c) => money(spend[c], c)).join(" + ") : "None recorded"}
                tone={spendCurrencies.length ? undefined : "muted"}
              />
            )}
          </div>
          <PlanLine plan={plan(["acquisition_workshops", "recruiting_workshops"], "sum")} format={(v) => plural(v, "workshop")} noPlanNote={noPlan} />
          {seesSpend && <PlanLine plan={plan(["acquisition_ad_spend", "recruiting_ad_spend"], "sum")} format={(v) => `${usd(v)} ad spend`} noPlanNote={noPlan} />}
        </Box>

        <Box title="Clients and ascension" icon={<UsersRound size={16} />} tile="green" href="/customers" linkLabel="Customers">
          <Big value={count(activeClients)} sub="Active clients now" />
          <div className="space-y-1.5">
            <Row label="Coaching members" value={count(coachingMembers)} />
            <Row label="SEO accounts" value={count(seoAccounts)} />
            <Row label="Clients on 2+ offers (ascended)" value={count(ascended)} tone={ascended ? "good" : undefined} />
            <Row label="New engagements this period" value={count(newEngagements)} />
            {paused > 0 && <Row label="Paused" value={count(paused)} tone="danger" />}
          </div>
          <PlanLine plan={plan(["active_acquisition_coaching", "active_recruiting_coaching"], "last")} format={(v) => plural(v, "coaching member")} noPlanNote={noPlan} />
          <NoActuals>Carl and Pow diagnose five problems: guidance → Coaching, visibility → LendRank, no time for ads → DFY Meta Ads, weak website → Lending Sites, capacity → LendMate.</NoActuals>
        </Box>

        <Box title="Delivery" icon={<Wrench size={16} />} tile="orange" href="/delivery" linkLabel="Delivery">
          <Big value={count(onboarding)} sub="Clients being onboarded now" />
          <div className="space-y-1.5">
            <Row label="Open onboarding tasks" value={count(deliveryTasks.length)} />
            <Row label="Overdue" value={count(deliveryOverdue)} tone={deliveryOverdue ? "danger" : undefined} />
            <Row label="Blocked" value={count(deliveryBlocked)} tone={deliveryBlocked ? "danger" : undefined} />
          </div>
          <PlanLine plan={plan("active_seo_accounts", "last")} format={(v) => `${plural(v, "SEO account")} live`} noPlanNote={noPlan} />
        </Box>

        <Box title="Roadmap and tasks" icon={<CalendarRange size={16} />} tile="violet" href="/roadmap" linkLabel="Roadmap">
          <Big value={required.length ? pct(requiredDone / required.length, 0) : "—"} sub={`Q1 build: ${requiredDone} of ${required.length} required tasks done`} />
          <div className="space-y-1.5">
            <Row label="Blocked" value={count(blocked)} href="/work?scope=all&state=blocked" tone={blocked ? "danger" : undefined} />
            <Row label="Overdue" value={count(overdue)} href="/work?scope=all" tone={overdue ? "danger" : undefined} />
            <Row label="Waiting for approval" value={count(approvals)} href="/approvals" tone={approvals ? "danger" : undefined} />
            <Row label="Next milestone" value={nextMilestone ? `${nextMilestone.key} · ${shortDate(nextMilestone.due_date)}` : "None scheduled"} />
          </div>
        </Box>

        <Box title="Partners" icon={<Handshake size={16} />} tile="blue" href="/partners" linkLabel="Partners">
          <Big value={count(partnersLive)} sub="Partners in pilot or active" />
          <div className="space-y-1.5">
            <Row label="In discovery or negotiating" value={count(partnersTalking)} />
            <Row label="Partner-sourced deals" value={count(partnerDeals.deals)} />
            <Row label="Partner-sourced wins" value={count(partnerDeals.won)} tone={partnerDeals.won ? "good" : undefined} />
          </div>
          <PlanLine plan={plan("partner_pilots", "last")} format={(v) => plural(v, "partner pilot")} noPlanNote={noPlan} />
        </Box>

        <Box title="Events" icon={<PartyPopper size={16} />} tile="pink" href="/events" linkLabel="Events">
          <Big value={count(upcoming.length)} sub="Upcoming events" />
          <div className="space-y-1.5">
            <Row label="Next event" value={upcoming[0] ? `${shortDate(upcoming[0].starts_at)}` : "None scheduled"} tone={upcoming[0] ? undefined : "muted"} />
            {upcoming[0] && <p className="truncate text-[12.5px] text-muted">{upcoming[0].name}</p>}
            <Row label="Events this period" value={count(eventsInPeriod)} />
          </div>
          <PlanLine plan={plan("private_events", "sum")} format={(v) => plural(v, "private event")} noPlanNote={noPlan} />
        </Box>

        <Box title="Tech and integrations" icon={<Cpu size={16} />} tile="soft" href="/tech" linkLabel="Tech">
          <Big value={`${connected} of ${tools.integrations.length}`} sub="Integrations connected" />
          <div className="space-y-1.5">
            <Row label="Needs attention (stale or error)" value={count(needsAttention)} tone={needsAttention ? "danger" : undefined} />
            <Row label="Testing in a sandbox" value={count(sandbox)} />
            <Row label="Not connected yet" value={count(notConnected)} tone="muted" />
            <Row label="Tools tracked" value={count(tools.tools.length)} />
          </div>
          <NoActuals>Not connected means PULSE has no live feed from that service; its numbers are entered or imported by hand.</NoActuals>
        </Box>
      </section>
    </>
  );
}
