import { CalendarRange } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { requireMember } from "@/lib/auth";
import { getWorkGraph, milestoneProgress, type TaskView } from "@/lib/data";
import { daysBetween, shortDate, todayISO } from "@/lib/format";
import { BUSINESS_COLOR, Badge, Card, CardHeader, FounderOnlyBadge, PageHeader, StateBadge, cn } from "@/components/ui";
import { ProgressBar, waitingLabel } from "@/components/task-bits";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { updateMilestoneDate } from "../actions";

export const metadata: Metadata = { title: "Roadmap" };

const STATE_DOT: Record<string, string> = {
  planned: "bg-white border-line-strong",
  in_progress: "bg-accent border-accent",
  blocked: "bg-danger border-danger",
  done: "bg-good border-good",
  cancelled: "bg-canvas border-line",
};

export default async function RoadmapPage() {
  const me = await requireMember();
  const { tasks, projects, milestones } = await getWorkGraph();
  const today = todayISO();
  const dates = tasks.map((t) => t.due_date).filter(Boolean) as string[];
  const start = [...dates, ...milestones.map((m) => m.due_date ?? "")].filter(Boolean).sort()[0] ?? today;
  const end = [...dates, ...milestones.map((m) => m.due_date ?? "")].filter(Boolean).sort().at(-1) ?? today;
  const from = addDays(start, -4);
  const to = addDays(end, 4);
  const span = Math.max(1, daysBetween(from, to));
  const x = (d: string) => `${(daysBetween(from, d) / span) * 100}%`;
  const months: string[] = [];
  for (let d = from.slice(0, 7) + "-01"; d <= to; d = addMonths(d, 1)) if (d >= from) months.push(d);

  const lanes: { p: { id: string; name: string; business_id: string | null }; href: string; tasks: TaskView[] }[] = projects
    .map((p) => ({ p, href: `/work?scope=all&project=${p.id}`, tasks: tasks.filter((t) => t.projectIds.includes(p.id) && t.due_date) }))
    .filter((l) => l.tasks.length > 0);
  const loose = tasks.filter((t) => t.projectIds.length === 0 && t.due_date);
  if (loose.length) lanes.push({ p: { id: "none", name: "No project yet", business_id: null }, href: "/work?scope=all", tasks: loose });
  const unscheduled = tasks.filter((t) => !t.due_date);

  return (
    <>
      <PageHeader
        icon={<CalendarRange />}
        title="Q1 2027 Roadmap"
        subtitle="Projects, milestones and the dependency chain. Milestone progress is computed from required tasks; nothing is ticked by hand."
      />

      <Card className="mb-6 overflow-hidden">
        <CardHeader title="Timeline" subtitle="Each dot is a task on its due date. Hover for details; click to open." />
        <div className="overflow-x-auto">
          <div className="min-w-[860px] px-5 pb-5 pt-3">
            <div className="relative ml-48 h-7 border-b border-line text-[11px] text-faint">
              {months.map((m) => (
                <span key={m} className="absolute top-1 -translate-x-1/2 whitespace-nowrap" style={{ left: x(m) }}>
                  {new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(m + "T12:00:00Z"))}
                </span>
              ))}
            </div>
            <div className="relative">
              {/* milestone + today guides */}
              <div className="pointer-events-none absolute inset-y-0 left-48 right-0">
                {milestones.map((m) =>
                  m.due_date ? (
                    <div key={m.id} className="absolute inset-y-0 border-l border-dashed border-plan/40" style={{ left: x(m.due_date) }}>
                      <span className="absolute -top-0.5 left-1 whitespace-nowrap rounded bg-plan-soft px-1 text-[10px] font-medium text-plan">{m.key}</span>
                    </div>
                  ) : null,
                )}
                {today >= from && today <= to && (
                  <div className="absolute inset-y-0 border-l-2 border-accent/60" style={{ left: x(today) }}>
                    <span className="absolute bottom-0 left-1 text-[10px] font-medium text-accent">Today</span>
                  </div>
                )}
              </div>
              {lanes.map(({ p, href, tasks: lt }) => (
                <div key={p.id} className="flex h-11 items-center border-b border-line/70 last:border-0">
                  <Link href={href} className="flex w-48 shrink-0 items-center gap-2 pr-3 text-[12px] text-text hover:underline">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: BUSINESS_COLOR[p.business_id ?? "SHARED"] }} />
                    <span className="truncate">{p.name}</span>
                  </Link>
                  <div className="relative h-full flex-1">
                    {lt.map((t) => (
                      <Link
                        key={t.id}
                        href={`/tasks/${t.id}`}
                        title={`${t.key} · ${t.title}\n${shortDate(t.due_date)} · ${t.owner?.name ?? "Unassigned"} · ${t.waiting ? "waiting on " + waitingLabel(t) : t.state.replace("_", " ")}`}
                        className={cn(
                          "absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 transition-transform hover:scale-150",
                          STATE_DOT[t.state],
                          t.waiting && t.state === "planned" && "border-warn",
                          t.overdue && "ring-2 ring-danger/40",
                        )}
                        style={{ left: x(t.due_date!) }}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-4 text-[11px] text-muted">
              {[["planned", "Planned"], ["in_progress", "In progress"], ["blocked", "Blocked"], ["done", "Done"]].map(([k, l]) => (
                <span key={k} className="inline-flex items-center gap-1.5"><span className={cn("size-2.5 rounded-full border-2", STATE_DOT[k])} /> {l}</span>
              ))}
              <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full border-2 border-warn bg-white" /> Waiting on a dependency</span>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {milestones.map((m) => {
          const p = milestoneProgress(tasks, m);
          const req = tasks.filter((t) => t.milestone_id === m.id || t.id === m.gate_task_id).sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""));
          const atRisk = req.some((t) => t.required && t.due_date && m.due_date && t.due_date > m.due_date && t.state !== "done");
          return (
            <Card key={m.id} className="flex flex-col">
              <div className="border-b border-line px-6 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-faint">{m.key}</span>
                  <span className="flex items-center gap-1.5">
                    {p.blocked > 0 && <Badge tone="danger">{p.blocked} blocked</Badge>}
                    {atRisk && <Badge tone="warn" title="A required task is due after the milestone">At risk</Badge>}
                    {p.total > 0 && p.done === p.total && <Badge tone="good">Complete</Badge>}
                  </span>
                </div>
                <h3 className="mt-1 text-sm font-semibold text-text">{m.name}</h3>
                <div className="mt-3 flex items-center gap-2">
                  <ProgressBar value={p.total ? p.done / p.total : 0} tone={p.blocked ? "danger" : "accent"} />
                  <span className="shrink-0 text-[11px] tabular text-muted">{p.done}/{p.total} required</span>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
                  <span>Due {shortDate(m.due_date)}</span>
                  {me.is_founder && (
                    <details className="relative">
                      <summary className="cursor-pointer list-none text-accent hover:underline">Move date</summary>
                      <div className="absolute right-0 z-10 mt-1 w-64 rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-pop)]">
                        <ActionForm action={updateMilestoneDate} className="space-y-2">
                          <input type="hidden" name="id" value={m.id} />
                          <input type="date" name="due_date" defaultValue={m.due_date ?? ""} required className="block w-full rounded-xl border border-line-strong px-3 py-2 text-sm" />
                          <p className="text-[11px] text-faint">Recorded in the audit history. Task dates don&apos;t move automatically.</p>
                          <SubmitButton size="sm" className="w-full">Save date</SubmitButton>
                        </ActionForm>
                      </div>
                    </details>
                  )}
                </div>
              </div>
              <ul className="flex-1 divide-y divide-line">
                {req.map((t) => (
                  <MiniTask key={t.id} t={t} />
                ))}
              </ul>
            </Card>
          );
        })}
      </div>

      {unscheduled.length > 0 && (
        <Card className="mt-6">
          <CardHeader title="Unscheduled" subtitle="Tasks without a due date don't appear on the timeline." />
          <ul className="divide-y divide-line border-t border-line">{unscheduled.map((t) => <MiniTask key={t.id} t={t} />)}</ul>
        </Card>
      )}
    </>
  );
}

function MiniTask({ t }: { t: TaskView }) {
  return (
    <li>
      <Link href={`/tasks/${t.id}`} className="flex items-center gap-2 px-6 py-2 hover:bg-canvas/70">
        <span className="w-12 shrink-0 font-mono text-[10px] text-faint">{t.key}</span>
        {t.restricted && <FounderOnlyBadge />}
        <span className={cn("min-w-0 flex-1 truncate text-[12px]", t.state === "done" && "text-muted line-through", !t.required && "italic text-muted")}>{t.title}</span>
        <span className="shrink-0 text-[11px] text-faint">{t.owner?.name}</span>
        <StateBadge state={t.state} waiting={t.waiting} />
      </Link>
    </li>
  );
}

function addDays(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function addMonths(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
