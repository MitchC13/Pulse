"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFounder, requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { CALC_VERSION, computeScenario, type Assumptions, type MonthDrivers } from "@/lib/finance/engine";
import type { ActionResult } from "@/components/action-form";

// Every action re-checks identity here; the database enforces the same rules again (RLS + triggers).

const fail = (message: string): ActionResult => ({ ok: false, message });
const done = (message?: string): ActionResult => {
  revalidatePath("/", "layout");
  return { ok: true, message };
};
function dbMessage(e: { message?: string; code?: string } | null): string {
  if (!e) return "Something went wrong.";
  if (e.code === "42501") return e.message?.includes("row-level security") ? "You don't have permission to do that." : (e.message ?? "Not allowed.");
  if (e.code === "23505") return "That already exists.";
  return e.message ?? "Something went wrong.";
}
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
const optStr = (fd: FormData, k: string) => str(fd, k) || null;

// ---------------------------------------------------------------- tasks

const TaskState = z.enum(["planned", "in_progress", "blocked", "done", "cancelled"]);

export async function changeTaskState(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = z.uuid().safeParse(str(fd, "id"));
  const state = TaskState.safeParse(str(fd, "state"));
  if (!id.success || !state.success) return fail("Invalid request.");
  const patch: Record<string, unknown> = { state: state.data };
  if (fd.has("evidence")) patch.evidence = optStr(fd, "evidence");
  if (fd.has("blocked_reason")) patch.blocked_reason = optStr(fd, "blocked_reason");
  if (state.data !== "blocked" && !fd.has("blocked_reason")) patch.blocked_reason = null;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_tasks").update(patch).eq("id", id.data).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Only the task owner or a founder can change this task.");
  return done();
}

export async function updateTaskDetails(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const id = z.uuid().safeParse(str(fd, "id"));
  if (!id.success) return fail("Invalid request.");
  const schema = z.object({
    title: z.string().min(1, "Title is required").max(300),
    description: z.string().max(8000).nullable(),
    due_date: z.iso.date().nullable(),
    priority: z.enum(["low", "normal", "high", "critical"]),
    estimate_hours: z.coerce.number().min(0).max(999).nullable(),
    evidence: z.string().max(4000).nullable(),
  });
  const parsed = schema.safeParse({
    title: str(fd, "title"),
    description: optStr(fd, "description"),
    due_date: optStr(fd, "due_date"),
    priority: str(fd, "priority") || "normal",
    estimate_hours: optStr(fd, "estimate_hours"),
    evidence: optStr(fd, "evidence"),
  });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the fields.");
  const patch: Record<string, unknown> = { ...parsed.data };
  if (me.is_founder) {
    const owner = optStr(fd, "owner_person_id");
    if (fd.has("owner_person_id")) patch.owner_person_id = owner;
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_tasks").update(patch).eq("id", id.data).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Only the task owner or a founder can edit this task.");
  return done("Saved.");
}

export async function createTask(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const parsed = z
    .object({
      title: z.string().min(1, "Give the task a title").max(300),
      description: z.string().max(8000).nullable(),
      due_date: z.iso.date().nullable(),
      priority: z.enum(["low", "normal", "high", "critical"]),
      project_id: z.uuid().nullable(),
      milestone_id: z.uuid().nullable(),
      business_id: z.string().nullable(),
      offer_id: z.string().nullable(),
      owner_person_id: z.uuid().nullable(),
      required: z.boolean(),
    })
    .safeParse({
      title: str(fd, "title"),
      description: optStr(fd, "description"),
      due_date: optStr(fd, "due_date"),
      priority: str(fd, "priority") || "normal",
      project_id: optStr(fd, "project_id"),
      milestone_id: optStr(fd, "milestone_id"),
      business_id: optStr(fd, "business_id"),
      offer_id: optStr(fd, "offer_id"),
      owner_person_id: me.is_founder ? optStr(fd, "owner_person_id") : me.person_id,
      required: fd.get("required") === "on",
    });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the fields.");
  const supabase = await supabaseServer();
  // Next readable key for tasks created in PULSE (PH-001, ...). Keys never change once assigned.
  const { data: keys } = await supabase.from("pulse_tasks").select("key").like("key", "PH-%");
  const n = Math.max(0, ...(keys ?? []).map((k) => Number(String(k.key).slice(3)) || 0)) + 1;
  const { data, error } = await supabase
    .from("pulse_tasks")
    .insert({ ...parsed.data, owner_person_id: parsed.data.owner_person_id ?? me.person_id, key: `PH-${String(n).padStart(3, "0")}`, created_by: me.person_id, source: "PULSE" })
    .select("id")
    .single();
  if (error) return fail(dbMessage(error));
  revalidatePath("/", "layout");
  redirect(`/tasks/${data.id}`);
}

export async function addComment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const id = z.uuid().safeParse(str(fd, "task_id"));
  const body = str(fd, "body");
  if (!id.success) return fail("Invalid request.");
  if (!body) return fail("Write a comment first.");
  if (body.length > 4000) return fail("Keep comments under 4,000 characters.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_task_comments").insert({ task_id: id.data, author_person_id: me.person_id, body });
  if (error) return fail(dbMessage(error));
  return done();
}

export async function addDependency(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const taskId = z.uuid().safeParse(str(fd, "task_id"));
  const dep = str(fd, "depends_on");
  if (!taskId.success || !dep) return fail("Choose a task.");
  const supabase = await supabaseServer();
  const { data: target } = await supabase.from("pulse_tasks").select("id").eq("key", dep.toUpperCase()).maybeSingle();
  const dependsOn = target?.id ?? (z.uuid().safeParse(dep).success ? dep : null);
  if (!dependsOn) return fail("No task with that ID.");
  const { error } = await supabase.from("pulse_task_dependencies").insert({ task_id: taskId.data, depends_on_id: dependsOn, kind: "hard" });
  if (error) return fail(dbMessage(error));
  return done();
}

export async function removeDependency(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const a = z.uuid().safeParse(str(fd, "task_id"));
  const b = z.uuid().safeParse(str(fd, "depends_on_id"));
  if (!a.success || !b.success) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_task_dependencies").delete().eq("task_id", a.data).eq("depends_on_id", b.data).select("task_id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Only the task owner or a founder can change dependencies.");
  return done();
}

export async function updateMilestoneDate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireFounder();
  const id = z.uuid().safeParse(str(fd, "id"));
  const due = z.iso.date().safeParse(str(fd, "due_date"));
  if (!id.success || !due.success) return fail("Pick a valid date.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_milestones").update({ due_date: due.data }).eq("id", id.data).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Founder two-factor verification is required to move milestones.");
  return done("Milestone date updated.");
}

// ---------------------------------------------------------------- notifications

export async function markNotificationsRead(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const supabase = await supabaseServer();
  const id = str(fd, "id");
  let q = supabase.from("pulse_notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  if (id) q = q.eq("id", id);
  const { error } = await q;
  if (error) return fail(dbMessage(error));
  return done();
}

// ---------------------------------------------------------------- offers & approvals

export async function proposeOfferVersion(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const parsed = z
    .object({
      offer_id: z.string().min(1),
      price: z.coerce.number().min(0, "Price can't be negative").max(10_000_000).nullable(),
      billing: z.enum(["one_time", "monthly", "annual", "usage", "production"]),
      effective_date: z.iso.date("Pick an effective date"),
      note: z.string().min(3, "Say why the price is changing").max(2000),
    })
    .safeParse({
      offer_id: str(fd, "offer_id"),
      price: optStr(fd, "price"),
      billing: str(fd, "billing"),
      effective_date: str(fd, "effective_date"),
      note: str(fd, "note"),
    });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the fields.");
  const p = parsed.data;
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_propose_offer_version", {
    p_offer_id: p.offer_id,
    p_price_usd: p.price,
    p_billing: p.billing,
    p_effective_date: p.effective_date,
    p_note: p.note,
  });
  if (error) return fail(dbMessage(error));
  return done("Sent to the founders for approval. The current price stays in effect until it's approved.");
}

export async function submitOfferVersion(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = z.uuid().safeParse(str(fd, "version_id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_submit_offer_version", { p_version_id: id.data });
  if (error) return fail(dbMessage(error));
  return done("Submitted for approval.");
}

export async function decideApproval(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireFounder();
  const id = z.uuid().safeParse(str(fd, "id"));
  const decision = z.enum(["approve", "reject"]).safeParse(str(fd, "decision"));
  const hash = str(fd, "payload_hash");
  const note = optStr(fd, "note");
  if (!id.success || !decision.success || !hash) return fail("Invalid request.");
  if (decision.data === "reject" && !note) return fail("Add a short reason when rejecting.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_decide_approval", {
    p_approval_id: id.data,
    p_decision: decision.data,
    p_note: note,
    p_payload_hash: hash,
  });
  if (error) return fail(dbMessage(error));
  const status = (data as { status?: string } | null)?.status;
  if (status === "failed") return fail("The version changed after the request was made, so nothing was applied.");
  return done(decision.data === "approve" ? "Approved and applied." : "Rejected.");
}

// ---------------------------------------------------------------- people

export async function invitePerson(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireFounder();
  const parsed = z
    .object({
      person_id: z.uuid(),
      email: z.email("Enter a valid email"),
      role: z.enum(["founder", "marketing", "technology", "sales", "member_success", "viewer"]),
    })
    .safeParse({ person_id: str(fd, "person_id"), email: str(fd, "email").toLowerCase(), role: str(fd, "role") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the fields.");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_invite", { p_person_id: parsed.data.person_id, p_email: parsed.data.email, p_role: parsed.data.role });
  if (error) return fail(dbMessage(error));
  return done(
    `Invite recorded for ${parsed.data.email}. PULSE doesn't send email yet: tell them to create an account with this address; they're let in on first sign-in.`,
  );
}

export async function revokeAccess(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireFounder();
  const id = z.uuid().safeParse(str(fd, "person_id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_revoke_access", { p_person_id: id.data });
  if (error) return fail(dbMessage(error));
  return done("Access revoked. Their next request is denied.");
}

// ---------------------------------------------------------------- finance (founder + MFA, enforced by RLS too)

const NumOrNull = z.number().finite().nullable();
const AssumptionsSchema = z.object({
  acquisition_price_usd: NumOrNull,
  recruiting_price_usd: NumOrNull,
  acquisition_coaching_price_usd: NumOrNull,
  recruiting_coaching_price_usd: NumOrNull,
  seo_price_usd: NumOrNull,
  fx_cad_per_usd: NumOrNull,
  isaac_per_install_cad: NumOrNull,
  isaac_fee_applies_to_recruiting: z.boolean(),
  acquisition_coaching_direct_cost_usd: NumOrNull,
  recruiting_coaching_direct_cost_usd: NumOrNull,
  seo_direct_cost_usd: NumOrNull,
  closer_commission_rate: NumOrNull,
  partner_commission_rate: NumOrNull,
  partner_bulk_price_usd: NumOrNull,
  cash_reserve_usd: NumOrNull,
  paid_cac_ceiling_usd: NumOrNull,
  seo_min_gross_margin: NumOrNull,
  held_call_close_rate: NumOrNull,
  coaching_delay_days: NumOrNull,
}) satisfies z.ZodType<Assumptions>;
const MonthSchema = z.object({
  period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  acquisition_installs: NumOrNull,
  recruiting_installs: NumOrNull,
  active_acquisition_coaching: NumOrNull,
  active_recruiting_coaching: NumOrNull,
  active_seo_accounts: NumOrNull,
  partner_acquisition_sales_included: NumOrNull,
  acquisition_ads_usd: NumOrNull,
  recruiting_ads_usd: NumOrNull,
  fixed_overhead_usd: NumOrNull,
  incremental_tools_usd: NumOrNull,
  sdr_pilot_usd: NumOrNull,
  event_budget_usd: NumOrNull,
}) satisfies z.ZodType<MonthDrivers>;
const ScenarioPayload = z.object({
  id: z.uuid().nullable(),
  based_on: z.uuid().nullable(),
  name: z.string().min(1, "Name the scenario").max(120),
  kind: z.enum(["downside", "upside", "custom"]),
  notes: z.string().max(4000).nullable(),
  assumptions: AssumptionsSchema,
  months: z.array(MonthSchema).min(1).max(36),
});

export type SaveScenarioResult = { ok: true; id: string } | { ok: false; message: string };

/** Save a scenario copy. The base (roadmap) scenario is never overwritten. */
export async function saveScenario(payload: unknown): Promise<SaveScenarioResult> {
  const me = await requireFounder();
  const parsed = ScenarioPayload.safeParse(payload);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Invalid scenario." };
  const s = parsed.data;
  const supabase = await supabaseServer();
  const row = { name: s.name, kind: s.kind, notes: s.notes, assumptions: s.assumptions, months: s.months, status: "saved" };
  if (s.id) {
    const { data: existing } = await supabase.from("pulse_scenarios").select("kind,status").eq("id", s.id).maybeSingle();
    if (!existing) return { ok: false, message: "Scenario not found." };
    if (existing.kind === "base" || existing.status === "locked") return { ok: false, message: "The base case is read-only. Save as a new scenario." };
    const { error } = await supabase.from("pulse_scenarios").update(row).eq("id", s.id);
    if (error) return { ok: false, message: dbMessage(error) };
    revalidatePath("/finance", "layout");
    return { ok: true, id: s.id };
  }
  const { data, error } = await supabase
    .from("pulse_scenarios")
    .insert({ ...row, based_on: s.based_on, created_by: me.person_id })
    .select("id")
    .single();
  if (error) return { ok: false, message: dbMessage(error) };
  revalidatePath("/finance", "layout");
  return { ok: true, id: data.id };
}

/** Freeze inputs + outputs (computed here on the server, not trusted from the browser). */
export async function snapshotScenario(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireFounder();
  const id = z.uuid().safeParse(str(fd, "scenario_id"));
  const label = str(fd, "label");
  if (!id.success) return fail("Invalid request.");
  if (!label) return fail("Give the snapshot a label, e.g. 'Board pack Jan'.");
  const supabase = await supabaseServer();
  const { data: sc, error } = await supabase.from("pulse_scenarios").select("assumptions,months").eq("id", id.data).maybeSingle();
  if (error || !sc) return fail("Founder two-factor verification is required for finance.");
  const a = AssumptionsSchema.safeParse(sc.assumptions);
  const m = z.array(MonthSchema).safeParse(sc.months);
  if (!a.success || !m.success) return fail("This scenario has invalid inputs.");
  const outputs = computeScenario({ assumptions: a.data, months: m.data });
  const { error: insErr } = await supabase.from("pulse_scenario_snapshots").insert({
    scenario_id: id.data,
    label,
    calc_version: CALC_VERSION,
    inputs: { assumptions: a.data, months: m.data },
    outputs,
    created_by: me.person_id,
  });
  if (insErr) return fail(dbMessage(insErr));
  revalidatePath("/finance", "layout");
  return { ok: true, message: "Snapshot saved. It can't be edited later." };
}
