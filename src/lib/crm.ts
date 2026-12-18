import "server-only";
import { cache } from "react";
import { supabaseServer } from "./supabase/server";
import { getOffers, getPeople, type Person } from "./data";
import { todayISO } from "./format";
import type { AccountStatus, Consent, EngagementStatus, Health, Kind, PaymentMethod, PaymentStatus, Pipeline, Source, Stage } from "./crm-labels";

// Everything here is read through the signed-in user's session, so row-level security decides
// what each person sees: founders see everything, others see the customers and deals they own.

export interface Account {
  id: string;
  name: string;
  kind: Kind;
  status: AccountStatus;
  health: Health | null;
  owner_person_id: string | null;
  success_person_id: string | null;
  website: string | null;
  region: string | null;
  country: string | null;
  notes: string | null;
  external_source: string | null;
  external_id: string | null;
  created_at: string;
  updated_at: string;
}
export interface Contact {
  id: string;
  account_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role_title: string | null;
  is_primary: boolean;
  consent_marketing: Consent;
  consent_source: string | null;
  consent_at: string | null;
  external_source: string | null;
  created_at: string;
}
export interface Opportunity {
  id: string;
  key: string;
  account_id: string;
  contact_id: string | null;
  offer_id: string;
  pipeline: Pipeline;
  stage: Stage;
  source: Source;
  source_detail: string | null;
  owner_person_id: string | null;
  quoted_amount: number | null;
  currency: string;
  call_at: string | null;
  no_shows: number;
  next_step: string | null;
  next_step_due: string | null;
  lost_reason: string | null;
  closed_at: string | null;
  campaign_id?: string | null;
  workshop_id?: string | null;
  partner_id?: string | null;
  event_id?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  version: number;
}
export interface OpportunityEvent {
  id: number;
  opportunity_id: string;
  kind: "created" | "stage" | "no_show" | "reopened";
  from_stage: Stage | null;
  to_stage: Stage | null;
  note: string | null;
  actor_person_id: string | null;
  created_at: string;
}
export interface Engagement {
  id: string;
  account_id: string;
  opportunity_id: string | null;
  offer_id: string;
  offer_version_id: string | null;
  sold_amount: number;
  currency: string;
  billing: string;
  catalog_price_at_sale: number | null;
  catalog_status_at_sale: string | null;
  start_date: string;
  status: EngagementStatus;
  success_person_id: string | null;
  created_at: string;
  external_source: string | null; // set when imported (stripe, quickbooks, csv)
}
export interface Collection {
  id: string;
  account_id: string;
  engagement_id: string | null;
  opportunity_id: string | null;
  amount: number;
  currency: string;
  received_on: string;
  method: PaymentMethod | null;
  reference: string | null;
  note: string | null;
  status: PaymentStatus;
  entered_by: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
}

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const normOpp = (o: Opportunity): Opportunity => ({ ...o, quoted_amount: n(o.quoted_amount) });
const normEng = (e: Engagement): Engagement => ({ ...e, sold_amount: Number(e.sold_amount), catalog_price_at_sale: n(e.catalog_price_at_sale) });
const normCol = (c: Collection): Collection => ({ ...c, amount: Number(c.amount) });

export interface OpportunityView extends Opportunity {
  account: Pick<Account, "id" | "name" | "status"> | null;
  owner: Person | null;
  offerName: string;
  businessId: string | null;
  callMissing: boolean; // booked, call time has passed, no outcome recorded
  nextOverdue: boolean;
}

/** Every row, past the API's 1,000-row page limit (long imported histories). */
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<{ data: T[] }> {
  const out: T[] = [];
  const size = 1000;
  for (let from = 0; from < 200_000; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < size) break;
  }
  return { data: out };
}

/** The whole visible CRM in one pass: used by the pipeline, the customer list and dashboards. */
export const getCrm = cache(async () => {
  const s = await supabaseServer();
  const [accounts, contacts, opps, engagements, collections, people, { offers }, heldEvents] = await Promise.all([
    fetchAll<Account>((a, b) => s.from("pulse_accounts").select("*").order("name").order("id").range(a, b)),
    fetchAll<Contact>((a, b) =>
      s.from("pulse_contacts").select("id,account_id,full_name,email,phone,role_title,is_primary,consent_marketing,consent_source,consent_at,external_source,created_at")
        .order("is_primary", { ascending: false }).order("id").range(a, b)),
    fetchAll<Opportunity>((a, b) => s.from("pulse_opportunities").select("*").order("created_at", { ascending: false }).order("id").range(a, b)),
    fetchAll<Engagement>((a, b) => s.from("pulse_engagements").select("*").order("start_date", { ascending: false }).order("id").range(a, b)),
    fetchAll<Collection>((a, b) => s.from("pulse_collections").select("*").order("received_on", { ascending: false }).order("id").range(a, b)),
    getPeople(),
    getOffers(),
    s.from("pulse_opportunity_events").select("opportunity_id").eq("to_stage", "held"),
  ]);
  const accountList = (accounts.data ?? []) as Account[];
  const accountById = new Map(accountList.map((a) => [a.id, a]));
  const personById = new Map(people.map((p) => [p.id, p]));
  const offerById = new Map(offers.map((o) => [o.id, o]));
  const now = Date.now();
  const today = todayISO();
  const opportunities: OpportunityView[] = ((opps.data ?? []) as Opportunity[]).map(normOpp).map((o) => {
    const a = accountById.get(o.account_id);
    const offer = offerById.get(o.offer_id);
    const open = o.stage !== "won" && o.stage !== "lost";
    return {
      ...o,
      account: a ? { id: a.id, name: a.name, status: a.status } : null,
      owner: o.owner_person_id ? personById.get(o.owner_person_id) ?? null : null,
      offerName: offer?.name ?? o.offer_id,
      businessId: offer?.business_id ?? null,
      callMissing: o.stage === "booked" && !!o.call_at && new Date(o.call_at).getTime() < now,
      nextOverdue: open && !!o.next_step_due && o.next_step_due < today,
    };
  });
  return {
    accounts: accountList,
    accountById,
    contacts: (contacts.data ?? []) as Contact[],
    opportunities,
    engagements: ((engagements.data ?? []) as Engagement[]).map(normEng),
    collections: ((collections.data ?? []) as Collection[]).map(normCol),
    people,
    personById,
    offers,
    offerById,
    /** Deals that ever reached "call held" (a lost deal can have had its call). */
    heldIds: new Set(((heldEvents.data ?? []) as { opportunity_id: string }[]).map((e) => e.opportunity_id)),
  };
});

/** One customer with everything connected to it. Null when it doesn't exist or isn't visible to you. */
export async function getAccountDetail(id: string) {
  const crm = await getCrm();
  const account = crm.accountById.get(id);
  if (!account) return null;
  const s = await supabaseServer();
  const opportunities = crm.opportunities.filter((o) => o.account_id === id);
  const { data: events } = opportunities.length
    ? await s.from("pulse_opportunity_events").select("*").in("opportunity_id", opportunities.map((o) => o.id)).order("created_at", { ascending: false })
    : { data: [] };
  return {
    ...crm,
    account,
    contacts: crm.contacts.filter((c) => c.account_id === id),
    opportunities,
    engagements: crm.engagements.filter((e) => e.account_id === id),
    collections: crm.collections.filter((c) => c.account_id === id),
    events: (events ?? []) as OpportunityEvent[],
  };
}

/** One deal with its history, payments and (when won) its engagement. */
export async function getOpportunityDetail(id: string) {
  const crm = await getCrm();
  const opportunity = crm.opportunities.find((o) => o.id === id);
  if (!opportunity) return null;
  const s = await supabaseServer();
  const { data: events } = await s.from("pulse_opportunity_events").select("*").eq("opportunity_id", id).order("created_at", { ascending: false });
  const engagement = crm.engagements.find((e) => e.opportunity_id === id) ?? null;
  return {
    ...crm,
    opportunity,
    account: crm.accountById.get(opportunity.account_id) ?? null,
    contacts: crm.contacts.filter((c) => c.account_id === opportunity.account_id),
    engagement,
    collections: crm.collections.filter((c) => c.opportunity_id === id || (engagement && c.engagement_id === engagement.id)),
    events: (events ?? []) as OpportunityEvent[],
  };
}

/** Real funnel numbers from recorded deals. Ratios are null (Unknown) when there's nothing to divide by. */
export function funnelMetrics(opps: Opportunity[], heldIds: Set<string>) {
  const open = opps.filter((o) => o.stage !== "won" && o.stage !== "lost");
  // A call counts as held if the deal is at "held", was won, or was ever moved to "held".
  const held = opps.filter((o) => o.stage === "held" || o.stage === "won" || heldIds.has(o.id)).length;
  const won = opps.filter((o) => o.stage === "won");
  const noShows = opps.reduce((a, o) => a + o.no_shows, 0);
  const pipelineValue = open.reduce((a, o) => a + (o.quoted_amount ?? 0), 0);
  const unpriced = open.filter((o) => o.quoted_amount === null).length;
  return {
    open: open.length,
    booked: opps.filter((o) => o.stage === "booked").length,
    held,
    won: won.length,
    lost: opps.filter((o) => o.stage === "lost").length,
    noShows,
    showRate: held + noShows > 0 ? held / (held + noShows) : null,
    closeRate: held > 0 ? won.length / held : null,
    pipelineValue,
    unpriced,
  };
}
