"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFounder, requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { dbMessage, done, fail, optStr, str } from "@/lib/action-helpers";
import { zonedToUtcISO } from "@/lib/format";
import { ACCOUNT_STATUS, CONSENT, HEALTH, KINDS, PAYMENT_METHODS, PIPELINES, SOURCES, keysOf } from "@/lib/crm-labels";
import type { ActionResult } from "@/components/action-form";

// Customers & sales. Each action checks identity; the database re-checks ownership (RLS),
// stage rules, consent and payment confirmation in triggers, so a bypassed form changes nothing.

const SELL_ROLES = ["founder", "sales", "member_success", "marketing"];
const uuid = z.uuid();
const optUuid = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v && uuid.safeParse(v).success ? v : null;
};
const money = z.coerce.number().min(0, "Amount can't be negative").max(10_000_000);
const optMoney = (fd: FormData, k: string) => {
  const v = str(fd, k).replace(/[$,\s]/g, "");
  if (!v) return { ok: true as const, value: null };
  const p = money.safeParse(v);
  return p.success ? { ok: true as const, value: Math.round(p.data * 100) / 100 } : { ok: false as const, value: null };
};
const optDate = (fd: FormData, k: string) => {
  const v = str(fd, k);
  return v && z.iso.date().safeParse(v).success ? v : null;
};
const pick = <T extends string>(allowed: readonly T[], v: string, fallback: T): T => ((allowed as readonly string[]).includes(v) ? (v as T) : fallback);

async function sellerOrFail() {
  const me = await requireMember();
  return SELL_ROLES.includes(me.role) ? { me } : { me, error: fail("Your role can view customers but not add or change them.") };
}

// ---------------------------------------------------------------- customers

const AccountFields = z.object({
  name: z.string().min(1, "Name is required").max(200),
  kind: z.enum(keysOf(KINDS)),
  status: z.enum(keysOf(ACCOUNT_STATUS)),
  health: z.enum(keysOf(HEALTH)).nullable(),
  website: z.string().max(300).nullable(),
  region: z.string().max(100).nullable(),
  country: z.string().regex(/^[A-Z]{2}$/, "Country is a 2-letter code like CA or US").nullable(),
  notes: z.string().max(8000).nullable(),
});
function accountFields(fd: FormData) {
  return AccountFields.safeParse({
    name: str(fd, "name"),
    kind: str(fd, "kind") || "individual",
    status: str(fd, "status") || "prospect",
    health: optStr(fd, "health"),
    website: optStr(fd, "website"),
    region: optStr(fd, "region"),
    country: optStr(fd, "country")?.toUpperCase() ?? null,
    notes: optStr(fd, "notes"),
  });
}

export async function createAccount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { me, error: denied } = await sellerOrFail();
  if (denied) return denied;
  const parsed = accountFields(fd);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const contactName = str(fd, "contact_name");
  const contactEmail = optStr(fd, "contact_email");
  if (contactEmail && !z.email().safeParse(contactEmail).success) return fail("That email address doesn't look right.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pulse_accounts")
    .insert({
      ...parsed.data,
      owner_person_id: me.is_founder ? optUuid(fd, "owner_person_id") : me.person_id,
      success_person_id: me.is_founder ? optUuid(fd, "success_person_id") : null,
      external_source: "manual",
      created_by: me.person_id,
    })
    .select("id")
    .single();
  if (error || !data) return fail(dbMessage(error));
  if (contactName || contactEmail) {
    const { error: cErr } = await supabase.from("pulse_contacts").insert({
      account_id: data.id,
      full_name: contactName || parsed.data.name,
      email: contactEmail,
      phone: optStr(fd, "contact_phone"),
      role_title: optStr(fd, "contact_role"),
      is_primary: true,
      created_by: me.person_id,
    });
    if (cErr) {
      done();
      redirect(`/customers/${data.id}?note=${encodeURIComponent("Customer saved, but the contact wasn't: " + dbMessage(cErr))}`);
    }
  }
  done();
  redirect(`/customers/${data.id}`);
}

export async function updateAccount(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { me, error: denied } = await sellerOrFail();
  if (denied) return denied;
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success) return fail("Invalid request.");
  const parsed = accountFields(fd);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const patch: Record<string, unknown> = { ...parsed.data };
  if (me.is_founder) {
    patch.owner_person_id = optUuid(fd, "owner_person_id");
    patch.success_person_id = optUuid(fd, "success_person_id");
  }
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_accounts").update(patch).eq("id", id.data).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Only the customer's owner, their success manager or a founder can edit this customer.");
  return done("Saved.");
}

// ---------------------------------------------------------------- contacts

function contactFields(fd: FormData) {
  return z
    .object({
      full_name: z.string().min(1, "Name is required").max(200),
      email: z.email("That email address doesn't look right.").nullable(),
      phone: z.string().max(50).nullable(),
      role_title: z.string().max(120).nullable(),
      is_primary: z.boolean(),
      consent_marketing: z.enum(keysOf(CONSENT)),
      consent_source: z.string().max(300).nullable(),
    })
    .safeParse({
      full_name: str(fd, "full_name"),
      email: optStr(fd, "email")?.toLowerCase() ?? null,
      phone: optStr(fd, "phone"),
      role_title: optStr(fd, "role_title"),
      is_primary: fd.get("is_primary") === "on",
      consent_marketing: str(fd, "consent_marketing") || "unknown",
      consent_source: optStr(fd, "consent_source"),
    });
}

export async function addContact(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { me, error: denied } = await sellerOrFail();
  if (denied) return denied;
  const account = uuid.safeParse(str(fd, "account_id"));
  if (!account.success) return fail("Invalid request.");
  const parsed = contactFields(fd);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_contacts").insert({ ...parsed.data, account_id: account.data, created_by: me.person_id });
  if (error) return fail(error.code === "23505" ? "Someone with that email is already in PULSE." : dbMessage(error));
  return done("Contact added.");
}

export async function updateContact(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { error: denied } = await sellerOrFail();
  if (denied) return denied;
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success) return fail("Invalid request.");
  const parsed = contactFields(fd);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_contacts").update(parsed.data).eq("id", id.data).select("id");
  if (error) return fail(error.code === "23505" ? "Someone with that email is already in PULSE." : dbMessage(error));
  if (!data?.length) return fail("You can't edit this contact.");
  return done("Saved.");
}

export async function deleteContact(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { error: denied } = await sellerOrFail();
  if (denied) return denied;
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_contacts").delete().eq("id", id.data).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("You can't remove this contact.");
  return done("Contact removed.");
}

// ---------------------------------------------------------------- spreadsheet import

const ImportRow = z.object({
  full_name: z.string().max(200).optional(),
  email: z.string().max(320).optional(),
  phone: z.string().max(50).optional(),
  organization: z.string().max(200).optional(),
  role_title: z.string().max(120).optional(),
  region: z.string().max(100).optional(),
  country: z.string().max(60).optional(),
  status: z.string().max(20).optional(),
  kind: z.string().max(20).optional(),
  notes: z.string().max(4000).optional(),
  external_id: z.string().max(200).optional(),
  owner_person_id: z.uuid().optional(), // honoured only for founders (the database ignores it otherwise)
});

export async function importContacts(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { error: denied } = await sellerOrFail();
  if (denied) return denied;
  let rows: unknown;
  try {
    rows = JSON.parse(str(fd, "rows"));
  } catch {
    return fail("Couldn't read the spreadsheet. Save it as CSV and try again.");
  }
  const parsed = z.array(ImportRow).min(1, "The file has no rows.").max(5000, "Upload up to 5,000 rows at a time.").safeParse(rows);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const source = str(fd, "source") === "highlevel" ? "highlevel_csv" : "csv";
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_import_contacts", { p_rows: parsed.data, p_source: source });
  if (error) return fail(dbMessage(error));
  const r = data as { created: number; skipped: number; errors: { row: number; error: string }[] };
  const parts = [`${r.created} added`, `${r.skipped} already in PULSE (skipped)`];
  if (r.errors.length) {
    const sample = r.errors.slice(0, 5).map((e) => `row ${e.row + 1}: ${e.error}`).join("; ");
    parts.push(`${r.errors.length} not imported (${sample}${r.errors.length > 5 ? "; …" : ""})`);
  }
  return done(parts.join(" · ") + ".");
}

// ---------------------------------------------------------------- deals

function dealFields(fd: FormData) {
  const quoted = optMoney(fd, "quoted_amount");
  return {
    quoted,
    parsed: z
      .object({
        offer_id: z.string().min(1, "Pick the offer"),
        pipeline: z.enum(keysOf(PIPELINES)),
        source: z.enum(keysOf(SOURCES)),
        source_detail: z.string().max(300).nullable(),
        next_step: z.string().max(500).nullable(),
        next_step_due: z.iso.date().nullable(),
      })
      .safeParse({
        offer_id: str(fd, "offer_id"),
        pipeline: str(fd, "pipeline") || "acquisition",
        source: str(fd, "source") || "unknown",
        source_detail: optStr(fd, "source_detail"),
        next_step: optStr(fd, "next_step"),
        next_step_due: optDate(fd, "next_step_due"),
      }),
    // Where the deal came from. Only sent by the deal form; the database checks the records exist.
    attribution: fd.has("attr_present")
      ? { campaign_id: optUuid(fd, "campaign_id"), workshop_id: optUuid(fd, "workshop_id"), partner_id: optUuid(fd, "partner_id"), event_id: optUuid(fd, "event_id") }
      : {},
  };
}

export async function createOpportunity(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { me, error: denied } = await sellerOrFail();
  if (denied) return denied;
  const { quoted, parsed, attribution } = dealFields(fd);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  if (!quoted.ok) return fail("The quoted amount isn't a number.");
  const supabase = await supabaseServer();

  // Either an existing customer, or a new one created on the spot.
  let accountId = optUuid(fd, "account_id");
  if (!accountId) {
    const name = str(fd, "new_account_name");
    if (!name) return fail("Pick a customer or enter a new one.");
    const { data, error } = await supabase
      .from("pulse_accounts")
      .insert({ name, kind: pick(keysOf(KINDS), str(fd, "new_account_kind"), "individual"), owner_person_id: me.person_id, external_source: "manual", created_by: me.person_id })
      .select("id")
      .single();
    if (error || !data) return fail(dbMessage(error));
    accountId = data.id as string;
    const email = optStr(fd, "new_contact_email");
    if (email && !z.email().safeParse(email).success) return fail("That email address doesn't look right.");
    if (email || str(fd, "new_contact_phone")) {
      const { error: cErr } = await supabase.from("pulse_contacts").insert({
        account_id: accountId, full_name: name, email, phone: optStr(fd, "new_contact_phone"), is_primary: true, created_by: me.person_id,
      });
      if (cErr) return fail(cErr.code === "23505" ? "Someone with that email is already in PULSE. Pick them as an existing customer." : dbMessage(cErr));
    }
  }
  const { data: key, error: kErr } = await supabase.rpc("pulse_next_deal_key");
  if (kErr || !key) return fail(dbMessage(kErr));
  const { data, error } = await supabase
    .from("pulse_opportunities")
    .insert({
      ...parsed.data,
      ...attribution,
      key,
      account_id: accountId,
      contact_id: optUuid(fd, "contact_id"),
      quoted_amount: quoted.value,
      owner_person_id: me.is_founder ? optUuid(fd, "owner_person_id") ?? me.person_id : me.person_id,
      created_by: me.person_id,
    })
    .select("id")
    .single();
  if (error || !data) return fail(dbMessage(error));
  done();
  redirect(`/sales/${data.id}`);
}

export async function updateOpportunity(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { me, error: denied } = await sellerOrFail();
  if (denied) return denied;
  const id = uuid.safeParse(str(fd, "id"));
  const version = Number(str(fd, "version"));
  if (!id.success || !Number.isInteger(version)) return fail("Invalid request.");
  const { quoted, parsed, attribution } = dealFields(fd);
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  if (!quoted.ok) return fail("The quoted amount isn't a number.");
  const patch: Record<string, unknown> = { ...parsed.data, ...attribution, quoted_amount: quoted.value, contact_id: optUuid(fd, "contact_id") };
  if (me.is_founder && fd.has("owner_person_id")) patch.owner_person_id = optUuid(fd, "owner_person_id");
  return writeDeal(id.data, version, patch);
}

async function writeDeal(id: string, version: number, patch: Record<string, unknown>, message = "Saved.") {
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_opportunities").update(patch).eq("id", id).eq("version", version).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("This deal changed since you opened it, or you don't own it. Reload and try again.");
  return done(message);
}

/** Stage moves other than "won" (which goes through markWon so the sale is recorded with it). */
export async function moveDealStage(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { error: denied } = await sellerOrFail();
  if (denied) return denied;
  const id = uuid.safeParse(str(fd, "id"));
  const version = Number(str(fd, "version"));
  if (!id.success || !Number.isInteger(version)) return fail("Invalid request.");
  const to = str(fd, "to");
  switch (to) {
    case "new":
    case "workshop":
    case "held":
      return writeDeal(id.data, version, { stage: to }, to === "held" ? "Call marked as held." : "Stage updated.");
    case "booked": {
      const when = zonedToUtcISO(str(fd, "call_at"));
      if (!when) return fail("Add the call date and time.");
      return writeDeal(id.data, version, { stage: "booked", call_at: when }, "Call booked.");
    }
    case "no_show": {
      const current = Number(str(fd, "no_shows"));
      if (!Number.isInteger(current) || current < 0) return fail("Invalid request.");
      const when = str(fd, "call_at") ? zonedToUtcISO(str(fd, "call_at")) : null;
      if (str(fd, "call_at") && !when) return fail("That rebooked time isn't valid.");
      const patch: Record<string, unknown> = { no_shows: current + 1 };
      if (when) patch.call_at = when;
      return writeDeal(id.data, version, patch, when ? "No-show recorded and the call rebooked." : "No-show recorded. Rebook the call when you reach them.");
    }
    case "lost": {
      const reason = str(fd, "lost_reason");
      if (!reason) return fail("Say why the deal was lost.");
      return writeDeal(id.data, version, { stage: "lost", lost_reason: reason.slice(0, 500) }, "Deal closed as lost.");
    }
    default:
      return fail("Unknown stage.");
  }
}

export async function markWon(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { error: denied } = await sellerOrFail();
  if (denied) return denied;
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success) return fail("Invalid request.");
  const amount = optMoney(fd, "amount");
  if (!amount.ok || amount.value === null) return fail("Enter the price it sold for.");
  const start = optDate(fd, "start_date");
  if (!start) return fail("Enter the start date.");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_win_opportunity", { p_opportunity_id: id.data, p_amount: amount.value, p_start_date: start });
  if (error) return fail(dbMessage(error));
  // The stage controls disappear once a deal is won, so confirm on the page itself.
  done();
  redirect(`/sales/${id.data}?won=1`);
}

// ---------------------------------------------------------------- payments

export async function recordPayment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const { error: denied } = await sellerOrFail();
  if (denied) return denied;
  const account = uuid.safeParse(str(fd, "account_id"));
  if (!account.success) return fail("Invalid request.");
  const amount = optMoney(fd, "amount");
  if (!amount.ok || !amount.value) return fail("Enter the amount received.");
  const received = optDate(fd, "received_on");
  if (!received) return fail("Enter the date it was received.");
  const currency = (str(fd, "currency") || "USD").toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return fail("Currency is a 3-letter code like USD or CAD.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("pulse_collections").insert({
    account_id: account.data,
    engagement_id: optUuid(fd, "engagement_id"),
    opportunity_id: optUuid(fd, "opportunity_id"),
    amount: amount.value,
    currency,
    received_on: received,
    method: pick(keysOf(PAYMENT_METHODS), str(fd, "method"), "other"),
    reference: optStr(fd, "reference")?.slice(0, 200) ?? null,
    note: optStr(fd, "note")?.slice(0, 1000) ?? null,
  });
  if (error) return fail(dbMessage(error));
  return done("Payment recorded. A founder will confirm it.");
}

export async function decidePayment(_: ActionResult, fd: FormData): Promise<ActionResult> {
  await requireFounder();
  const id = uuid.safeParse(str(fd, "id"));
  const decision = str(fd, "decision");
  if (!id.success || !["confirm", "reject"].includes(decision)) return fail("Invalid request.");
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("pulse_decide_collection", { p_collection_id: id.data, p_decision: decision, p_note: optStr(fd, "note") });
  if (error) return fail(dbMessage(error));
  return done(decision === "confirm" ? "Payment confirmed." : "Payment rejected.");
}

// ---------------------------------------------------------------- engagements

export async function updateEngagement(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const me = await requireMember();
  const id = uuid.safeParse(str(fd, "id"));
  if (!id.success) return fail("Invalid request.");
  const status = str(fd, "status");
  if (!["onboarding", "active", "paused", "cancelled", "completed"].includes(status)) return fail("Unknown status.");
  const patch: Record<string, unknown> = { status };
  if (me.is_founder && fd.has("success_person_id")) patch.success_person_id = optUuid(fd, "success_person_id");
  const supabase = await supabaseServer();
  const { data, error } = await supabase.from("pulse_engagements").update(patch).eq("id", id.data).select("id");
  if (error) return fail(dbMessage(error));
  if (!data?.length) return fail("Only the success manager or a founder can change this.");
  return done("Saved.");
}

// ---------------------------------------------------------------- past purchases (founder only)

const PaymentIn = z.object({
  key: z.string().min(1).max(300),
  amount: z.number().positive().max(10_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/),
  received_on: z.iso.date(),
  method: z.string().max(30).optional(),
  reference: z.string().max(200).optional(),
  note: z.string().max(500).optional(),
});
const PurchaseIn = z.object({
  key: z.string().min(1).max(300),
  customer: z.object({
    name: z.string().max(200).optional(),
    email: z.string().max(320).optional(),
    phone: z.string().max(50).optional(),
    organization: z.string().max(200).optional(),
    external_id: z.string().max(200).optional(),
  }),
  offer_id: z.string().min(1).max(40),
  start_date: z.iso.date(),
  sold_amount: z.number().min(0).max(10_000_000),
  currency: z.string().regex(/^[A-Z]{3}$/),
  status: z.enum(["onboarding", "active", "paused", "cancelled", "completed"]),
  payments: z.array(PaymentIn).max(500),
});
const SOURCE_IDS = ["stripe", "quickbooks", "csv"] as const;

export interface PurchaseImportResult {
  ok: boolean;
  message?: string;
  customers_created?: number;
  customers_matched?: number;
  purchases_created?: number;
  purchases_existing?: number;
  payments_created?: number;
  payments_existing?: number;
  payments_possible_duplicate?: number;
  possible_duplicates?: { customer: string; date: string; amount: number; currency: string; already_from: string }[];
  onboarding_started?: number;
  collected?: Record<string, number>;
  errors?: { purchase: number; customer: string; error: string }[];
}

/** One batch of past purchases. The browser sends the file in batches; each is safe to send again. */
export async function importPurchases(batch: unknown, source: string): Promise<PurchaseImportResult> {
  const me = await requireFounder();
  if (me.aal !== "aal2") return { ok: false, message: "Sign in with two-factor to import payments." };
  if (!(SOURCE_IDS as readonly string[]).includes(source)) return { ok: false, message: "Unknown source." };
  const parsed = z.array(PurchaseIn).min(1).max(1000).safeParse(batch);
  if (!parsed.success) return { ok: false, message: `Couldn't read the purchases: ${parsed.error.issues[0].message}` };
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_import_purchases", { p_purchases: parsed.data, p_source: source });
  if (error) return { ok: false, message: dbMessage(error) };
  done();
  return { ok: true, ...(data as Omit<PurchaseImportResult, "ok">) };
}
