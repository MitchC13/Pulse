import Link from "next/link";
import { BellOff, CalendarClock, Clock, Flag, GitBranch, Radio, Target, UserPlus } from "lucide-react";
import type { KpiTarget, Milestone, Person, Project, TaskView } from "@/lib/data";
import { Q1_MONTHS, cadenceSuffix, scorecard, type ScorecardRow, type getPlan } from "@/lib/plan";
import { num, pct, shortDate, usd } from "@/lib/format";
import { Badge, BusinessBadge, Card, CardHeader, FounderOnlyBadge, PlanBadge, cn } from "./ui";
import { ProgressBar } from "./task-bits";

type Plan = Awaited<ReturnType<typeof getPlan>>;

export function fmtTarget(unit: KpiTarget["unit"], v: number | null, cadence: string | null = null) {
  if (v === null) return "—";
  const base = unit === "usd" ? usd(v) : unit === "ratio" ? pct(v, 0) : num(v);
  return base + cadenceSuffix(cadence);
}

const CADENCE_NOTE: Record<string, string> = {
  month_end: "Count at month end",
  cumulative: "Running total",
  monthly: "Per month",
  weekly: "Per week",
  daily: "Per day",
};

/**
 * One person's planned responsibilities for Q1: what they're accountable for, the targets they own,
 * their weekly rhythm, and the goals, projects, pipelines and alerts that point at them.
 * `asNonFounder` hides founder-only rows when a founder previews a team member's view.
 */
export function PersonPlan({
  person, plan, kpis, projects, milestones, tasks, asNonFounder,
}: {
  person: Person;
  plan: Plan;
  kpis: KpiTarget[];
  projects: Project[];
  milestones: Milestone[];
  tasks: TaskView[];
  asNonFounder: boolean;
}) {
  const pid = person.id;
  const visible = <T extends { visibility?: string }>(x: T) => !asNonFounder || x.visibility !== "founder";
  const rows = scorecard(kpis.filter((k) => k.owner_person_id === pid && visible(k)));
  const routines = plan.routines.filter((r) => r.owner_person_id === pid);
  const goals = plan.goals.filter((g) => g.owner_person_id === pid && visible(g));
  const ownProjects = projects.filter((p) => p.owner_person_id === pid);
  const ownMilestones = milestones.filter((m) => m.owner_person_id === pid);
  const pipelines = plan.pipelines.filter((p) => p.owner_person_id === pid && visible(p));
  const channels = plan.channels.filter((c) => c.owner_person_id === pid);
  const alerts = plan.alerts.filter((a) => a.recipient_person_id === pid || a.recipient_reference === "Assigned owner");
  const hiring = plan.hiring.filter((h) => h.owner_person_id === pid);
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const projectTasks = (projectId: string) => tasks.filter((t) => t.projectIds.includes(projectId) && t.required && t.state !== "cancelled");

  return (
    <div className="space-y-6">
      {person.accountability && (
        <Card>
          <CardHeader icon={<Target size={16} />} tile="violet" title="What you're accountable for" subtitle={person.title ?? undefined} />
          <div className="flex flex-wrap gap-2 px-6 pb-5">
            {person.accountability.split(/,\s*/).map((a) => (
              <span key={a} className="rounded-full border border-line bg-canvas px-3 py-1 text-[12.5px] text-text">{a}</span>
            ))}
          </div>
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader
            icon={<CalendarClock size={16} />}
            tile="green"
            title="Your scorecard · Q1 targets"
            subtitle="Monthly targets from the operating plan. Actuals stay Unknown until a real source is connected."
            action={<PlanBadge />}
          />
          <Scorecard rows={rows} />
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader icon={<Clock size={16} />} tile="blue" title="Your rhythm" subtitle="Recurring routines you own." />
          {routines.length ? (
            <ul className="divide-y divide-line border-t border-line">
              {routines.map((r) => (
                <li key={r.id} className="flex items-start justify-between gap-3 px-6 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium text-text">{r.title}</div>
                    {r.description && <div className="mt-0.5 line-clamp-2 text-[12px] text-muted">{r.description}</div>}
                  </div>
                  <span className="shrink-0 text-right text-[11.5px] text-faint">{r.schedule_hint ?? r.interval}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="border-t border-line px-6 py-4 text-sm text-muted">No routines assigned.</p>
          )}
          <p className="border-t border-line px-6 py-3 text-[11.5px] text-faint">Proposed rhythm. Nothing is placed on calendars until a founder approves calendar sync.</p>
        </Card>
      </div>

      {(goals.length > 0 || ownProjects.length > 0 || ownMilestones.length > 0) && (
        <Card>
          <CardHeader icon={<Flag size={16} />} tile="violet" title="Goals, projects & milestones you own" subtitle="Progress counts required tasks only." action={<Link href="/plan" className="text-xs font-medium text-accent hover:underline">Full plan</Link>} />
          <div className="grid gap-x-8 gap-y-4 border-t border-line px-6 py-4 md:grid-cols-3">
            <Column title="Goals" empty="No goals owned.">
              {goals.map((g) => (
                <li key={g.id} className="text-[13px]">
                  <span className="mr-1.5 font-mono text-[10.5px] text-faint">{g.key}</span>
                  {g.name}
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-faint">
                    {g.horizon}
                    {g.kind === "aspiration" && <Badge tone="plan">Aspiration, not a forecast</Badge>}
                    {g.visibility === "founder" && <FounderOnlyBadge />}
                  </div>
                </li>
              ))}
            </Column>
            <Column title="Projects" empty="No projects owned.">
              {ownProjects.map((p) => {
                const req = projectTasks(p.id);
                const done = req.filter((t) => t.state === "done").length;
                return (
                  <li key={p.id} className="text-[13px]">
                    <Link href={`/work?scope=all&project=${p.id}`} className="hover:underline">{p.name}</Link>
                    <div className="mt-1 flex items-center gap-2">
                      <ProgressBar value={req.length ? done / req.length : 0} />
                      <span className="shrink-0 text-[11px] tabular text-muted">{done}/{req.length}</span>
                      <BusinessBadge id={p.business_id} />
                    </div>
                  </li>
                );
              })}
            </Column>
            <Column title="Milestones" empty="No milestones owned.">
              {ownMilestones.map((m) => {
                const gate = m.gate_task_id ? taskById.get(m.gate_task_id) : null;
                return (
                  <li key={m.id} className="text-[13px]">
                    <span className="mr-1.5 font-mono text-[10.5px] font-semibold text-plan">{m.key}</span>
                    {m.name}
                    <div className="mt-0.5 text-[11.5px] text-faint">
                      Due {shortDate(m.due_date)}
                      {gate && <> · gate <Link href={`/tasks/${gate.id}`} className="font-mono hover:underline">{gate.key}</Link></>}
                    </div>
                  </li>
                );
              })}
            </Column>
          </div>
        </Card>
      )}

      {(pipelines.length > 0 || channels.length > 0 || alerts.length > 0 || hiring.length > 0) && (
        <div className="grid gap-6 lg:grid-cols-2">
          {(pipelines.length > 0 || channels.length > 0) && (
            <Card>
              <CardHeader icon={<GitBranch size={16} />} tile="orange" title="Pipelines & channels you run" />
              <ul className="divide-y divide-line border-t border-line">
                {pipelines.map((p) => (
                  <li key={p.id} className="px-6 py-2.5">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-text">
                      {p.name} <span className="text-[11px] font-normal text-faint">{p.stages.length} stages</span>
                      <BusinessBadge id={p.business_id} />
                      {p.visibility === "founder" && <FounderOnlyBadge />}
                    </div>
                    <div className="mt-1 truncate text-[11.5px] text-muted">{p.stages.map((s) => s.name).join(" → ")}</div>
                  </li>
                ))}
                {channels.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-6 py-2.5">
                    <span className="flex min-w-0 items-center gap-2 text-[13px]">
                      <Radio size={13} className="shrink-0 text-faint" />
                      <span className="truncate">{c.name}</span>
                      <span className="shrink-0 text-[11px] text-faint">{c.channel}</span>
                    </span>
                    <Badge tone={c.status === "primary" ? "accent" : "muted"}>{c.status.replace(/_/g, " ")}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {(alerts.length > 0 || hiring.length > 0) && (
            <Card>
              <CardHeader icon={<BellOff size={16} />} tile="pink" title="Alerts & decisions that will reach you" subtitle="Rules are written down but switched off until founders approve automation." />
              <ul className="divide-y divide-line border-t border-line">
                {alerts.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-3 px-6 py-2.5">
                    <div className="min-w-0 text-[13px]">
                      {a.name}
                      <div className="mt-0.5 text-[11.5px] text-muted">{a.action}{a.timing ? ` · ${a.timing}` : ""}</div>
                    </div>
                    <Badge tone="muted" title="Off until the founders approve automation">Off</Badge>
                  </li>
                ))}
                {hiring.map((h) => (
                  <li key={h.id} className="flex items-start justify-between gap-3 px-6 py-2.5">
                    <div className="min-w-0 text-[13px]">
                      <span className="inline-flex items-center gap-1.5"><UserPlus size={13} className="text-faint" /> {h.role}</span>
                      <div className="mt-0.5 text-[11.5px] text-muted">Only if: {h.criteria.join(" · ")}</div>
                    </div>
                    <Badge tone="plan">{h.status}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function Column({ title, empty, children }: { title: string; empty: string; children: React.ReactNode[] }) {
  return (
    <div>
      <div className="eyebrow mb-2 text-[10.5px] text-faint">{title}</div>
      {children.length ? <ul className="space-y-3">{children}</ul> : <p className="text-[13px] text-muted">{empty}</p>}
    </div>
  );
}

export function Scorecard({ rows, showOwner, people }: { rows: ScorecardRow[]; showOwner?: boolean; people?: Person[] }) {
  if (!rows.length) return <p className="border-t border-line px-6 py-4 text-sm text-muted">No targets assigned.</p>;
  return (
    <div className="overflow-x-auto border-t border-line">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
            <th className="px-6 py-2 font-medium">Metric</th>
            {showOwner && <th className="px-2 py-2 font-medium">Owner</th>}
            {Q1_MONTHS.map((m) => (
              <th key={m.period} className="px-2 py-2 text-right font-medium">{m.label}</th>
            ))}
            <th className="px-2 py-2 text-right font-medium">Q1</th>
            <th className="px-6 py-2 text-right font-medium">Actual</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.metric_key} className="align-top">
              <td className="px-6 py-2">
                <div className="flex items-center gap-1.5 text-[13px] text-text">
                  {r.label}
                  {r.visibility === "founder" && <FounderOnlyBadge />}
                </div>
                {(r.definition || (r.cadence && CADENCE_NOTE[r.cadence])) && (
                  <div className="text-[11px] text-faint">{[r.cadence ? CADENCE_NOTE[r.cadence] : null, r.definition].filter(Boolean).join(" · ")}</div>
                )}
              </td>
              {showOwner && <td className="px-2 py-2 text-[12px] text-muted">{people?.find((p) => p.id === r.owner_person_id)?.name ?? "—"}</td>}
              {r.months.map((v, i) => (
                <td key={i} className={cn("px-2 py-2 text-right tabular text-[13px]", v === null && "text-faint")}>{fmtTarget(r.unit, v, r.cadence)}</td>
              ))}
              <td className={cn("px-2 py-2 text-right tabular text-[13px] font-semibold", r.quarter === null && "font-normal text-faint")}>{fmtTarget(r.unit, r.quarter)}</td>
              <td className="px-6 py-2 text-right">
                <Badge tone="muted" title="No source connected yet. Shown as unknown, never as zero.">
                  <Clock size={10} /> Unknown
                </Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
