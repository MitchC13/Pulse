import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarRange, CheckCheck, CircleAlert, Clock, Hourglass, Lock, Milestone, Sparkles, Target, TriangleAlert, Zap } from "lucide-react";
import { requireMember, ROLE_LABEL } from "@/lib/auth";
import { getKpiTargets, getWorkGraph, milestoneProgress } from "@/lib/data";
import { getScenarios } from "@/lib/scenarios";
import { computeScenario } from "@/lib/finance/engine";
import { daysBetween, num, shortDate, todayISO, usd } from "@/lib/format";
import { Badge, ButtonLink, Card, CardHeader, Notice, PageHeader, PlanBadge, Stat, Tile, cn } from "@/components/ui";
import { ProgressBar, TaskList, byUrgency } from "@/components/task-bits";

export const metadata: Metadata = { title: "Home" };

export default async function HomePage({ searchParams }: PageProps<"/home">) {
  const me = await requireMember();
  const sp = await searchParams;
  const [{ tasks, milestones }, kpis, scenarios] = await Promise.all([getWorkGraph(), getKpiTargets(), me.is_founder ? getScenarios() : Promise.resolve([])]);
  const today = todayISO();
  const open = (t: (typeof tasks)[number]) => t.state !== "done" && t.state !== "cancelled";

  const mine = tasks.filter((t) => t.owner_person_id === me.person_id && open(t));
  const ready = mine.filter((t) => !t.waiting && t.state !== "blocked").sort(byUrgency);
  const waiting = mine.filter((t) => t.waiting).sort(byUrgency);
  const overdueMine = mine.filter((t) => t.overdue);
  const blockedAll = tasks.filter((t) => t.state === "blocked").sort(byUrgency);
  const overdueAll = tasks.filter((t) => t.overdue && t.state !== "blocked").sort(byUrgency);
  // Others waiting on me: open tasks elsewhere that list one of my unfinished tasks as a dependency.
  const othersWaiting = tasks.filter((t) => open(t) && t.owner_person_id !== me.person_id && t.openDeps.some((d) => d.owner_person_id === me.person_id));

  // Q1 build progress: the roadmap's required tasks. Customer onboarding tasks (created by wins) are delivery work, not build work.
  const required = tasks.filter((t) => t.required && t.state !== "cancelled" && !t.engagement_id);
  const q1Done = required.filter((t) => t.state === "done").length;

  const base = scenarios.find((s) => s.kind === "base");
  const forecast = base ? computeScenario({ assumptions: base.assumptions, months: base.months }) : null;

  const myKpis = kpis
    .filter((k) => k.period === "2027-Q1" && k.visibility === "team" && (me.is_founder || k.owner_person_id === me.person_id))
    .sort((a, b) => a.label.localeCompare(b.label));

  const nextMilestone = milestones.find((m) => m.due_date && m.due_date >= today) ?? milestones[milestones.length - 1];
  const greeting = (() => {
    const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "America/Toronto" }).format(new Date()));
    return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  })();
  const q1Start = "2027-01-01";

  return (
    <>
      <PageHeader
        title={`${greeting},`}
        accent={me.name}
        subtitle={
          <>
            <span className="font-medium text-ink">{ROLE_LABEL[me.role]}</span>
            <span className="text-faint">
              {" · "}
              {new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Toronto" }).format(new Date())}
              {today < q1Start ? ` · Q1 starts in ${daysBetween(today, q1Start)} days` : ""}
            </span>
          </>
        }
      />
      {sp.denied === "founder" && (
        <div className="mb-6">
          <Notice tone="warn" title="That area is founder-only">Finance, compensation and approval decisions are limited to founders.</Notice>
        </div>
      )}

      {/* Today's moves: the three most urgent things you can act on right now */}
      <section className="banner deco mb-10 rounded-[24px] p-5 shadow-[var(--shadow-card)] sm:p-6">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-2.5 pr-2">
            <Tile tone="violet" size={30}><Zap size={15} /></Tile>
            <span className="text-[17px] font-extrabold tracking-[-0.02em] text-ink">Today&apos;s moves</span>
          </span>
          {ready.slice(0, 3).map((t) => (
            <Link
              key={t.id}
              href={`/tasks/${t.id}`}
              className="flex max-w-full items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-2 text-[13px] text-ink shadow-[0_1px_2px_rgb(40_30_110/0.05)] transition-colors hover:border-accent/40"
            >
              <Sparkles size={13} className="shrink-0 text-accent" />
              <span className="truncate">{t.title.length > 64 ? t.title.slice(0, 62) + "…" : t.title}</span>
            </Link>
          ))}
          {ready.length === 0 && <span className="text-[13px] text-muted">Nothing ready to start. Everything on you is waiting on someone else.</span>}
        </div>
        <div className="mt-4 flex justify-end">
          <ButtonLink href="/work" variant="primary">
            Open my work <ArrowRight size={15} />
          </ButtonLink>
        </div>
      </section>

      <div className="mb-3 flex items-end justify-between">
        <div>
          <h2 className="text-[26px] font-extrabold tracking-[-0.03em] text-ink">Your week at a glance</h2>
          <p className="mt-1 text-[14px] text-muted">Live from the roadmap. Every number links to the work behind it.</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat icon={<CheckCheck size={16} />} tile="blue" label="My open tasks" value={mine.length} sub={`${ready.length} ready · ${waiting.length} waiting`} href="/work" />
        <Stat icon={<Hourglass size={16} />} tile="orange" label="My overdue" value={overdueMine.length} tone={overdueMine.length ? "danger" : undefined} sub={overdueMine.length ? "Needs attention today" : "Nothing overdue"} href="/work?view=overdue" />
        <Stat icon={<TriangleAlert size={16} />} tile="pink" label="Blocked" value={blockedAll.length} tone={blockedAll.length ? "danger" : undefined} sub="Across the company, each with a reason" href="/work?scope=all&state=blocked" />
        <Stat
          icon={<Target size={16} />}
          tile="violet"
          label="Q1 progress"
          value={`${required.length ? Math.round((q1Done / required.length) * 100) : 0}%`}
          sub={`${q1Done} of ${required.length} required tasks done`}
          href="/roadmap"
        />
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              icon={<Zap size={16} />}
              tile="blue"
              title="Your next actions"
              subtitle="Ready to start: nothing upstream is holding them."
              action={<Link href="/work" className="text-xs font-medium text-accent hover:underline">All my work</Link>}
            />
            <TaskList tasks={ready.slice(0, 8)} showOwner={false} empty="Nothing ready. Check what you're waiting on below." />
          </Card>

          {waiting.length > 0 && (
            <Card>
              <CardHeader icon={<Hourglass size={16} />} tile="orange" title="Waiting on others" subtitle="These unlock automatically, and you're notified, when their dependencies finish." />
              <TaskList tasks={waiting.slice(0, 6)} showOwner={false} />
            </Card>
          )}

          {othersWaiting.length > 0 && (
            <Card>
              <CardHeader icon={<ArrowRight size={16} />} tile="pink" title="Others are waiting on you" subtitle="Finishing your piece unblocks these." />
              <TaskList tasks={othersWaiting.slice(0, 6)} />
            </Card>
          )}

          {(blockedAll.length > 0 || overdueAll.length > 0) && (
            <Card>
              <CardHeader icon={<CircleAlert size={16} />} tile="pink" title="Blockers & overdue" />
              <TaskList tasks={[...blockedAll, ...overdueAll].slice(0, 8)} />
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {me.is_founder && (
            <Card>
              <CardHeader
                icon={<Lock size={15} />}
                tile="violet"
                title="Q1 forecast"
                subtitle={base ? base.name : "No base scenario"}
                action={<PlanBadge />}
              />
              {forecast ? (
                <div className="space-y-3 p-5">
                  <Line label="Gross collections" value={usd(forecast.totals.gross_collections)} />
                  <Line label="Operating profit" value={usd(forecast.totals.operating_profit)} />
                  <Line label="Exit MRR (March)" value={usd(forecast.totals.exit_mrr)} />
                  <Line label="Run-rate ARR" value={usd(forecast.totals.exit_arr)} />
                  <p className="pt-1 text-xs text-faint">Actuals appear once accounting is connected (Phase 2). Until then, everything here is a plan.</p>
                  <Link href="/finance" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                    Open finance <ArrowRight size={12} />
                  </Link>
                </div>
              ) : (
                <div className="p-5 text-sm text-muted">The base scenario isn&apos;t available.</div>
              )}
            </Card>
          )}

          <Card>
            <CardHeader icon={<Milestone size={16} />} tile="blue" title="Milestones" subtitle="Progress counts required tasks only." action={<Link href="/roadmap" className="text-xs font-medium text-accent hover:underline">Roadmap</Link>} />
            <ul className="divide-y divide-line border-t border-line">
              {milestones.map((m) => {
                const p = milestoneProgress(tasks, m.id);
                const late = m.due_date && m.due_date < today && p.done < p.total;
                return (
                  <li key={m.id} className={cn("px-6 py-3", m.id === nextMilestone?.id && "bg-accent-soft/50")}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 text-[13px] text-text">
                        <span className="mr-1.5 font-mono text-[11px] font-semibold text-plan">{m.key}</span>
                        {m.name}
                      </span>
                      <span className={cn("shrink-0 text-xs", late ? "font-medium text-danger" : "text-faint")}>{shortDate(m.due_date)}</span>
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <ProgressBar value={p.total ? p.done / p.total : 0} tone={p.blocked ? "danger" : p.done === p.total && p.total ? "good" : "accent"} />
                      <span className="shrink-0 text-[11px] tabular text-muted">
                        {p.done}/{p.total}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>

          {myKpis.length > 0 && (
            <Card>
              <CardHeader icon={<CalendarRange size={16} />} tile="green" title={me.is_founder ? "Team targets · Q1" : `Your targets · Q1`} subtitle={`${ROLE_LABEL[me.role]} scorecard`} action={<PlanBadge />} />
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                    <th className="px-6 py-2 font-medium">Metric</th>
                    <th className="px-2 py-2 text-right font-medium">Target</th>
                    <th className="px-6 py-2 text-right font-medium">Actual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {myKpis.map((k) => (
                    <tr key={k.metric_key}>
                      <td className="px-6 py-2 text-[13px]">{k.label}</td>
                      <td className="px-2 py-2 text-right tabular text-[13px]">{k.unit === "usd" ? usd(k.target) : num(k.target)}</td>
                      <td className="px-6 py-2 text-right">
                        <Badge tone="muted" title="No source connected yet. Shown as unknown, never as zero.">
                          <Clock size={10} /> Unknown
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-[13px] text-muted">{label}</span>
      <span className="tabular text-[17px] font-extrabold tracking-[-0.02em] text-ink">{value}</span>
    </div>
  );
}
