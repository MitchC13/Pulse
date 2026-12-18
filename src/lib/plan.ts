import "server-only";
import { cache } from "react";
import { supabaseServer } from "./supabase/server";
import type { KpiTarget } from "./data";

// The operating plan: goals, routines, pipelines, channels, alert rules, hiring and evidence.
// Every query runs as the signed-in user, so founder-only rows simply don't come back for anyone else.

export interface Goal {
  id: string;
  key: string;
  name: string;
  business_id: string | null;
  owner_person_id: string | null;
  horizon: string | null;
  status: string;
  success_measure: string | null;
  kind: "goal" | "aspiration";
  target_mrr_usd: number | null;
  visibility: "team" | "founder";
  notes: string | null;
}
export interface Routine {
  id: string;
  title: string;
  weekday: string | null;
  interval: string;
  owner_person_id: string | null;
  description: string | null;
  business_id: string | null;
  schedule_hint: string | null;
  status: string;
  calendar_sync_enabled: boolean;
}
export interface PipelineStage {
  id: string;
  name: string;
  order: number;
  maps_to: string | null;
}
export interface PipelineDef {
  id: string;
  key: string;
  name: string;
  business_id: string | null;
  owner_person_id: string | null;
  primary_offer_id: string | null;
  record_type: "deal" | "delivery" | "partner";
  deal_pipeline: string | null;
  stages: PipelineStage[];
  visibility: "team" | "founder";
  automation_enabled: boolean;
}
export interface Channel {
  id: string;
  key: string;
  business_id: string | null;
  name: string;
  channel: string | null;
  offer_id: string | null;
  cadence: string | null;
  owner_person_id: string | null;
  owner_reference: string | null;
  status: string;
}
export interface PlannedRole {
  id: string;
  key: string;
  display_name: string;
  title: string | null;
  business_id: string | null;
  accountability: string | null;
  status: string;
}
export interface HiringPlan {
  id: string;
  key: string;
  role: string;
  business_id: string | null;
  owner_person_id: string | null;
  status: string;
  criteria: string[];
  decision_task_id: string | null;
  onboarding_task_id: string | null;
}
export interface EvidenceNote {
  id: string;
  key: string;
  claim: string;
  status: string;
  source_note: string | null;
  verification_needed: string | null;
  public_use_allowed: boolean;
}
export interface AlertRule {
  id: string;
  key: string;
  name: string;
  trigger_kind: string;
  recipient_person_id: string | null;
  recipient_reference: string | null;
  action: string | null;
  timing: string | null;
  channel: string | null;
  enabled: boolean;
}
export interface CommercialModel {
  id: string;
  key: string;
  name: string;
  status: string;
  terms: Record<string, unknown>;
  activation_allowed: boolean;
}
export interface ImportRun {
  id: string;
  source: string;
  mode: string;
  report: Record<string, unknown>;
  created_at: string;
}

export const getPlan = cache(async () => {
  const s = await supabaseServer();
  const [goals, goalProjects, routines, pipelines, channels, roles, hiring, evidence, alerts, models, runs] = await Promise.all([
    s.from("pulse_goals").select("*").order("key"),
    s.from("pulse_goal_projects").select("goal_id,project_id"),
    s.from("pulse_cadence").select("*"),
    s.from("pulse_pipeline_defs").select("*").order("key"),
    s.from("pulse_channels").select("*").order("key"),
    s.from("pulse_planned_roles").select("*").order("key"),
    s.from("pulse_hiring_plans").select("*").order("key"),
    s.from("pulse_evidence_notes").select("*").order("key"),
    s.from("pulse_alert_rules").select("*").order("key"),
    s.from("pulse_commercial_models").select("*").order("key"),
    s.from("pulse_import_runs").select("id,source,mode,report,created_at").order("created_at", { ascending: false }).limit(10),
  ]);
  return {
    goals: ((goals.data ?? []) as Goal[]).map((g) => ({ ...g, target_mrr_usd: g.target_mrr_usd === null ? null : Number(g.target_mrr_usd) })),
    goalProjects: (goalProjects.data ?? []) as { goal_id: string; project_id: string }[],
    routines: ((routines.data ?? []) as Routine[]).sort((a, b) => routineOrder(a) - routineOrder(b) || a.title.localeCompare(b.title)),
    pipelines: ((pipelines.data ?? []) as PipelineDef[]).map((p) => ({ ...p, stages: [...(p.stages ?? [])].sort((a, b) => a.order - b.order) })),
    channels: (channels.data ?? []) as Channel[],
    plannedRoles: (roles.data ?? []) as PlannedRole[],
    hiring: (hiring.data ?? []) as HiringPlan[],
    evidence: (evidence.data ?? []) as EvidenceNote[],
    alerts: (alerts.data ?? []) as AlertRule[],
    models: (models.data ?? []) as CommercialModel[],
    importRuns: (runs.data ?? []) as ImportRun[],
  };
});

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] as const;

function routineOrder(r: Routine) {
  if (r.interval === "daily") return 0;
  if (r.interval === "weekly") return 1 + Math.max(0, WEEKDAYS.indexOf((r.weekday ?? "") as (typeof WEEKDAYS)[number]));
  return 10;
}

export const Q1_MONTHS = [
  { period: "2027-01", label: "Jan" },
  { period: "2027-02", label: "Feb" },
  { period: "2027-03", label: "Mar" },
] as const;

export interface ScorecardRow {
  metric_key: string;
  label: string;
  unit: KpiTarget["unit"];
  cadence: string | null;
  definition: string | null;
  owner_person_id: string | null;
  business_id: string | null;
  visibility: KpiTarget["visibility"];
  months: (number | null)[];
  quarter: number | null;
}

/** One row per metric: the monthly plan targets (Jan–Mar) and the quarter target if one was set. */
export function scorecard(kpis: KpiTarget[]): ScorecardRow[] {
  const rows = new Map<string, ScorecardRow>();
  for (const k of kpis) {
    const isMonth = Q1_MONTHS.some((m) => m.period === k.period);
    if (!isMonth && k.period !== "2027-Q1") continue;
    let r = rows.get(k.metric_key);
    if (!r) {
      r = { metric_key: k.metric_key, label: k.label, unit: k.unit, cadence: k.cadence, definition: k.definition, owner_person_id: k.owner_person_id, business_id: k.business_id, visibility: k.visibility, months: [null, null, null], quarter: null };
      rows.set(k.metric_key, r);
    }
    if (k.period === "2027-Q1") r.quarter = k.target;
    else r.months[Q1_MONTHS.findIndex((m) => m.period === k.period)] = k.target;
    r.cadence ??= k.cadence;
    r.definition ??= k.definition;
    r.owner_person_id ??= k.owner_person_id;
    if (k.visibility === "founder") r.visibility = "founder";
  }
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export const cadenceSuffix = (c: string | null) => (c === "weekly" ? " / wk" : c === "daily" ? " / day" : "");
