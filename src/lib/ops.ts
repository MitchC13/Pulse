import "server-only";
import { cache } from "react";
import { supabaseServer } from "./supabase/server";
import type { BudgetRow } from "./ops-labels";

// Marketing, Partners, Events and Tech records. Queries run as the signed-in user; row-level security
// decides what comes back (spend and budgets: founders + marketing; tool costs: founders + technology;
// partner terms: founders; guest lists and vendors: founders and the event's owner and host).

export interface Campaign {
  id: string; name: string; business_id: string; platform: string; pipeline: string; objective: string | null; status: string;
  currency: "USD" | "CAD"; start_date: string | null; end_date: string | null; owner_person_id: string | null; external_ref: string | null;
  notes: string | null; created_at: string; updated_at: string;
}
export interface Spend { id: string; campaign_id: string; week_start: string; spend: number; currency: string; leads: number | null; note: string | null; entered_by: string | null; updated_at: string; source: "manual" | "meta_export" }
export interface ContentItem {
  id: string; title: string; channel: string; format: string | null; pillar: string | null; business_id: string; owner_person_id: string | null;
  status: string; planned_for: string | null; published_on: string | null; caption: string | null; cta: string | null; asset_url: string | null;
  published_url: string | null; campaign_id: string | null; approved_by: string | null; approved_at: string | null; notes: string | null; updated_at: string;
}
export interface Workshop {
  id: string; kind: string; title: string; starts_at: string; host_person_id: string | null; partner_id: string | null; campaign_id: string | null;
  status: string; registered: number | null; attended: number | null; booked: number | null; recording_url: string | null; notes: string | null;
}
export interface Partner {
  id: string; name: string; kind: string; business_id: string; account_id: string | null; status: string; owner_person_id: string | null;
  contact_name: string | null; contact_email: string | null; contact_phone: string | null; agents_reported: number | null; agents_verified: boolean;
  fit: Record<string, boolean>; pilot_start: string | null; pilot_end: string | null; agreement_status: string; notes: string | null; created_at: string;
  restricted: boolean;
}
export interface Agreement {
  id: string; partner_id: string; version: number; model: string; settlement: string; commission_rate: number | null; bulk_price: number | null;
  currency: string; effective_date: string; end_date: string | null; terms_summary: string; document_url: string | null; status: string;
  requested_by: string | null; approved_by: string | null; approved_at: string | null; created_at: string;
}
export interface PulseEvent {
  id: string; name: string; business_id: string; format: string; status: string; starts_at: string | null; ends_at: string | null; venue: string | null;
  city: string | null; capacity: number | null; rsvp_target: number | null; owner_person_id: string | null; host_person_id: string | null; partner_id: string | null;
  purpose: string | null; audience: string | null; speaker_brief: string | null; debrief: string | null; feedback: string | null;
  go_decided_by: string | null; go_decided_at: string | null; created_at: string;
}
export interface Rsvp {
  id: string; event_id: string; contact_id: string | null; guest_name: string; guest_email: string | null; company: string | null; status: string;
  plus_ones: number; consent_followup: string; note: string | null;
}
export interface Vendor { id: string; event_id: string; name: string; service: string | null; contact: string | null; status: string; quote_amount: number | null; currency: string; note: string | null }
export interface Tool {
  id: string; name: string; vendor: string | null; category: string; business_id: string | null; owner_person_id: string | null; purpose: string | null;
  environment: string; seats: number | null; renewal_date: string | null; access_status: string; data_class: string; risk: string | null;
  integration_provider: string | null; status: string; replacement: string | null; url: string | null; notes: string | null;
}
export interface ToolCost { id: string; tool_id: string; billing: string; amount: number | null; currency: string; effective_date: string; note: string | null; entered_by: string | null; created_at: string }
export interface Integration { provider: string; state: string; mode: string; purpose: string | null; phase: number; owner_person_id: string | null; prerequisites: string[]; last_success_at: string | null }
export interface IntegrationCheck { id: string; provider: string; item: string; evidence: string; done_by: string | null; done_at: string }
export type Counts = { deals: number; won: number; open: number };
export type AttributionCounts = { campaign: Record<string, Counts>; workshop: Record<string, Counts>; partner: Record<string, Counts>; event: Record<string, Counts> };

export const getCampaigns = cache(async () => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_campaigns").select("*").order("created_at", { ascending: false });
  return (data ?? []) as Campaign[];
});

export const getWorkshops = cache(async () => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_workshops").select("*").order("starts_at", { ascending: false }).limit(500);
  return (data ?? []) as Workshop[];
});

export const getPartners = cache(async () => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_partners").select("*").order("name");
  return (data ?? []) as Partner[];
});

export const getEvents = cache(async () => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_events").select("*").order("starts_at", { ascending: false, nullsFirst: true });
  return (data ?? []) as PulseEvent[];
});

export const getBudgets = cache(async (entityType: "campaign" | "event") => {
  const s = await supabaseServer();
  const { data } = await s.from("pulse_budgets").select("*").eq("entity_type", entityType).order("effective_date", { ascending: false });
  return (data ?? []) as BudgetRow[];
});

export const getAttributionCounts = cache(async (): Promise<AttributionCounts> => {
  const s = await supabaseServer();
  const { data } = await s.rpc("pulse_attribution_counts");
  const d = (data ?? {}) as Partial<AttributionCounts>;
  return { campaign: d.campaign ?? {}, workshop: d.workshop ?? {}, partner: d.partner ?? {}, event: d.event ?? {} };
});

/** Choices for "where did this deal come from" on the deal form. */
export const getAttributionOptions = cache(async () => {
  const [campaigns, workshops, partners, events] = await Promise.all([getCampaigns(), getWorkshops(), getPartners(), getEvents()]);
  return {
    campaigns: campaigns.map((c) => ({ id: c.id, label: c.name })),
    workshops: workshops.slice(0, 120).map((w) => ({ id: w.id, label: `${w.title} · ${w.starts_at.slice(0, 10)}` })),
    partners: partners.map((p) => ({ id: p.id, label: p.name })),
    events: events.map((e) => ({ id: e.id, label: e.starts_at ? `${e.name} · ${e.starts_at.slice(0, 10)}` : e.name })),
  };
});
export type AttributionOptions = Awaited<ReturnType<typeof getAttributionOptions>>;

export const getTools = cache(async () => {
  const s = await supabaseServer();
  const [tools, costs, integrations, checks] = await Promise.all([
    s.from("pulse_tools").select("*").order("name"),
    s.from("pulse_tool_costs").select("*").order("effective_date", { ascending: false }),
    s.from("pulse_integrations").select("*").order("phase").order("provider"),
    s.from("pulse_integration_checks").select("*"),
  ]);
  return {
    tools: (tools.data ?? []) as Tool[],
    costs: (costs.data ?? []) as ToolCost[],
    integrations: (integrations.data ?? []) as Integration[],
    checks: (checks.data ?? []) as IntegrationCheck[],
  };
});

/** Cost in force on a date: latest effective date not after it. */
export function costOn(costs: ToolCost[], toolId: string, day: string) {
  return costs.filter((c) => c.tool_id === toolId && c.effective_date <= day).sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0] ?? null;
}
