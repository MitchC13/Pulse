"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFounder, requireMember, type Me } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { dbMessage, done, fail, optStr, str } from "@/lib/action-helpers";
import { todayISO, zonedToUtcISO } from "@/lib/format";
import {
  AGREEMENT_MODEL, CAMPAIGN_PIPELINES, CAMPAIGN_STATUS, CHANNELS, CONTENT_STATUS, DATA_CLASS, ENVIRONMENTS, EVENT_FORMATS, EVENT_STATUS,
  FIT_CRITERIA, FOLLOWUP_CONSENT, KIT_TOOLS, PARTNER_KINDS, PARTNER_STATUS, PLATFORMS, RSVP_STATUS, SETTLEMENT, TOOL_BILLING,
  TOOL_CATEGORIES, TOOL_STATUS, ACCESS_STATUS, VENDOR_STATUS, WORKSHOP_KINDS, WORKSHOP_STATUS, WORKSHOP_TITLE, addDays, keys, weekStart,
  type WorkshopKind,
} from "@/lib/ops-labels";
import type { ActionResult } from "@/components/action-form";
import { MAX_META_ROWS, type MetaImportReport } from "@/lib/meta-ads";

// Marketing, partners, events, tech, reports and settings. Each action checks who's asking; the database
// re-checks the same rules (row-level security, approval gates and triggers), so a bypassed form changes nothing.

const uuid = z.uuid();
const optUuid = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v && uuid.safeParse(v).success ? v : null;
};
const optDate = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v && z.iso.date().safeParse(v).success ? v : null;
};
const optInt = (fd: FormData, k: string, max = 1_000_000): { ok: boolean; value: number | null } => {
  const v = str(fd, k).replace(/[,\s]/g, "");
  if (!v) return { ok: true, value: null };
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= max ? { ok: true, value: n } : { ok: false, value: null };
};
const optMoney = (fd: FormData, k: string): { ok: boolean; value: number | null } => {
  const v = str(fd, k).replace(/[$,\s]/g, "");
  if (!v) return { ok: true, value: null };
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? { ok: true, value: Math.round(n * 100) / 100 } : { ok: false, value: null };
};
const optUrl = (fd: FormData, k: string): { ok: boolean; value: string | null } => {
  const v = str(fd, k);
  if (!v) return { ok: true, value: null };
  return /^https?:\/\/\S+$/i.test(v) && v.length <= 1000 ? { ok: true, value: v } : { ok: false, value: null };
};
const oneOf = <T extends object>(o: T, v: string, fallback?: keyof T & string): (keyof T & string) | null =>
  (v && v in o ? (v as keyof T & string) : fallback ?? null);
const cur = (fd: FormData, k = "currency") => (str(fd, k) === "CAD" ? "CAD" : "USD");
const localDateTime = (fd: FormData, dateKey: string, timeKey: string) => {
  const d = optDate(fd, dateKey);
  if (!d) return null;
  const t = /^\d{2}:\d{2}$/.test(str(fd, timeKey)) ? str(fd, timeKey) : "12:00";
  return zonedToUtcISO(`${d}T${t}`);
};
const text = (fd: FormData, k: string, max: number) => {
  const v = optStr(fd, k);
  return v && v.length > max ? v.slice(0, max) : v;
};

const runsAds = (me: Me) => me.is_founder || me.role === "marketing";
const runsTech = (me: Me) => me.is_founder || me.role === "technology";

// ================================================================ budgets (campaigns and events)

export async function proposeBudget(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const type = str(fd, "entity_type");
  const id = optUuid(fd, "entity_id");
  const amount = optMoney(fd, "amount");
  const eff = optDate(fd, "effective_date");
  if ((type !== "campaign" && type !== "event") || !id) return fail("Invalid request.");
  if (!amount.ok || amount.value == null) return fail("Enter the budget amount.");
  if (!eff) return fail("Pick the date the budget takes effect.");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_propose_budget", {
    p_entity_type: type, p_entity_id: id, p_amount: amount.value, p_currency: cur(fd),
    p_period: type === "event" ? "total" : str(fd, "period") === "total" ? "total" : "monthly",
    p_effective_date: eff, p_note: text(fd, "note", 1000),
  });
  if (error) return fail(dbMessage(error));
  return done("Sent for approval. It applies once a founder approves it.");
}

// ================================================================ campaigns

function campaignFields(fd: FormData) {
  return z
    .object({
      name: z.string().min(1, "Name the campaign").max(200),
      platform: z.enum(keys(PLATFORMS)),
      pipeline: z.enum(keys(CAMPAIGN_PIPELINES)),
      business_id: z.enum(["TLD", "AGENCY", "SHARED"]),
      currency: z.enum(["USD", "CAD"]),
      objective: z.string().max(500).nullable(),
      start_date: z.iso.date().nullable(),
      end_date: z.iso.date().nullable(),
      external_ref: z.string().max(200).nullable(),
      notes: z.string().max(8000).nullable(),
    })
    .refine((v) => !v.start_date || !v.end_date || v.end_date >= v.start_date, "The end date is before the start date")
    .safeParse({
      name: str(fd, "name"),
      platform: str(fd, "platform") || "meta",
      pipeline: str(fd, "pipeline") || "acquisition",
      business_id: str(fd, "business_id") || "TLD",
      currency: cur(fd),
      objective: optStr(fd, "objective"),
      start_date: optDate(fd, "start_date"),
      end_date: optDate(fd, "end_date"),
      external_ref: optStr(fd, "external_ref"),
      notes: optStr(fd, "notes"),
    });
}

export async function createCampaign(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsAds(me)) return fail("Only founders and marketing add campaigns.");
  const parsed = campaignFields(fd);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pulse_campaigns")
    .insert({ ...parsed.data, owner_person_id: optUuid(fd, "owner_person_id") ?? me.person_id, created_by: me.person_id })
    .select("id")
    .single();
  if (error || !data) return fail(dbMessage(error));
  done();
  redirect(`/marketing/campaigns/${data.id}`);
}

export async function updateCampaign(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsAds(me)) return fail("Only founders and marketing change campaigns.");
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const parsed = campaignFields(fd);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const status = oneOf(CAMPAIGN_STATUS, str(fd, "status"), "draft");
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pulse_campaigns")
    .update({ ...parsed.data, status, owner_person_id: optUuid(fd, "owner_person_id") })
    .eq("id", id)
    .select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. You may not have access.");
  return done("Saved.");
}

export async function recordSpend(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsAds(me)) return fail("Only founders and marketing record spend.");
  const id = optUuid(fd, "campaign_id");
  const day = optDate(fd, "week");
  const spend = optMoney(fd, "spend");
  const leads = optInt(fd, "leads");
  if (!id || !day) return fail("Pick the week.");
  if (!spend.ok || spend.value == null) return fail("Enter what was spent that week (0 if nothing).");
  if (!leads.ok) return fail("Leads must be a whole number, or blank if you don't know.");
  const week = weekStart(day);
  if (week > todayISO()) return fail("That week hasn't started yet.");
  const supabase = await supabaseServer();
  const { data: existing } = await supabase.from("pulse_campaign_spend").select("id, source").eq("campaign_id", id).eq("week_start", week).maybeSingle();
  if (existing && existing.source !== "manual") return fail("That week came from a Meta Ads export. Upload a newer export to change it.");
  const row = { spend: spend.value, leads: leads.value, note: text(fd, "note", 500) };
  const { error } = existing
    ? await supabase.from("pulse_campaign_spend").update(row).eq("id", existing.id)
    : await supabase.from("pulse_campaign_spend").insert({ ...row, campaign_id: id, week_start: week, currency: "USD", entered_by: me.person_id });
  if (error) return fail(dbMessage(error));
  return done(existing ? `Updated the week of ${week}.` : `Recorded the week of ${week}.`);
}

// ---------------------------------------------------------------- Meta Ads exports

const num = (re: RegExp) => z.string().regex(re).nullable();
const MetaPayload = z.object({
  file_name: z.string().trim().min(1).max(255),
  sha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
  currency: z.enum(["USD", "CAD"]),
  rows: z
    .array(
      z.object({
        key: z.string().min(1).max(300),
        meta_id: z.string().max(64).nullable(),
        name: z.string().min(1).max(200),
        day: z.iso.date(),
        spend: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/),
        impressions: num(/^\d{1,15}$/),
        clicks: num(/^\d{1,15}$/),
        leads: num(/^\d{1,9}$/),
      }),
    )
    .min(1)
    .max(MAX_META_ROWS),
  campaigns: z.record(
    z.string().max(300),
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("create"), business_id: z.string().max(20).optional(), pipeline: z.enum(keys(CAMPAIGN_PIPELINES)).optional() }),
      z.object({ action: z.literal("link"), campaign_id: uuid }),
      z.object({ action: z.literal("skip") }),
    ]),
  ),
});

export type MetaImportResult = { ok: true; report: MetaImportReport } | { ok: false; message: string };

/** Check (apply = false) or import a Meta Ads Manager export. The database does the same work either way; a check is rolled back. */
export async function importMetaAds(payload: unknown, apply: boolean): Promise<MetaImportResult> {
  const me = await requireMember();
  if (!runsAds(me)) return { ok: false, message: "Only founders and marketing import ad results." };
  const parsed = MetaPayload.safeParse(payload);
  if (!parsed.success) return { ok: false, message: `Couldn't read the upload: ${parsed.error.issues[0].message}` };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_import_meta_ads", { p_file: parsed.data, p_apply: apply === true });
  if (error) return { ok: false, message: dbMessage(error) };
  if (apply) done();
  return { ok: true, report: data as MetaImportReport };
}

export async function deleteSpend(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsAds(me)) return fail("Only founders and marketing change spend.");
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { data: row } = await supabase.from("pulse_campaign_spend").select("source").eq("id", id).maybeSingle();
  if (row && row.source !== "manual") return fail("That week came from a Meta Ads export, so it can't be removed by hand.");
  const { error } = await supabase.from("pulse_campaign_spend").delete().eq("id", id);
  if (error) return fail(dbMessage(error));
  return done("Removed.");
}

// ================================================================ content calendar

function contentFields(fd: FormData) {
  const asset = optUrl(fd, "asset_url");
  const published = optUrl(fd, "published_url");
  if (!asset.ok || !published.ok) return { error: "Links must start with http:// or https://" } as const;
  const parsed = z
    .object({
      title: z.string().min(1, "Give it a title").max(300),
      channel: z.enum(keys(CHANNELS)),
      format: z.string().max(60).nullable(),
      pillar: z.string().max(80).nullable(),
      business_id: z.enum(["TLD", "AGENCY", "SHARED"]),
      planned_for: z.iso.date().nullable(),
      caption: z.string().max(5000).nullable(),
      cta: z.string().max(500).nullable(),
      notes: z.string().max(4000).nullable(),
    })
    .safeParse({
      title: str(fd, "title"),
      channel: str(fd, "channel") || "instagram",
      format: optStr(fd, "format"),
      pillar: optStr(fd, "pillar"),
      business_id: str(fd, "business_id") || "TLD",
      planned_for: optDate(fd, "planned_for"),
      caption: optStr(fd, "caption"),
      cta: optStr(fd, "cta"),
      notes: optStr(fd, "notes"),
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message } as const;
  return { data: { ...parsed.data, asset_url: asset.value, published_url: published.value, campaign_id: optUuid(fd, "campaign_id") } } as const;
}

export async function createContent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsAds(me)) return fail("Only founders and marketing add content.");
  const f = contentFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const status = oneOf(CONTENT_STATUS, str(fd, "status"), "idea");
  const supabase = await supabaseServer();
  const { error } = await supabase
    .from("pulse_content_items")
    .insert({ ...f.data, status, owner_person_id: optUuid(fd, "owner_person_id") ?? me.person_id, created_by: me.person_id });
  if (error) return fail(dbMessage(error));
  return done("Added to the calendar.");
}

export async function updateContent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const f = contentFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const status = oneOf(CONTENT_STATUS, str(fd, "status"), "idea");
  const supabase = await supabaseServer();
  const patch: Record<string, unknown> = { ...f.data, status };
  if (fd.has("owner_person_id")) patch.owner_person_id = optUuid(fd, "owner_person_id");
  if (fd.has("published_on")) patch.published_on = optDate(fd, "published_on");
  const { data, error } = await supabase.from("pulse_content_items").update(patch).eq("id", id).select("status");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. Only founders, marketing and the item's owner can change it.");
  if (data[0].status === "in_review" && status !== "in_review") return done("Saved. The approved version changed, so it went back to review.");
  return done("Saved.");
}

export async function moveContent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  const status = oneOf(CONTENT_STATUS, str(fd, "status"));
  if (!id || !status) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_content_items").update({ status }).eq("id", id).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't change it. Only founders, marketing and the item's owner can.");
  return done(`Moved to ${CONTENT_STATUS[status].label}.`);
}

// ================================================================ workshops

export async function createWorkshops(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsAds(me)) return fail("Only founders and marketing schedule workshops.");
  const kind = (oneOf(WORKSHOP_KINDS, str(fd, "kind"), "acquisition") ?? "acquisition") as WorkshopKind;
  const date = optDate(fd, "date");
  const time = /^\d{2}:\d{2}$/.test(str(fd, "time")) ? str(fd, "time") : null;
  const weeks = optInt(fd, "weeks", 26);
  if (!date || !time) return fail("Pick the date and time.");
  if (!weeks.ok) return fail("Repeat for 1 to 26 weeks.");
  const n = Math.max(1, weeks.value ?? 1);
  const title = text(fd, "title", 200) ?? WORKSHOP_TITLE[kind];
  const rows = Array.from({ length: n }, (_, i) => ({
    kind, title, starts_at: zonedToUtcISO(`${addDays(date, i * 7)}T${time}`),
    host_person_id: optUuid(fd, "host_person_id"), partner_id: optUuid(fd, "partner_id"), campaign_id: optUuid(fd, "campaign_id"),
    created_by: me.person_id,
  }));
  if (rows.some((r) => !r.starts_at)) return fail("That date and time isn't valid.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_workshops").upsert(rows, { onConflict: "kind,starts_at", ignoreDuplicates: true }).select("id");
  if (error) return fail(dbMessage(error));
  const made = data?.length ?? 0;
  return done(made === n ? `Scheduled ${made} workshop${made === 1 ? "" : "s"}.` : `Scheduled ${made}; ${n - made} already existed.`);
}

export async function updateWorkshop(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const status = oneOf(WORKSHOP_STATUS, str(fd, "status"), "scheduled");
  const reg = optInt(fd, "registered"), att = optInt(fd, "attended"), book = optInt(fd, "booked");
  const rec = optUrl(fd, "recording_url");
  if (!reg.ok || !att.ok || !book.ok) return fail("Counts are whole numbers, or blank if you don't know yet.");
  if (!rec.ok) return fail("The recording link must start with http:// or https://");
  const patch: Record<string, unknown> = {
    status, registered: reg.value, attended: status === "held" ? att.value : null, booked: status === "held" ? book.value : null,
    recording_url: rec.value, notes: text(fd, "notes", 4000),
  };
  if (fd.has("partner_id")) patch.partner_id = optUuid(fd, "partner_id");
  if (fd.has("campaign_id")) patch.campaign_id = optUuid(fd, "campaign_id");
  if (fd.has("host_person_id")) patch.host_person_id = optUuid(fd, "host_person_id");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_workshops").update(patch).eq("id", id).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. Founders, marketing, sales and the host can update workshops.");
  return done("Saved.");
}

// ================================================================ partners

function partnerFields(fd: FormData) {
  const agents = optInt(fd, "agents_reported");
  if (!agents.ok) return { error: "Agent count must be a whole number" } as const;
  const parsed = z
    .object({
      name: z.string().min(1, "Name the partner").max(200),
      kind: z.enum(keys(PARTNER_KINDS)),
      contact_name: z.string().max(200).nullable(),
      contact_email: z.email("That email doesn't look right").nullable(),
      contact_phone: z.string().max(50).nullable(),
      notes: z.string().max(8000).nullable(),
    })
    .safeParse({
      name: str(fd, "name"),
      kind: str(fd, "kind") || "brokerage",
      contact_name: optStr(fd, "contact_name"),
      contact_email: optStr(fd, "contact_email"),
      contact_phone: optStr(fd, "contact_phone"),
      notes: optStr(fd, "notes"),
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message } as const;
  return { data: { ...parsed.data, agents_reported: agents.value, agents_verified: fd.get("agents_verified") === "on" } } as const;
}

export async function createPartner(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!(me.is_founder || me.role === "sales" || me.role === "technology")) return fail("Founders, sales and technology add partners.");
  const f = partnerFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pulse_partners")
    .insert({ ...f.data, owner_person_id: me.is_founder ? optUuid(fd, "owner_person_id") ?? me.person_id : me.person_id, created_by: me.person_id })
    .select("id")
    .single();
  if (error || !data) return fail(dbMessage(error));
  done();
  redirect(`/partners/${data.id}`);
}

export async function updatePartner(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const f = partnerFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const pilotStart = optDate(fd, "pilot_start"), pilotEnd = optDate(fd, "pilot_end");
  if (pilotStart && pilotEnd && pilotEnd < pilotStart) return fail("The pilot ends before it starts.");
  const patch: Record<string, unknown> = {
    ...f.data, status: oneOf(PARTNER_STATUS, str(fd, "status"), "prospect"), pilot_start: pilotStart, pilot_end: pilotEnd,
    account_id: optUuid(fd, "account_id"),
  };
  if (me.is_founder && fd.has("owner_person_id")) patch.owner_person_id = optUuid(fd, "owner_person_id");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_partners").update(patch).eq("id", id).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. Founders and the partner's owner can change it.");
  return done("Saved.");
}

export async function updatePartnerFit(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const fit: Record<string, boolean> = {};
  for (const k of keys(FIT_CRITERIA)) {
    const v = str(fd, `fit_${k}`);
    if (v === "yes") fit[k] = true;
    else if (v === "no") fit[k] = false;
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_partners").update({ fit }).eq("id", id).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. Founders and the partner's owner can change it.");
  return done("Fit saved.");
}

export async function proposeAgreement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireFounder();
  const partner = optUuid(fd, "partner_id");
  const model = oneOf(AGREEMENT_MODEL, str(fd, "model"));
  const settlement = oneOf(SETTLEMENT, str(fd, "settlement"));
  const eff = optDate(fd, "effective_date");
  const end = optDate(fd, "end_date");
  const terms = text(fd, "terms_summary", 4000);
  const doc = optUrl(fd, "document_url");
  if (!partner || !model || !settlement) return fail("Pick the model and how money flows.");
  if (!eff) return fail("Pick the date the terms take effect.");
  if (end && end < eff) return fail("The terms end before they start.");
  if (!terms) return fail("Summarize the terms in plain words.");
  if (!doc.ok) return fail("The document link must start with http:// or https://");
  let rate: number | null = null, bulk: number | null = null;
  if (settlement === "co_sell") {
    const pct = Number(str(fd, "commission_pct").replace("%", ""));
    if (!Number.isFinite(pct) || pct <= 0 || pct > 50) return fail("Commission is a percentage between 0 and 50.");
    rate = Math.round(pct * 100) / 10000;
  } else if (settlement === "bulk") {
    const b = optMoney(fd, "bulk_price");
    if (!b.ok || b.value == null) return fail("Enter the bulk price per implementation.");
    bulk = b.value;
  }
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_propose_partner_agreement", {
    p_partner: partner, p_model: model, p_settlement: settlement, p_commission_rate: rate, p_bulk_price: bulk, p_currency: cur(fd),
    p_effective_date: eff, p_end_date: end, p_terms: terms, p_document_url: doc.value,
  });
  if (error) return fail(dbMessage(error));
  return done("Sent for approval. Nothing is signed or paid by PULSE.");
}

// ================================================================ events

function eventFields(fd: FormData) {
  const cap = optInt(fd, "capacity", 100000), target = optInt(fd, "rsvp_target", 100000);
  if (!cap.ok || !target.ok) return { error: "Capacity and RSVP target are whole numbers" } as const;
  const parsed = z
    .object({
      name: z.string().min(1, "Name the event").max(200),
      format: z.enum(keys(EVENT_FORMATS)),
      venue: z.string().max(300).nullable(),
      city: z.string().max(120).nullable(),
      purpose: z.string().max(8000).nullable(),
      audience: z.string().max(4000).nullable(),
    })
    .safeParse({
      name: str(fd, "name"), format: str(fd, "format") || "dinner", venue: optStr(fd, "venue"), city: optStr(fd, "city"),
      purpose: optStr(fd, "purpose"), audience: optStr(fd, "audience"),
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message } as const;
  const starts = localDateTime(fd, "date", "time");
  const ends = optDate(fd, "date") && /^\d{2}:\d{2}$/.test(str(fd, "end_time")) ? zonedToUtcISO(`${str(fd, "date")}T${str(fd, "end_time")}`) : null;
  if (starts && ends && ends < starts) return { error: "It ends before it starts" } as const;
  return {
    data: {
      ...parsed.data, starts_at: starts, ends_at: ends, capacity: cap.value || null, rsvp_target: target.value || null,
      host_person_id: optUuid(fd, "host_person_id"), partner_id: optUuid(fd, "partner_id"),
    },
  } as const;
}

export async function createEvent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireFounder();
  const f = eventFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pulse_events")
    .insert({ ...f.data, status: "idea", owner_person_id: optUuid(fd, "owner_person_id") ?? me.person_id, created_by: me.person_id })
    .select("id")
    .single();
  if (error || !data) return fail(dbMessage(error));
  done();
  redirect(`/events/${data.id}`);
}

export async function updateEvent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const f = eventFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const patch: Record<string, unknown> = { ...f.data, status: oneOf(EVENT_STATUS, str(fd, "status"), "idea") };
  if (me.is_founder && fd.has("owner_person_id")) patch.owner_person_id = optUuid(fd, "owner_person_id");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_events").update(patch).eq("id", id).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. Founders, the owner and the host can change the event.");
  return done("Saved.");
}

export async function updateEventNotes(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const patch: Record<string, unknown> = {};
  for (const k of ["speaker_brief", "debrief", "feedback"]) if (fd.has(k)) patch[k] = text(fd, k, 8000);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_events").update(patch).eq("id", id).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. Founders, the owner and the host can change the event.");
  return done("Saved.");
}

function rsvpFields(fd: FormData) {
  const plus = optInt(fd, "plus_ones", 10);
  if (!plus.ok) return { error: "Plus-ones is 0 to 10" } as const;
  const parsed = z
    .object({
      guest_name: z.string().min(1, "Enter the guest's name").max(200),
      guest_email: z.email("That email doesn't look right").nullable(),
      company: z.string().max(200).nullable(),
      status: z.enum(keys(RSVP_STATUS)),
      consent_followup: z.enum(keys(FOLLOWUP_CONSENT)),
      note: z.string().max(1000).nullable(),
    })
    .safeParse({
      guest_name: str(fd, "guest_name"), guest_email: optStr(fd, "guest_email")?.toLowerCase() ?? null, company: optStr(fd, "company"),
      status: str(fd, "status") || "invited", consent_followup: str(fd, "consent_followup") || "unknown", note: optStr(fd, "note"),
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message } as const;
  return { data: { ...parsed.data, plus_ones: plus.value ?? 0 } } as const;
}

export async function addRsvp(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const event = optUuid(fd, "event_id");
  if (!event) return fail("Invalid request.");
  const supabase = await supabaseServer();
  // A customer contact can be picked instead of typing the guest's details.
  const contactId = optUuid(fd, "contact_id");
  if (contactId && !str(fd, "guest_name")) {
    const { data: c } = await supabase.from("pulse_contacts").select("full_name,email").eq("id", contactId).maybeSingle();
    if (!c) return fail("You can't see that customer.");
    fd.set("guest_name", c.full_name);
    if (c.email && !str(fd, "guest_email")) fd.set("guest_email", c.email);
  }
  const f = rsvpFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const { error } = await supabase.from("pulse_event_rsvps").insert({ ...f.data, event_id: event, contact_id: contactId, created_by: me.person_id });
  if (error) return fail(error.code === "23505" ? "That guest is already on the list." : dbMessage(error));
  return done("Added.");
}

export async function updateRsvp(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const f = rsvpFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_event_rsvps").update(f.data).eq("id", id).select("id");
  if (error) return fail(error.code === "23505" ? "Another guest has that email." : dbMessage(error));
  if (!data?.length) return fail("Couldn't save.");
  return done("Saved.");
}

export async function deleteRsvp(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_event_rsvps").delete().eq("id", id);
  if (error) return fail(dbMessage(error));
  return done("Removed.");
}

function vendorFields(fd: FormData) {
  const q = optMoney(fd, "quote_amount");
  if (!q.ok) return { error: "The quote isn't a number" } as const;
  const parsed = z
    .object({
      name: z.string().min(1, "Name the vendor").max(200),
      service: z.string().max(200).nullable(),
      contact: z.string().max(300).nullable(),
      status: z.enum(keys(VENDOR_STATUS)),
      note: z.string().max(2000).nullable(),
    })
    .safeParse({ name: str(fd, "name"), service: optStr(fd, "service"), contact: optStr(fd, "contact"), status: str(fd, "status") || "considering", note: optStr(fd, "note") });
  if (!parsed.success) return { error: parsed.error.issues[0].message } as const;
  return { data: { ...parsed.data, quote_amount: q.value, currency: cur(fd) } } as const;
}

export async function addVendor(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const event = optUuid(fd, "event_id");
  if (!event) return fail("Invalid request.");
  const f = vendorFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_event_vendors").insert({ ...f.data, event_id: event, created_by: me.person_id });
  if (error) return fail(dbMessage(error));
  return done("Added.");
}

export async function updateVendor(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const f = vendorFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_event_vendors").update(f.data).eq("id", id).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save.");
  return done("Saved.");
}

export async function deleteVendor(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_event_vendors").delete().eq("id", id);
  if (error) return fail(dbMessage(error));
  return done("Removed.");
}

export async function runEventChecklist(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_event_checklist", { p_event: id });
  if (error) return fail(dbMessage(error));
  return done(`Created ${data} checklist tasks.`);
}

export async function runEventFollowups(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_event_followups", { p_event: id });
  if (error) return fail(dbMessage(error));
  return done(data ? `Created ${data} follow-up task${data === 1 ? "" : "s"}.` : "No new follow-ups: mark guests attended and record their consent first.");
}

// ================================================================ tasks linked to a partner, campaign, event or tool

export async function createLinkedTask(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const linkType = str(fd, "link_type");
  const linkId = optUuid(fd, "link_id");
  if (!["partner", "campaign", "event", "tool"].includes(linkType) || !linkId) return fail("Invalid request.");
  const title = text(fd, "title", 300);
  if (!title) return fail("Give the task a title.");
  const supabase = await supabaseServer();
  const { data: ks } = await supabase.from("pulse_tasks").select("key").like("key", "PH-%");
  const n = Math.max(0, ...(ks ?? []).map((k) => Number(String(k.key).slice(3)) || 0)) + 1;
  const { error } = await supabase.from("pulse_tasks").insert({
    key: `PH-${String(n).padStart(3, "0")}`,
    title,
    due_date: optDate(fd, "due_date"),
    priority: ["low", "normal", "high", "critical"].includes(str(fd, "priority")) ? str(fd, "priority") : "normal",
    owner_person_id: me.is_founder ? optUuid(fd, "owner_person_id") ?? me.person_id : me.person_id,
    business_id: ["TLD", "AGENCY", "SHARED"].includes(str(fd, "business_id")) ? str(fd, "business_id") : null,
    [`${linkType}_id`]: linkId,
    created_by: me.person_id,
    source: "PULSE",
  });
  if (error) return fail(dbMessage(error));
  return done("Task added.");
}

// ================================================================ tech inventory

function toolFields(fd: FormData) {
  const seats = optInt(fd, "seats", 100000);
  const url = optUrl(fd, "url");
  if (!seats.ok) return { error: "Seats is a whole number" } as const;
  if (!url.ok) return { error: "The link must start with http:// or https://" } as const;
  const parsed = z
    .object({
      name: z.string().min(1, "Name the tool").max(120),
      vendor: z.string().max(120).nullable(),
      category: z.enum(keys(TOOL_CATEGORIES)),
      business_id: z.enum(["TLD", "AGENCY", "CONQUER", "SHARED"]).nullable(),
      purpose: z.string().max(1000).nullable(),
      environment: z.enum(keys(ENVIRONMENTS)),
      renewal_date: z.iso.date().nullable(),
      access_status: z.enum(keys(ACCESS_STATUS) as [string, ...string[]]),
      data_class: z.enum(keys(DATA_CLASS)),
      risk: z.enum(["low", "medium", "high"]).nullable(),
      status: z.enum(keys(TOOL_STATUS) as [string, ...string[]]),
      replacement: z.string().max(300).nullable(),
      notes: z.string().max(8000).nullable(),
    })
    .safeParse({
      name: str(fd, "name"), vendor: optStr(fd, "vendor"), category: str(fd, "category") || "other", business_id: optStr(fd, "business_id"),
      purpose: optStr(fd, "purpose"), environment: str(fd, "environment") || "production", renewal_date: optDate(fd, "renewal_date"),
      access_status: str(fd, "access_status") || "unknown", data_class: str(fd, "data_class") || "internal", risk: optStr(fd, "risk"),
      status: str(fd, "status") || "active", replacement: optStr(fd, "replacement"), notes: optStr(fd, "notes"),
    });
  if (!parsed.success) return { error: parsed.error.issues[0].message } as const;
  return {
    data: { ...parsed.data, seats: seats.value, url: url.value, owner_person_id: optUuid(fd, "owner_person_id"), integration_provider: optStr(fd, "integration_provider") },
  } as const;
}

export async function createTool(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsTech(me)) return fail("Founders and technology keep the tool list.");
  const f = toolFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_tools").insert({ ...f.data, created_by: me.person_id }).select("id").single();
  if (error || !data) return fail(error?.code === "23505" ? "That tool is already on the list." : dbMessage(error));
  done();
  redirect(`/tech/${data.id}`);
}

export async function updateTool(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsTech(me)) return fail("Founders and technology keep the tool list.");
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const f = toolFields(fd);
  if ("error" in f) return fail(f.error ?? "Check the fields.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_tools").update(f.data).eq("id", id).select("id");
  if (error) return fail(error.code === "23505" ? "Another tool has that name." : dbMessage(error));
  if (!data?.length) return fail("Couldn't save.");
  return done("Saved.");
}

export async function addToolCost(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsTech(me)) return fail("Founders and technology record tool costs.");
  const id = optUuid(fd, "tool_id");
  const billing = oneOf(TOOL_BILLING, str(fd, "billing"));
  const amount = optMoney(fd, "amount");
  const eff = optDate(fd, "effective_date");
  if (!id || !billing) return fail("Pick how it's billed.");
  if (!amount.ok) return fail("The amount isn't a number.");
  if (!eff) return fail("Pick the date this price applies from.");
  if (billing === "free" && amount.value) return fail("A free tool has no amount.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_tool_costs").insert({
    tool_id: id, billing, amount: billing === "free" ? 0 : amount.value, currency: cur(fd), effective_date: eff, note: text(fd, "note", 500), entered_by: me.person_id,
  });
  if (error) return fail(error.code === "23505" ? "There's already a price from that date. Pick another date." : dbMessage(error));
  return done(amount.value == null && billing !== "free" ? "Saved as unknown amount." : "Price recorded.");
}

export async function deleteToolCost(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsTech(me)) return fail("Founders and technology record tool costs.");
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_tool_costs").delete().eq("id", id);
  if (error) return fail(dbMessage(error));
  return done("Removed.");
}

export async function createRenewalTask(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_tool_renewal_task", { p_tool: id });
  if (error) return fail(dbMessage(error));
  return done("Renewal review task created for the tool's owner.");
}

export async function addKitTools(): Promise<ActionResult> {
  const me = await requireMember();
  if (!runsTech(me)) return fail("Founders and technology keep the tool list.");
  const supabase = await supabaseServer();
  const rows = KIT_TOOLS.map((t) => ({
    name: t.name, category: t.category, purpose: t.purpose, integration_provider: t.integration ?? null, access_status: "unknown", status: "active", created_by: me.person_id,
  }));
  // Names are unique regardless of case; tools already on the list are left as they are.
  let added = 0;
  for (const r of rows) {
    const { error } = await supabase.from("pulse_tools").insert(r);
    if (!error) added++;
    else if (error.code !== "23505") return fail(dbMessage(error));
  }
  return done(added ? `Added ${added} tools. Fill in owners, renewal dates and costs as you confirm them.` : "They're all on the list already.");
}

export async function addIntegrationCheck(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const provider = str(fd, "provider");
  const item = str(fd, "item");
  const evidence = text(fd, "evidence", 1000);
  if (!provider || !item) return fail("Invalid request.");
  if (!evidence) return fail("Say how you know it's done (a link, a name, a date).");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_integration_checks").insert({ provider, item, evidence });
  if (error) return fail(error.code === "23505" ? "Already ticked." : dbMessage(error));
  return done("Ticked off.");
}

export async function removeIntegrationCheck(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireMember();
  const id = optUuid(fd, "id");
  if (!id) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_integration_checks").delete().eq("id", id).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Only founders, technology and whoever ticked it can untick it.");
  return done("Unticked.");
}

// ================================================================ reports

const SHAREABLE_ROLES = ["marketing", "technology", "sales", "member_success", "viewer"] as const;

export async function updateReportAccess(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireFounder();
  const key = str(fd, "report_key");
  if (!/^[a-z_]{2,30}$/.test(key)) return fail("Invalid request.");
  const roles = SHAREABLE_ROLES.filter((r) => fd.get(`role_${r}`) === "on");
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pulse_report_access")
    .update({ roles, updated_by: me.person_id, updated_at: new Date().toISOString() })
    .eq("report_key", key)
    .select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. Founders with two-factor sign-in can change sharing.");
  return done(roles.length ? "Sharing saved." : "Now founders only.");
}

// ================================================================ settings

export async function saveNotificationPrefs(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const kinds = fd.getAll("kind").map(String).filter((k) => /^[a-z_]{2,40}$/.test(k));
  const rows = kinds.map((kind) => ({ person_id: me.person_id, kind, muted: fd.get(`on_${kind}`) !== "on", updated_at: new Date().toISOString() }));
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_notification_prefs").upsert(rows, { onConflict: "person_id,kind" });
  if (error) return fail(dbMessage(error));
  return done("Notification settings saved.");
}

const Step = z.object({
  title: z.string().trim().min(1, "Every step needs a title").max(200),
  owner: z.string(),
  offset_days: z.number().int().min(-365).max(365).default(0),
  required: z.boolean().default(true),
  description: z.string().max(1000).optional(),
  kind: z.string().max(40).optional(),
});

/** Called from the checklist editor with the whole list of steps. */
export async function saveTemplate(templateId: string, name: string, steps: unknown): Promise<ActionResult> {
  await requireFounder();
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(templateId)) return fail("Invalid request.");
  const parsed = z.array(Step).min(1, "Keep at least one step").max(40).safeParse(steps);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const clean = parsed.data.map((s) => ({ ...s, description: s.description?.trim() || undefined }));
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pulse_delivery_templates")
    .update({ name: name.trim().slice(0, 120) || templateId, steps: clean })
    .eq("offer_id", templateId)
    .select("offer_id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Couldn't save. Founders with two-factor sign-in can edit checklists.");
  return done("Checklist saved. New onboardings and events use it; existing tasks don't change.");
}

export async function createTemplate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireFounder();
  const offer = str(fd, "offer_id");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(offer)) return fail("Pick an offer.");
  const supabase = await supabaseServer();
  const { data: base } = await supabase.from("pulse_delivery_templates").select("steps").eq("offer_id", "_generic").maybeSingle();
  const { data: o } = await supabase.from("pulse_offers").select("name").eq("id", offer).maybeSingle();
  if (!o) return fail("Unknown offer.");
  const { error } = await supabase.from("pulse_delivery_templates").insert({ offer_id: offer, name: `${o.name} onboarding`, steps: base?.steps ?? [{ title: "Kickoff call", owner: "success", offset_days: 0, required: true }] });
  if (error) return fail(error.code === "23505" ? "That offer already has its own checklist." : dbMessage(error));
  return done("Created from the standard checklist. Edit it below.");
}
