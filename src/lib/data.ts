import "server-only";
import { cache } from "react";
import { supabaseServer } from "./supabase/server";
import type { TaskState } from "@/components/ui";
import { todayISO } from "./format";

// Every query runs as the signed-in user; row-level security decides what comes back.

export interface Person {
  id: string;
  name: string;
  role: string;
  title: string | null;
  status: string;
  email: string | null;
  accountability: string | null;
  user_id: string | null;
}
export interface Project {
  id: string;
  key: string;
  name: string;
  business_id: string | null;
  owner_person_id: string | null;
  status: string;
  description: string | null;
  sort: number;
  start_date?: string | null;
  target_date?: string | null;
}
export interface Milestone {
  id: string;
  key: string;
  name: string;
  due_date: string | null;
  owner_person_id: string | null;
  gate_task_id: string | null;
  success_evidence: string | null;
  status: string;
}
export interface Task {
  id: string;
  key: string | null;
  title: string;
  description: string | null;
  project_id: string | null;
  milestone_id: string | null;
  business_id: string | null;
  offer_id: string | null;
  owner_person_id: string | null;
  due_date: string | null;
  state: TaskState;
  priority: "low" | "normal" | "high" | "critical";
  required: boolean;
  evidence: string | null;
  blocked_reason: string | null;
  estimate_hours: number | null;
  source: string | null;
  completed_at: string | null;
  updated_at: string;
  version: number;
  account_id: string | null;
  engagement_id: string | null;
  step_kind: string | null;
  partner_id?: string | null;
  campaign_id?: string | null;
  event_id?: string | null;
  tool_id?: string | null;
  /** Founder-only. Only founders signed in with two-factor ever receive these rows. */
  restricted: boolean;
}
export interface Dep {
  task_id: string;
  depends_on_id: string;
  kind: "hard" | "gate";
}
export interface TaskView extends Task {
  owner: Person | null;
  project: Project | null;
  milestone: Milestone | null;
  deps: TaskView[];
  dependents: TaskView[];
  openDeps: TaskView[];
  waiting: boolean;
  overdue: boolean;
  /** Every project the task belongs to (its main project plus any shared ones). */
  projectIds: string[];
  /** Founder-only prerequisites the reader can't see: counts only, never titles. */
  hiddenBlockers: { open: number; total: number } | null;
}

export const getPeople = cache(async (): Promise<Person[]> => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_people").select("id,name,role,title,status,email,accountability,user_id").order("name");
  return (data ?? []) as Person[];
});

/** The full connected work graph: tasks, dependencies, owners, projects and milestones. */
export const getWorkGraph = cache(async () => {
  const s = await supabaseServer();
  const [tasks, deps, projects, milestones, people, members, hidden] = await Promise.all([
    s.from("pulse_tasks").select("*").order("due_date", { ascending: true, nullsFirst: false }).order("key"),
    s.from("pulse_task_dependencies").select("task_id,depends_on_id,kind"),
    s.from("pulse_projects").select("*").order("sort"),
    s.from("pulse_milestones").select("id,key,name,due_date,owner_person_id,gate_task_id,success_evidence,status").order("due_date"),
    getPeople(),
    s.from("pulse_project_tasks").select("project_id,task_id"),
    s.rpc("pulse_restricted_blockers"),
  ]);
  const hiddenByTask = new Map(
    ((hidden.data ?? []) as { task_id: string; open_count: number; total_count: number }[]).map((h) => [h.task_id, { open: h.open_count, total: h.total_count }]),
  );
  const membership = new Map<string, Set<string>>();
  for (const m of (members.data ?? []) as { project_id: string; task_id: string }[]) {
    if (!membership.has(m.task_id)) membership.set(m.task_id, new Set());
    membership.get(m.task_id)!.add(m.project_id);
  }
  const today = todayISO();
  const personById = new Map(people.map((p) => [p.id, p]));
  const projectById = new Map(((projects.data ?? []) as Project[]).map((p) => [p.id, p]));
  const milestoneById = new Map(((milestones.data ?? []) as Milestone[]).map((m) => [m.id, m]));
  const views = new Map<string, TaskView>();
  for (const t of (tasks.data ?? []) as Task[]) {
    views.set(t.id, {
      ...t,
      owner: t.owner_person_id ? personById.get(t.owner_person_id) ?? null : null,
      project: t.project_id ? projectById.get(t.project_id) ?? null : null,
      milestone: t.milestone_id ? milestoneById.get(t.milestone_id) ?? null : null,
      deps: [],
      dependents: [],
      openDeps: [],
      waiting: false,
      overdue: false,
      projectIds: [...new Set([...(t.project_id ? [t.project_id] : []), ...(membership.get(t.id) ?? [])])],
      hiddenBlockers: hiddenByTask.get(t.id) ?? null,
    });
  }
  for (const d of (deps.data ?? []) as Dep[]) {
    const a = views.get(d.task_id);
    const b = views.get(d.depends_on_id);
    if (!a || !b) continue;
    a.deps.push(b);
    b.dependents.push(a);
  }
  const depKinds = new Map(((deps.data ?? []) as Dep[]).map((d) => [`${d.task_id}:${d.depends_on_id}`, d.kind]));
  for (const v of views.values()) {
    v.openDeps = v.deps.filter((d) => d.state !== "done" && d.state !== "cancelled" && depKinds.get(`${v.id}:${d.id}`) !== "gate");
    v.waiting = (v.openDeps.length > 0 || (v.hiddenBlockers?.open ?? 0) > 0) && v.state !== "done" && v.state !== "cancelled";
    v.overdue = !!v.due_date && v.due_date < today && v.state !== "done" && v.state !== "cancelled";
  }
  return {
    tasks: [...views.values()],
    byId: views,
    projects: (projects.data ?? []) as Project[],
    milestones: (milestones.data ?? []) as Milestone[],
    people,
    depKinds,
  };
});

/** Milestone progress derives from required tasks only (optional tasks never falsely block). */
export function milestoneProgress(tasks: TaskView[], milestone: string | Pick<Milestone, "id" | "gate_task_id">) {
  const m = typeof milestone === "string" ? { id: milestone, gate_task_id: null } : milestone;
  const req = tasks.filter((t) => (t.milestone_id === m.id || t.id === m.gate_task_id) && t.required && t.state !== "cancelled");
  const done = req.filter((t) => t.state === "done").length;
  const blocked = req.filter((t) => t.state === "blocked").length;
  return { total: req.length, done, blocked, pct: req.length ? done / req.length : 0 };
}

/** Critical path into a task: the longest chain of unfinished dependencies. */
export function blockingChain(t: TaskView, seen = new Set<string>()): TaskView[] {
  if (seen.has(t.id)) return [];
  seen.add(t.id);
  let best: TaskView[] = [];
  for (const d of t.openDeps) {
    const chain = [d, ...blockingChain(d, seen)];
    if (chain.length > best.length) best = chain;
  }
  return best;
}

export interface Offer {
  id: string;
  business_id: string;
  name: string;
  billing: string;
  lifecycle: string;
  icp: string | null;
  deliverables: string | null;
  owner_person_id: string | null;
  sort: number;
}
export interface OfferVersion {
  id: string;
  offer_id: string;
  version: number;
  price_usd: number | null;
  currency: string;
  billing: string;
  effective_date: string;
  approval_status: "draft" | "pending" | "approved" | "rejected" | "superseded";
  approved_at: string | null;
  note: string | null;
  created_at: string;
}
export interface OfferRoute {
  id: string;
  from_offer_id: string;
  to_offer_id: string;
  kind: string;
  label: string;
  rule: string | null;
}

export const getOffers = cache(async () => {
  const s = await supabaseServer();
  const [offers, versions, routes] = await Promise.all([
    s.from("pulse_offers").select("*").is("archived_at", null).order("sort"),
    s.from("pulse_offer_versions").select("*").order("version", { ascending: false }),
    s.from("pulse_offer_routes").select("*"),
  ]);
  const vs = ((versions.data ?? []) as OfferVersion[]).map((v) => ({ ...v, price_usd: v.price_usd === null ? null : Number(v.price_usd) }));
  const today = todayISO();
  return {
    offers: ((offers.data ?? []) as Offer[]).map((o) => {
      const mine = vs.filter((v) => v.offer_id === o.id);
      // Current price = latest approved version already in effect; otherwise the latest proposal.
      const current = mine.find((v) => v.approval_status === "approved" && v.effective_date <= today) ?? null;
      const scheduled = mine.find((v) => v.approval_status === "approved" && v.effective_date > today) ?? null;
      const latest = mine[0] ?? null;
      return { ...o, versions: mine, current, scheduled, latest };
    }),
    routes: (routes.data ?? []) as OfferRoute[],
  };
});

export const getBusinesses = cache(async () => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_businesses").select("*").order("sort");
  return (data ?? []) as { id: string; name: string; short_name: string; color: string; role_summary: string | null; kind: "business" | "reporting_container" }[];
});

export const getUnreadCount = cache(async () => {
  const s = await supabaseServer();
  const { count } = await s.from("pulse_notifications").select("id", { count: "exact", head: true }).is("read_at", null);
  return count ?? 0;
});

/** Founder badge: pending approvals plus payments waiting to be confirmed. */
export const getPendingApprovalCount = cache(async () => {
  const s = await supabaseServer();
  const [a, p] = await Promise.all([
    s.from("pulse_approvals").select("id", { count: "exact", head: true }).eq("status", "pending"),
    s.from("pulse_collections").select("id", { count: "exact", head: true }).eq("status", "unconfirmed"),
  ]);
  return (a.count ?? 0) + (p.count ?? 0);
});

export interface KpiTarget {
  metric_key: string;
  label: string;
  unit: "count" | "usd" | "ratio";
  period: string;
  target: number | null;
  visibility: "team" | "founder";
  owner_person_id: string | null;
  source: string;
  business_id: string | null;
  cadence: string | null;
  definition: string | null;
}
export const getKpiTargets = cache(async () => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_kpi_targets").select("metric_key,label,unit,period,target,visibility,owner_person_id,source,business_id,cadence,definition");
  return ((data ?? []) as KpiTarget[]).map((k) => ({ ...k, target: k.target === null ? null : Number(k.target) }));
});
