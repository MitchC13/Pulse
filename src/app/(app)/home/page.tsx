import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CircleAlert, Clock, Lock } from "lucide-react";
import { requireMember, ROLE_LABEL } from "@/lib/auth";
import { getKpiTargets, getWorkGraph, milestoneProgress } from "@/lib/data";
import { getScenarios } from "@/lib/scenarios";
import { computeScenario } from "@/lib/finance/engine";
import { daysBetween, num, shortDate, todayISO, usd } from "@/lib/format";
import { Badge, Card, CardHeader, Notice, PageHeader, PlanBadge, Stat, cn } from "@/components/ui";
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

  const required = tasks.filter((t) => t.required && t.state !== "cancelled");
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
        eyebrow={new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Toronto" }).format(new Date())}
        title={`${greeting}, ${me.name}`}
        subtitle={
          today < q1Start
            ? `Q1 2027 starts in ${daysBetween(today, q1Start)} days. Here's what's on you, what's waiting on others and where the plan stands.`
            : "Here's what's on you, what's waiting on others and where the plan stands."
        }
      />
      {sp.denied === "founder" && (
        <div className="mb-6">
          <Notice tone="warn" title="That area is founder-only">Finance, compensation and approval decisions are limited to founders.</Notice>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="My open tasks" value={mine.length} sub={`${ready.length} ready · ${waiting.length} waiting`} href="/work" />
        <Stat label="My overdue" value={overdueMine.length} tone={overdueMine.length ? "danger" : undefined} sub={overdueMine.length ? "Needs attention today" : "Nothing overdue"} href="/work?view=overdue" />
        <Stat label="Blocked across the company" value={blockedAll.length} tone={blockedAll.length ? "danger" : undefined} sub="Each has a stated reason" href="/work?scope=all&state=blocked" />
        <Stat
          label="Q1 plan progress"
          value={`${required.length ? Math.round((q1Done / required.length) * 100) : 0}%`}
          sub={`${q1Done} of ${required.length} required tasks done`}
          href="/roadmap"
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Your next actions"
              subtitle="Ready to start: nothing upstream is holding them."
              action={<Link href="/work" className="text-xs font-medium text-accent hover:underline">All my work</Link>}
            />
            <TaskList tasks={ready.slice(0, 8)} showOwner={false} empty="Nothing ready. Check what you're waiting on below." />
          </Card>

          {waiting.length > 0 && (
            <Card>
              <CardHeader title="Waiting on others" subtitle="These unlock automatically, and you're notified, when their dependencies finish." />
              <TaskList tasks={waiting.slice(0, 6)} showOwner={false} />
            </Card>
          )}

          {othersWaiting.length > 0 && (
            <Card>
              <CardHeader title="Others are waiting on you" subtitle="Finishing your piece unblocks these." />
              <TaskList tasks={othersWaiting.slice(0, 6)} />
            </Card>
          )}

          {(blockedAll.length > 0 || overdueAll.length > 0) && (
            <Card>
              <CardHeader title={<span className="inline-flex items-center gap-1.5"><CircleAlert size={15} className="text-danger" /> Blockers & overdue</span>} />
              <TaskList tasks={[...blockedAll, ...overdueAll].slice(0, 8)} />
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {me.is_founder && (
            <Card>
              <CardHeader
                title={<span className="inline-flex items-center gap-1.5"><Lock size={13} className="text-faint" /> Q1 forecast</span>}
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
            <CardHeader title="Milestones" subtitle="Progress counts required tasks only." action={<Link href="/roadmap" className="text-xs font-medium text-accent hover:underline">Roadmap</Link>} />
            <ul className="divide-y divide-line">
              {milestones.map((m) => {
                const p = milestoneProgress(tasks, m.id);
                const late = m.due_date && m.due_date < today && p.done < p.total;
                return (
                  <li key={m.id} className={cn("px-5 py-3", m.id === nextMilestone?.id && "bg-accent-soft/40")}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 text-[13px] text-text">
                        <span className="mr-1.5 font-mono text-[11px] text-faint">{m.key}</span>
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
              <CardHeader title={me.is_founder ? "Team targets · Q1" : `Your targets · Q1`} subtitle={`${ROLE_LABEL[me.role]} scorecard`} action={<PlanBadge />} />
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                    <th className="px-5 py-2 font-medium">Metric</th>
                    <th className="px-2 py-2 text-right font-medium">Target</th>
                    <th className="px-5 py-2 text-right font-medium">Actual</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {myKpis.map((k) => (
                    <tr key={k.metric_key}>
                      <td className="px-5 py-2 text-[13px]">{k.label}</td>
                      <td className="px-2 py-2 text-right tabular text-[13px]">{k.unit === "usd" ? usd(k.target) : num(k.target)}</td>
                      <td className="px-5 py-2 text-right">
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
      <span className="tabular text-[15px] font-semibold text-text">{value}</span>
    </div>
  );
}
