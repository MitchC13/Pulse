import type { Metadata } from "next";
import Link from "next/link";
import { BellOff, BookCheck, CalendarClock, Clock, Database, Flag, GitBranch, Handshake, Lock, Radio, ShieldQuestion, UserPlus } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getKpiTargets, getPeople, getWorkGraph } from "@/lib/data";
import { WEEKDAYS, getPlan, scorecard } from "@/lib/plan";
import { STAGE, type Stage } from "@/lib/crm-labels";
import { dateTime, usd } from "@/lib/format";
import { Badge, BusinessBadge, Card, CardHeader, FounderOnlyBadge, Notice, PageHeader, PlanBadge, cn } from "@/components/ui";
import { ProgressBar } from "@/components/task-bits";
import { Scorecard } from "@/components/person-plan";

export const metadata: Metadata = { title: "Operating plan" };

export default async function PlanPage() {
  const me = await requireMember();
  const [plan, kpis, people, { tasks, projects }] = await Promise.all([getPlan(), getKpiTargets(), getPeople(), getWorkGraph()]);
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;
  const goals = plan.goals.filter((g) => g.kind === "goal");
  const aspirations = plan.goals.filter((g) => g.kind === "aspiration");
  const projectProgress = (id: string) => {
    const req = tasks.filter((t) => t.projectIds.includes(id) && t.required && t.state !== "cancelled");
    return { done: req.filter((t) => t.state === "done").length, total: req.length };
  };
  const linkedProjectIds = new Set(plan.goalProjects.map((g) => g.project_id));
  const unlinkedProjects = projects.filter((p) => !linkedProjectIds.has(p.id));
  const daily = plan.routines.filter((r) => r.interval === "daily");
  const monthly = plan.routines.filter((r) => r.interval !== "daily" && r.interval !== "weekly");
  const lastRun = plan.importRuns[0];

  return (
    <>
      <PageHeader
        icon={<Flag />}
        title="Operating plan"
        subtitle="Goals, targets, routines, pipelines and the rules we've agreed, all connected to the roadmap. Everything here is a plan; actuals stay Unknown until a real source is connected."
        actions={<PlanBadge />}
      />

      <Card className="mb-6">
        <CardHeader icon={<Flag size={16} />} tile="violet" title="Goals & the projects that deliver them" subtitle="Project progress counts required roadmap tasks only." />
        <div className="grid gap-4 border-t border-line p-6 md:grid-cols-2 xl:grid-cols-3">
          {goals.map((g) => {
            const ps = plan.goalProjects.filter((gp) => gp.goal_id === g.id).map((gp) => projects.find((p) => p.id === gp.project_id)).filter((p) => !!p);
            return (
              <div key={g.id} className="rounded-2xl border border-line p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-faint">{g.key}</span>
                  <span className="flex items-center gap-1.5">
                    <BusinessBadge id={g.business_id} />
                    {g.visibility === "founder" && <FounderOnlyBadge />}
                  </span>
                </div>
                <h3 className="mt-1 text-[14px] font-semibold text-ink">{g.name}</h3>
                <p className="mt-0.5 text-[12px] text-muted">{[g.horizon, name(g.owner_person_id)].filter(Boolean).join(" · ")}</p>
                {g.success_measure && <p className="mt-2 text-[12.5px] text-text">{g.success_measure}</p>}
                <ul className="mt-3 space-y-2">
                  {ps.map((p) => {
                    const pr = projectProgress(p.id);
                    return (
                      <li key={p.id}>
                        <Link href={`/work?scope=all&project=${p.id}`} className="text-[12.5px] hover:underline">{p.name}</Link>
                        <div className="mt-1 flex items-center gap-2">
                          <ProgressBar value={pr.total ? pr.done / pr.total : 0} />
                          <span className="shrink-0 text-[11px] tabular text-muted">{pr.done}/{pr.total}</span>
                        </div>
                      </li>
                    );
                  })}
                  {ps.length === 0 && <li className="text-[12px] text-faint">No project linked yet.</li>}
                </ul>
              </div>
            );
          })}
          {goals.length === 0 && <p className="text-sm text-muted">No goals recorded yet.</p>}
        </div>
        {unlinkedProjects.length > 0 && (
          <p className="border-t border-line px-6 py-3 text-[12px] text-faint">
            Not yet linked to a goal: {unlinkedProjects.map((p) => p.name).join(", ")}.
          </p>
        )}
      </Card>

      <Card className="mb-6">
        <CardHeader icon={<CalendarClock size={16} />} tile="green" title="Team scorecard · Q1" subtitle="Who owns each number, by month. Weekly targets are per week; month-end targets are counts on the last day." action={<PlanBadge />} />
        <Scorecard rows={scorecard(kpis)} showOwner people={people} />
      </Card>

      <Card className="mb-6">
        <CardHeader icon={<Clock size={16} />} tile="blue" title="Weekly rhythm" subtitle="Proposed routines. Calendar sync is off until a founder approves it; nothing is booked." />
        <div className="grid gap-3 border-t border-line p-6 sm:grid-cols-2 lg:grid-cols-5">
          {WEEKDAYS.map((d) => (
            <div key={d} className="rounded-2xl border border-line bg-canvas/60 p-3">
              <div className="eyebrow mb-2 text-[10.5px] text-faint">{d}</div>
              <ul className="space-y-2">
                {plan.routines.filter((r) => r.interval === "weekly" && r.weekday === d).map((r) => (
                  <li key={r.id} className="rounded-xl bg-surface px-2.5 py-2 text-[12.5px] shadow-[var(--shadow-card)]">
                    <div className="font-medium text-text">{r.title}</div>
                    <div className="text-[11px] text-muted">{name(r.owner_person_id) ?? "Unassigned"}</div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="grid gap-x-8 gap-y-2 border-t border-line px-6 py-4 text-[12.5px] md:grid-cols-2">
          <div><span className="font-semibold text-ink">Daily:</span> {daily.map((r) => `${r.title} (${name(r.owner_person_id) ?? "?"})`).join(", ") || "none"}</div>
          <div><span className="font-semibold text-ink">Monthly:</span> {monthly.map((r) => `${r.title} (${name(r.owner_person_id) ?? "?"})`).join(", ") || "none"}</div>
        </div>
      </Card>

      <Card className="mb-6">
        <CardHeader icon={<GitBranch size={16} />} tile="orange" title="Pipelines" subtitle="The stages each team works in, and which PULSE deal stage each one counts as. Automation is off on every pipeline." />
        <ul className="divide-y divide-line border-t border-line">
          {plan.pipelines.map((p) => (
            <li key={p.id} className="px-6 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[11px] text-faint">{p.key}</span>
                <span className="text-[14px] font-semibold text-ink">{p.name}</span>
                <BusinessBadge id={p.business_id} />
                <Badge tone="muted">{p.record_type}</Badge>
                {p.visibility === "founder" && <FounderOnlyBadge />}
                <span className="text-[12px] text-muted">· {name(p.owner_person_id) ?? "No owner"}</span>
              </div>
              <ol className="mt-2.5 flex flex-wrap gap-1.5">
                {p.stages.map((s) => (
                  <li key={s.id} className="rounded-full border border-line bg-canvas px-2.5 py-1 text-[11.5px] text-text" title={s.maps_to ? `Counts as “${STAGE[s.maps_to as Stage]?.label ?? s.maps_to}” in PULSE` : "Not mapped to a PULSE stage"}>
                    {s.name}
                    {s.maps_to && p.record_type === "deal" && <span className="ml-1 text-faint">→ {STAGE[s.maps_to as Stage]?.label ?? s.maps_to}</span>}
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      </Card>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader icon={<Radio size={16} />} tile="pink" title="Channels" subtitle="Where demand comes from, and who runs each one." />
          <ul className="divide-y divide-line border-t border-line">
            {plan.channels.map((c) => (
              <li key={c.id} className="flex items-start justify-between gap-3 px-6 py-2.5">
                <div className="min-w-0 text-[13px]">
                  <div className="flex items-center gap-2">
                    {c.name} <BusinessBadge id={c.business_id} />
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-muted">
                    {[c.channel, c.cadence, name(c.owner_person_id) ?? (c.owner_reference ? `${c.owner_reference} (role not filled)` : null)].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <Badge tone={c.status === "primary" ? "accent" : c.status === "consent_required" ? "warn" : "muted"}>{c.status.replace(/_/g, " ")}</Badge>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHeader icon={<BellOff size={16} />} tile="pink" title="Alert rules" subtitle="Written down so the team knows what will happen. Every rule is off; none can send anything outside PULSE." />
          <ul className="divide-y divide-line border-t border-line">
            {plan.alerts.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-3 px-6 py-2.5">
                <div className="min-w-0 text-[13px]">
                  {a.name}
                  <div className="mt-0.5 text-[11.5px] text-muted">
                    {[a.action, a.timing, `to ${name(a.recipient_person_id) ?? a.recipient_reference ?? "?"}`].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <button disabled className="shrink-0 cursor-not-allowed rounded-full border border-line px-2.5 py-0.5 text-[11px] font-semibold text-faint" title="Off until the founders approve automation. Turning a rule on is a separate, approved step.">
                  Off
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader icon={<UserPlus size={16} />} tile="violet" title="Hiring plans" subtitle="Conditional. No one is hired or invited until every condition is met and a founder approves." />
          <ul className="divide-y divide-line border-t border-line">
            {plan.hiring.map((h) => {
              const decision = tasks.find((t) => t.id === h.decision_task_id);
              return (
                <li key={h.id} className="px-6 py-3">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <span className="flex items-center gap-2 font-medium text-text">{h.role} <BusinessBadge id={h.business_id} /></span>
                    <Badge tone="plan">{h.status}</Badge>
                  </div>
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">
                    {h.criteria.map((c) => (
                      <li key={c} className="rounded-full bg-canvas px-2 py-0.5 text-[11px] text-muted">{c}</li>
                    ))}
                  </ul>
                  <div className="mt-1.5 text-[11.5px] text-faint">
                    {decision ? (
                      <>Decision: <Link href={`/tasks/${decision.id}`} className="font-mono hover:underline">{decision.key}</Link></>
                    ) : h.decision_task_id ? (
                      "Decision is a founder-only step."
                    ) : (
                      "No decision scheduled yet."
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {plan.plannedRoles.length > 0 && (
            <div className="border-t border-line px-6 py-3">
              <div className="eyebrow mb-1.5 text-[10.5px] text-faint">Future roles (not people, not invited)</div>
              <ul className="space-y-1 text-[12.5px]">
                {plan.plannedRoles.map((r) => (
                  <li key={r.id}>
                    <span className="font-medium text-text">{r.title ?? r.display_name}</span>
                    <span className="text-muted"> · {r.accountability}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card>
          <CardHeader icon={<ShieldQuestion size={16} />} tile="orange" title="Claims to verify" subtitle="Things we've said informally. Not results, and not for marketing until evidence is attached." />
          <ul className="divide-y divide-line border-t border-line">
            {plan.evidence.map((e) => (
              <li key={e.id} className="px-6 py-3 text-[13px]">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-text">{e.claim}</span>
                  <Badge tone="warn">Unverified</Badge>
                </div>
                {e.verification_needed && <div className="mt-1 text-[11.5px] text-muted">Needs: {e.verification_needed}</div>}
                {!e.public_use_allowed && <div className="mt-0.5 text-[11px] text-faint">Not approved for public use.</div>}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {me.is_founder ? (
        <section>
          <div className="mb-3 flex items-center gap-2">
            <Lock size={15} className="text-plan" />
            <h2 className="text-[20px] font-extrabold tracking-[-0.02em] text-ink">Founder-only</h2>
            <span className="text-[13px] text-muted">Visible to Mitch and Olivia with two-factor. Hidden from the team everywhere in PULSE.</span>
          </div>
          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader icon={<Flag size={16} />} tile="violet" title="Long-term ambition" action={<FounderOnlyBadge />} />
              <ul className="divide-y divide-line border-t border-line">
                {aspirations.map((a) => (
                  <li key={a.id} className="px-6 py-3 text-[13px]">
                    <div className="font-semibold text-ink">{a.name}</div>
                    {a.target_mrr_usd !== null && <div className="mt-0.5 text-[12px] text-muted">{usd(a.target_mrr_usd)} monthly recurring revenue</div>}
                    <div className="mt-1"><Badge tone="plan">Aspiration, not a forecast</Badge></div>
                    {a.notes && <p className="mt-1.5 text-[12px] text-muted">{a.notes}</p>}
                  </li>
                ))}
                {aspirations.length === 0 && <li className="px-6 py-3 text-sm text-muted">None recorded.</li>}
              </ul>
            </Card>
            <Card>
              <CardHeader icon={<Handshake size={16} />} tile="green" title="Commercial models" subtitle="Proposed terms only. None is a signed agreement or active." action={<FounderOnlyBadge />} />
              <ul className="divide-y divide-line border-t border-line">
                {plan.models.map((m) => (
                  <li key={m.id} className="px-6 py-3 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-text">{m.name}</span>
                      <Badge tone="muted">{m.status.replace(/_/g, " ")}</Badge>
                    </div>
                    <dl className="mt-1 space-y-0.5 text-[11.5px] text-muted">
                      {Object.entries(m.terms).map(([k, v]) => (
                        <div key={k}><dt className="inline text-faint">{k.replace(/_/g, " ")}: </dt><dd className="inline">{typeof v === "number" && v < 1 ? `${Math.round(v * 100)}%` : String(v)}</dd></div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
              <div className="border-t border-line px-6 py-3 text-[12px]">
                <Link href="/partners" className="font-medium text-accent hover:underline">Partner prospects are on the Partners page →</Link>
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader icon={<Database size={16} />} tile="blue" title="Data imports" subtitle="Every preview and apply of the operating data pack, with what changed and what was kept." action={<FounderOnlyBadge />} />
            {lastRun ? (
              <>
                <ImportReport report={lastRun.report} mode={lastRun.mode} people={people} />
                <ul className="divide-y divide-line border-t border-line text-[12px]">
                  {plan.importRuns.map((r) => (
                    <li key={r.id} className="flex items-center justify-between px-6 py-2">
                      <span>{dateTime(r.created_at)}</span>
                      <Badge tone={r.mode === "apply" ? "good" : "muted"}>{r.mode}</Badge>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="border-t border-line px-6 py-4 text-sm text-muted">No imports yet.</p>
            )}
          </Card>
        </section>
      ) : (
        <Notice tone="plan" title="Some planning records are founder-only">
          Partner terms, long-term ambitions and private forecasts are kept to the founders. Where a task of yours waits on one, you&apos;ll see &ldquo;a founder-only step&rdquo; instead of the details.
        </Notice>
      )}
    </>
  );
}

type Report = {
  mode?: string;
  as_of?: string;
  entities?: Record<string, { inserted: number; updated: number; unchanged: number; conflicts: { id: string; diffs: { field: string; live: unknown; pack: unknown }[] }[] }>;
  issues?: unknown[];
  checks?: Record<string, unknown>;
};

function ImportReport({ report, mode, people }: { report: Record<string, unknown>; mode: string; people: { id: string; name: string }[] }) {
  const r = report as Report;
  const entities = Object.entries(r.entities ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const show = (v: unknown) => {
    if (typeof v === "string") return people.find((p) => p.id === v)?.name ?? (v.length > 80 ? v.slice(0, 78) + "…" : v);
    if (Array.isArray(v)) return `${v.length} items`;
    return String(v);
  };
  const conflicts = entities.flatMap(([k, e]) => e.conflicts.map((c) => ({ entity: k, ...c })));
  return (
    <div className="border-t border-line">
      <div className="flex flex-wrap gap-x-6 gap-y-1 px-6 py-3 text-[12px] text-muted">
        <span>Latest: <span className="font-semibold text-ink">{mode}</span></span>
        <span>Pack as of {r.as_of}</span>
        <span>{(r.issues ?? []).length} issues</span>
        <span>{conflicts.length} conflicts (live value kept)</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] text-[12px]">
          <thead>
            <tr className="text-left text-[10.5px] uppercase tracking-wide text-faint">
              <th className="px-6 py-1.5 font-medium">Record type</th>
              <th className="px-2 py-1.5 text-right font-medium">New</th>
              <th className="px-2 py-1.5 text-right font-medium">Filled in</th>
              <th className="px-2 py-1.5 text-right font-medium">Unchanged</th>
              <th className="px-6 py-1.5 text-right font-medium">Conflicts</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {entities.map(([k, e]) => (
              <tr key={k}>
                <td className="px-6 py-1.5 text-text">{k.replace(/_/g, " ")}</td>
                <td className="px-2 py-1.5 text-right tabular">{e.inserted}</td>
                <td className="px-2 py-1.5 text-right tabular">{e.updated}</td>
                <td className="px-2 py-1.5 text-right tabular text-muted">{e.unchanged}</td>
                <td className={cn("px-6 py-1.5 text-right tabular", e.conflicts.length > 0 && "font-semibold text-warn")}>{e.conflicts.length}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {conflicts.length > 0 && (
        <details className="border-t border-line px-6 py-3">
          <summary className="cursor-pointer text-[12px] font-medium text-accent">Show conflicts (PULSE kept its current value)</summary>
          <ul className="mt-2 space-y-1.5 text-[11.5px]">
            {conflicts.map((c) =>
              c.diffs.map((d) => (
                <li key={`${c.entity}:${c.id}:${d.field}`} className="text-muted">
                  <span className="font-mono text-faint">{c.id}</span> {d.field}: kept <span className="text-text">{show(d.live)}</span>, pack had <span className="text-text">{show(d.pack)}</span>
                </li>
              )),
            )}
          </ul>
        </details>
      )}
      <div className="flex items-center gap-1.5 border-t border-line px-6 py-2 text-[11.5px] text-faint">
        <BookCheck size={12} /> Checks: automation switched on {String(r.checks?.automation_switched_on ?? "?")}, integrations connected {String(r.checks?.integrations_connected ?? "?")}, sandbox records imported {String(r.checks?.sandbox_records_imported ?? "?")}.
      </div>
    </div>
  );
}
