import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDownRight, ArrowUpRight, ChevronLeft } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { blockingChain, getWorkGraph, getOffers } from "@/lib/data";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime, relativeDue, shortDate } from "@/lib/format";
import { Avatar, Badge, BusinessBadge, Card, CardHeader, FounderOnlyBadge, Notice, StateBadge, cn } from "@/components/ui";
import { TaskList } from "@/components/task-bits";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { addComment, addDependency, removeDependency } from "../../actions";
import { StateControls, TaskEditor } from "./task-controls";

export async function generateMetadata({ params }: PageProps<"/tasks/[id]">): Promise<Metadata> {
  const { id } = await params;
  const { byId } = await getWorkGraph();
  const t = byId.get(id);
  return { title: t ? `${t.key} · ${t.title.slice(0, 50)}` : "Task" };
}

const FIELD_LABEL: Record<string, string> = {
  state: "status", owner_person_id: "owner", due_date: "due date", evidence: "evidence", blocked_reason: "blocker",
  title: "title", description: "description", priority: "priority", estimate_hours: "estimate", completed_at: "completed",
  milestone_id: "milestone", project_id: "project", required: "required",
};

export default async function TaskPage({ params }: PageProps<"/tasks/[id]">) {
  const me = await requireMember();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { byId, people, projects, milestones, depKinds } = await getWorkGraph();
  const t = byId.get(id);
  if (!t) notFound();
  const supabase = await supabaseServer();
  const [{ data: comments }, { data: activity }, { offers }, { data: account }] = await Promise.all([
    supabase.from("pulse_task_comments").select("id,body,created_at,author_person_id").eq("task_id", id).order("created_at"),
    supabase.from("pulse_activity").select("id,action,old_values,new_values,created_at,actor_person_id").eq("entity_type", "task").eq("entity_id", id).order("created_at", { ascending: false }).limit(40),
    getOffers(),
    // The customer this task serves (onboarding). Null if there's none or you can't see that customer.
    t.account_id ? supabase.from("pulse_accounts").select("id,name").eq("id", t.account_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  // The partner, campaign, event or tool this task belongs to.
  const links = (
    await Promise.all(
      (
        [
          ["Partner", "pulse_partners", "name", t.partner_id, (x: string) => `/partners/${x}`],
          ["Campaign", "pulse_campaigns", "name", t.campaign_id, (x: string) => `/marketing/campaigns/${x}`],
          ["Event", "pulse_events", "name", t.event_id, (x: string) => `/events/${x}`],
          ["Tool", "pulse_tools", "name", t.tool_id, (x: string) => `/tech/${x}`],
        ] as const
      ).map(async ([label, table, col, ref, href]) => {
        if (!ref) return null;
        const { data } = await supabase.from(table).select(col).eq("id", ref).maybeSingle();
        return { label, name: (data as Record<string, string> | null)?.[col] ?? "Restricted", href: href(ref) };
      }),
    )
  ).filter((x): x is { label: "Partner" | "Campaign" | "Event" | "Tool"; name: string; href: string } => !!x);
  const personName = (pid: string | null) => people.find((p) => p.id === pid)?.name ?? "System";
  const canEdit = me.is_founder || t.owner_person_id === me.person_id;
  const chain = blockingChain(t);
  const due = relativeDue(t.due_date);
  const offer = offers.find((o) => o.id === t.offer_id);
  const finished = t.state === "done" || t.state === "cancelled";

  return (
    <>
      <Link href="/work" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-text">
        <ChevronLeft size={14} /> My Work
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-3xl">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-faint">{t.key}</span>
            <StateBadge state={t.state} waiting={t.waiting} />
            <BusinessBadge id={t.business_id ?? t.project?.business_id} />
            {t.restricted && <FounderOnlyBadge />}
            {!t.required && <Badge tone="muted">Optional</Badge>}
            {t.priority !== "normal" && <Badge tone={t.priority === "critical" ? "danger" : t.priority === "high" ? "warn" : "muted"}>{t.priority}</Badge>}
          </div>
          <h1 className="mt-1 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[32px]">{t.title}</h1>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {t.state === "blocked" && t.blocked_reason && <Notice tone="danger" title="Blocked">{t.blocked_reason}</Notice>}
          {t.restricted && (
            <Notice tone="plan" title="Founder-only task">
              Only Mitch and Olivia can see this task, its comments and its history. Anyone waiting on it sees only that a founder-only step is still open.
            </Notice>
          )}
          {t.waiting && t.openDeps.length > 0 && (
            <Notice tone="warn" title={`Waiting on ${t.openDeps.length} unfinished ${t.openDeps.length === 1 ? "task" : "tasks"}`}>
              It can&apos;t start until {t.openDeps.map((d) => `${d.key} (${d.owner?.name ?? "unassigned"})`).join(", ")} {t.openDeps.length === 1 ? "is" : "are"} done.
              {chain.length > 1 && <> Longest chain upstream: {chain.map((c) => c.key).join(" ← ")}.</>}
            </Notice>
          )}
          {(t.hiddenBlockers?.open ?? 0) > 0 && (
            <Notice tone="warn" title={`Waiting on ${t.hiddenBlockers!.open} founder-only ${t.hiddenBlockers!.open === 1 ? "step" : "steps"}`}>
              A founder decision has to finish first. Its details are private to Mitch and Olivia; you&apos;ll be notified when this task is ready.
            </Notice>
          )}

          <Card>
            <CardHeader title="Status" subtitle={canEdit ? "Done needs evidence. Blocked needs a reason. Both are kept in the history." : "Only the owner or a founder can change this task."} />
            <div className="p-5">
              <StateControls id={t.id} state={t.state} waiting={t.waiting} canEdit={canEdit} evidence={t.evidence} />
              {t.evidence && (
                <div className="mt-4 rounded-2xl border border-line bg-[#f8f7fe] px-6 py-4">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-faint">Evidence</div>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-text">{linkify(t.evidence)}</p>
                </div>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Details" />
            <div className="p-5">
              {canEdit ? (
                <TaskEditor
                  task={{ id: t.id, title: t.title, description: t.description, due_date: t.due_date, priority: t.priority, estimate_hours: t.estimate_hours, owner_person_id: t.owner_person_id, evidence: t.evidence }}
                  people={people.filter((p) => p.status !== "revoked").map((p) => ({ id: p.id, name: p.name }))}
                  canReassign={me.is_founder}
                />
              ) : (
                <p className="whitespace-pre-wrap text-sm text-muted">{t.description || "No description."}</p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Discussion" subtitle={`${comments?.length ?? 0} ${comments?.length === 1 ? "comment" : "comments"}`} />
            <ul className="divide-y divide-line border-t border-line">
              {(comments ?? []).map((c) => (
                <li key={c.id} className="flex gap-3 px-6 py-3.5">
                  <Avatar name={personName(c.author_person_id)} size={26} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2 text-xs">
                      <span className="font-medium text-text">{personName(c.author_person_id)}</span>
                      <span className="text-faint">{dateTime(c.created_at)}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-text">{linkify(c.body)}</p>
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-line p-5">
              <ActionForm action={addComment} resetOnSuccess>
                <input type="hidden" name="task_id" value={t.id} />
                <textarea name="body" rows={3} required maxLength={4000} placeholder="Add an update, decision or question…" className="block w-full rounded-2xl border border-line-strong bg-surface px-4 py-3 text-sm placeholder:text-faint focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15" />
                <div className="flex justify-end">
                  <SubmitButton size="sm" pendingLabel="Posting…">Comment</SubmitButton>
                </div>
              </ActionForm>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <dl className="divide-y divide-line border-t border-line text-sm">
              <Meta label="Owner">
                <span className="inline-flex items-center gap-2">
                  <Avatar name={t.owner?.name} size={20} /> {t.owner?.name ?? "Unassigned"}
                </span>
              </Meta>
              <Meta label="Due">
                <span className={cn(!finished && due.tone === "danger" && "font-medium text-danger")}>
                  {shortDate(t.due_date)}
                  {!finished && t.due_date && <span className="ml-1.5 text-xs text-faint">({due.label})</span>}
                </span>
              </Meta>
              <Meta label="Project">{t.project ? <Link href={`/work?scope=all&project=${t.project.id}`} className="hover:underline">{t.project.name}</Link> : "—"}</Meta>
              <Meta label="Milestone">{t.milestone ? <Link href="/roadmap" className="hover:underline">{t.milestone.key} · {t.milestone.name}</Link> : "—"}</Meta>
              {t.account_id && (
                <Meta label="Customer">{account ? <Link href={`/customers/${account.id}?tab=delivery`} className="hover:underline">{account.name}</Link> : "Restricted"}</Meta>
              )}
              {links.map((l) => (
                <Meta key={l.label} label={l.label}><Link href={l.href} className="hover:underline">{l.name}</Link></Meta>
              ))}
              <Meta label="Offer">{offer ? <Link href={`/offers/${offer.id}`} className="hover:underline">{offer.name}</Link> : "—"}</Meta>
              <Meta label="Estimate">{t.estimate_hours ? `${t.estimate_hours} h` : "—"}</Meta>
              <Meta label="Source">{t.source ?? "—"}</Meta>
              {t.completed_at && <Meta label="Completed">{dateTime(t.completed_at)}</Meta>}
            </dl>
          </Card>

          <Card>
            <CardHeader title={<span className="inline-flex items-center gap-1.5"><ArrowUpRight size={14} className="text-faint" /> Depends on</span>} subtitle="Must finish before this can start." />
            {t.deps.length ? (
              <ul className="divide-y divide-line border-t border-line">
                {t.deps.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 px-6 py-2.5">
                    <Link href={`/tasks/${d.id}`} className="min-w-0 flex-1 text-[13px] hover:underline">
                      <span className="mr-1.5 font-mono text-[11px] text-faint">{d.key}</span>
                      <span className={cn((d.state === "done" || d.state === "cancelled") && "text-muted line-through")}>{d.title}</span>
                    </Link>
                    {depKinds.get(`${t.id}:${d.id}`) === "gate" && <Badge tone="plan" title="Approval gate: informs, doesn't block">Gate</Badge>}
                    <StateBadge state={d.state} waiting={d.waiting} />
                    {canEdit && (
                      <ActionForm action={removeDependency} className="space-y-0">
                        <input type="hidden" name="task_id" value={t.id} />
                        <input type="hidden" name="depends_on_id" value={d.id} />
                        <button className="rounded px-1 text-xs text-faint hover:text-danger" aria-label={`Remove dependency ${d.key}`} title="Remove dependency">
                          ×
                        </button>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-6 py-4 text-sm text-muted">No dependencies.</p>
            )}
            {canEdit && (
              <div className="border-t border-line px-6 py-3">
                <ActionForm action={addDependency} resetOnSuccess className="space-y-2">
                  <input type="hidden" name="task_id" value={t.id} />
                  <div className="flex gap-2">
                    <input name="depends_on" placeholder="Task ID, e.g. Q1-004" required className="block h-9 w-full rounded-full border border-line-strong px-3.5 text-xs uppercase placeholder:normal-case placeholder:text-faint focus:border-accent focus:outline-none" list="task-keys" />
                    <SubmitButton size="sm" variant="secondary" pendingLabel="…">Add</SubmitButton>
                  </div>
                  <datalist id="task-keys">
                    {[...byId.values()].filter((x) => x.id !== t.id).map((x) => (
                      <option key={x.id} value={x.key ?? ""}>{x.title.slice(0, 60)}</option>
                    ))}
                  </datalist>
                  <p className="text-[11px] text-faint">Circular dependencies are rejected.</p>
                </ActionForm>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title={<span className="inline-flex items-center gap-1.5"><ArrowDownRight size={14} className="text-faint" /> Unlocks</span>} subtitle="These wait on this task." />
            <TaskList tasks={t.dependents} compact empty="Nothing depends on this." />
          </Card>

          <Card>
            <CardHeader title="History" subtitle="Append-only. Every change is recorded." />
            <ul className="max-h-96 space-y-3 overflow-y-auto px-6 py-4">
              {(activity ?? []).map((a) => (
                <li key={a.id} className="text-xs">
                  <div className="text-faint">{dateTime(a.created_at)}</div>
                  <div className="mt-0.5 text-text">
                    <span className="font-medium">{personName(a.actor_person_id)}</span> {describe(a.action, a.old_values, a.new_values, (pid) => personName(pid), milestones, projects)}
                  </div>
                </li>
              ))}
              {!activity?.length && <li className="text-xs text-muted">No changes yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-6 py-2.5">
      <dt className="shrink-0 text-xs text-muted">{label}</dt>
      <dd className="min-w-0 text-right text-[13px] text-text">{children}</dd>
    </div>
  );
}

function describe(
  action: string, oldV: Record<string, unknown> | null, newV: Record<string, unknown> | null, person: (id: string | null) => string,
  milestones: { id: string; key: string }[], projects: { id: string; name: string }[],
) {
  if (action === "insert") return "created this task";
  const keys = Object.keys(newV ?? {}).filter((k) => k in FIELD_LABEL && k !== "completed_at");
  if (!keys.length) return "updated this task";
  const fmt = (k: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return "empty";
    if (k === "owner_person_id") return person(String(v));
    if (k === "milestone_id") return milestones.find((m) => m.id === v)?.key ?? "a milestone";
    if (k === "project_id") return projects.find((p) => p.id === v)?.name ?? "a project";
    if (k === "state") return String(v).replace("_", " ");
    if (k === "description" || k === "evidence" || k === "blocked_reason") return `“${String(v).slice(0, 80)}${String(v).length > 80 ? "…" : ""}”`;
    return String(v);
  };
  return keys.map((k) => `changed ${FIELD_LABEL[k]} from ${fmt(k, oldV?.[k])} to ${fmt(k, newV?.[k])}`).join("; ");
}

/** Render http(s) links in user text as safe anchors. */
function linkify(text: string) {
  const parts = text.split(/(https?:\/\/[^\s<>"']+)/g);
  return parts.map((p, i) =>
    /^https?:\/\//.test(p) ? (
      <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline-offset-2 hover:underline">
        {p}
      </a>
    ) : (
      p
    ),
  );
}
