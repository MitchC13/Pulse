// Labels for Marketing, Partners, Events and Tech. Plain data so client and server components can share them.
import type { BadgeTone } from "./crm-labels";

export const keys = <T extends object>(o: T) => Object.keys(o) as (keyof T & string)[];

export const PLATFORMS = { meta: "Meta (Facebook/Instagram)", google: "Google Ads", youtube: "YouTube", instagram: "Instagram organic", linkedin: "LinkedIn", email: "Email", other: "Other" } as const;
export type Platform = keyof typeof PLATFORMS;

export const CAMPAIGN_PIPELINES = { acquisition: "Acquisition", recruiting: "Recruiting", agency: "Agency", partner: "Partner", other: "Other" } as const;

export const CAMPAIGN_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "muted" },
  live: { label: "Live", tone: "good" },
  paused: { label: "Paused", tone: "warn" },
  ended: { label: "Ended", tone: "neutral" },
};

export const CHANNELS = { instagram: "Instagram", facebook: "Facebook", youtube: "YouTube", linkedin: "LinkedIn", tiktok: "TikTok", x: "X", email: "Email", blog: "Blog", podcast: "Podcast", other: "Other" } as const;
export type Channel = keyof typeof CHANNELS;

export const CONTENT_STATUS: Record<string, { label: string; tone: BadgeTone; hint: string }> = {
  idea: { label: "Idea", tone: "muted", hint: "Captured, not started" },
  drafting: { label: "Drafting", tone: "neutral", hint: "Being written or edited" },
  in_review: { label: "In review", tone: "warn", hint: "Waiting for approval" },
  approved: { label: "Approved", tone: "accent", hint: "Approved exactly as written" },
  scheduled: { label: "Scheduled", tone: "plan", hint: "Approved and set to go out" },
  published: { label: "Published", tone: "good", hint: "Posted (by hand; PULSE doesn't post)" },
  archived: { label: "Archived", tone: "muted", hint: "Dropped" },
};
export const CONTENT_FLOW = ["idea", "drafting", "in_review", "approved", "scheduled", "published", "archived"] as const;

export const WORKSHOP_KINDS = { acquisition: "Acquisition (Tuesday)", recruiting: "Recruiting (Thursday)", partner: "Partner workshop", other: "Other" } as const;
export type WorkshopKind = keyof typeof WORKSHOP_KINDS;
export const WORKSHOP_TITLE: Record<WorkshopKind, string> = { acquisition: "Acquisition workshop", recruiting: "Recruiting workshop", partner: "Partner workshop", other: "Workshop" };
export const WORKSHOP_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  scheduled: { label: "Scheduled", tone: "plan" },
  held: { label: "Held", tone: "good" },
  cancelled: { label: "Cancelled", tone: "muted" },
};

export const PARTNER_KINDS = { brokerage: "Brokerage", team: "Team", referral: "Referral partner", other: "Other" } as const;
export const PARTNER_STATUS: Record<string, { label: string; tone: BadgeTone; hint: string }> = {
  prospect: { label: "Prospect", tone: "muted", hint: "Identified" },
  discovery: { label: "Discovery", tone: "neutral", hint: "Talking about fit" },
  negotiating: { label: "Negotiating", tone: "warn", hint: "Working out terms" },
  pilot: { label: "Pilot", tone: "accent", hint: "Approved terms, pilot running" },
  active: { label: "Active", tone: "good", hint: "Ongoing partnership" },
  paused: { label: "Paused", tone: "warn", hint: "On hold" },
  ended: { label: "Ended", tone: "muted", hint: "No longer working together" },
};
export const PARTNER_FLOW = ["prospect", "discovery", "negotiating", "pilot", "active", "paused", "ended"] as const;

/** The kit's partner qualification criteria (Business Operating Manual §5). */
export const FIT_CRITERIA = {
  network: "Active, engaged MLO network",
  recruiting_intent: "Wants to recruit",
  campaign_funding: "Can fund campaigns",
  leadership: "Strong leadership",
  internal_comms: "Good internal communication",
  can_host_workshop: "Can host a workshop",
  transparency: "Transparent with numbers",
  commitment_90d: "Commits to 90 days",
} as const;
export type FitKey = keyof typeof FIT_CRITERIA;

export const AGREEMENT_MODEL = {
  standard: "Standard (they buy recruiting implementation + coaching)",
  distribution: "Distribution (they introduce sales, earn commission)",
  strategic: "Strategic (custom pilot)",
} as const;
export const SETTLEMENT = {
  none: "No commission or bulk pricing",
  co_sell: "Co-sell: commission on collected revenue",
  bulk: "Bulk: partner buys at a set price per implementation",
} as const;
export const AGREEMENT_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  none: { label: "No terms", tone: "muted" },
  pending: { label: "Terms pending", tone: "warn" },
  approved: { label: "Terms approved", tone: "good" },
  rejected: { label: "Rejected", tone: "danger" },
  superseded: { label: "Superseded", tone: "muted" },
};

export const EVENT_FORMATS = { dinner: "Dinner", mastermind: "Mastermind", workshop: "In-person workshop", conference: "Conference", meetup: "Meetup", webinar: "Webinar", other: "Other" } as const;
export const EVENT_STATUS: Record<string, { label: string; tone: BadgeTone; hint: string }> = {
  idea: { label: "Idea", tone: "muted", hint: "Being considered" },
  planning: { label: "Planning", tone: "plan", hint: "Brief, budget and venue in progress" },
  go: { label: "Go", tone: "good", hint: "Founder said go: budget approved, date set" },
  done: { label: "Done", tone: "neutral", hint: "Happened; debrief and follow up" },
  cancelled: { label: "Cancelled", tone: "muted", hint: "Not happening" },
};
export const RSVP_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  invited: { label: "Invited", tone: "muted" },
  yes: { label: "Yes", tone: "good" },
  maybe: { label: "Maybe", tone: "warn" },
  no: { label: "No", tone: "neutral" },
  attended: { label: "Attended", tone: "accent" },
  no_show: { label: "No-show", tone: "danger" },
};
export const FOLLOWUP_CONSENT: Record<string, { label: string; tone: BadgeTone }> = {
  unknown: { label: "Not asked", tone: "muted" },
  granted: { label: "OK to follow up", tone: "good" },
  declined: { label: "No follow-up", tone: "danger" },
};
export const VENDOR_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  considering: { label: "Considering", tone: "muted" },
  quoted: { label: "Quoted", tone: "plan" },
  booked: { label: "Booked", tone: "accent" },
  paid: { label: "Paid", tone: "good" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const TOOL_CATEGORIES = {
  crm: "CRM", ads: "Advertising", accounting: "Accounting", payments: "Payments", ai: "AI", website: "Website & hosting",
  communication: "Communication", analytics: "Analytics", design: "Design & video", productivity: "Productivity", storage: "Files & storage", other: "Other",
} as const;
export const TOOL_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "good" },
  trial: { label: "Trial", tone: "plan" },
  cancelling: { label: "Cancelling", tone: "warn" },
  cancelled: { label: "Cancelled", tone: "muted" },
};
export const ACCESS_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  active: { label: "Access OK", tone: "good" },
  pending: { label: "Access pending", tone: "warn" },
  revoked: { label: "Access revoked", tone: "danger" },
  unknown: { label: "Access unknown", tone: "muted" },
};
export const DATA_CLASS = { public: "Public", internal: "Internal", confidential: "Confidential", restricted: "Restricted" } as const;
export const TOOL_BILLING = { monthly: "Monthly", annual: "Annual", one_time: "One-time", usage: "Usage-based", free: "Free" } as const;
export const ENVIRONMENTS = { production: "Production", sandbox: "Sandbox", internal: "Internal" } as const;

/** Tools named in the kit's tech inventory (Master Build Brief §6). Added on request, with nothing assumed. */
export const KIT_TOOLS: { name: string; category: keyof typeof TOOL_CATEGORIES; purpose: string; integration?: string }[] = [
  { name: "QuickBooks Online", category: "accounting", purpose: "Accounting source of truth", integration: "QuickBooks Online" },
  { name: "HighLevel", category: "crm", purpose: "Execution CRM: contacts, pipelines, calendars, automations", integration: "HighLevel" },
  { name: "Meta Ads", category: "ads", purpose: "Paid acquisition and recruiting campaigns", integration: "Meta Ads" },
  { name: "Instagram / Facebook", category: "communication", purpose: "Organic content and pages", integration: "Instagram/Facebook" },
  { name: "Google Ads", category: "ads", purpose: "Search ads test channel", integration: "Google Ads" },
  { name: "YouTube", category: "communication", purpose: "Long-form and Shorts content", integration: "YouTube" },
  { name: "Google Workspace", category: "productivity", purpose: "Email, calendar, documents", integration: "Calendar" },
  { name: "Stripe", category: "payments", purpose: "Card payments and subscriptions" },
  { name: "LendRank", category: "website", purpose: "GBP/content automation and fulfilment tooling", integration: "LendRank" },
  { name: "Grok / Grokbot", category: "ai", purpose: "AI drafting and assistant", integration: "Grok/Grokbot" },
];

export function weekStart(iso: string): string {
  const d = new Date(iso + "T12:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Fit score from assessed criteria only; unknown criteria are not counted as "no". */
export function fitScore(fit: Record<string, boolean>) {
  const assessed = Object.keys(FIT_CRITERIA).filter((k) => typeof fit[k] === "boolean");
  const yes = assessed.filter((k) => fit[k]).length;
  return { yes, assessed: assessed.length, total: Object.keys(FIT_CRITERIA).length };
}

export type BudgetRow = { id: string; entity_type: string; entity_id: string; amount: number; currency: string; period: string; effective_date: string; status: string; note: string | null; created_at: string };

/** The approved budget in force today (latest effective date not in the future), and any later approved one. */
export function budgetInForce(rows: BudgetRow[], today: string) {
  const approved = rows.filter((b) => b.status === "approved").sort((a, b) => b.effective_date.localeCompare(a.effective_date) || b.created_at.localeCompare(a.created_at));
  return {
    current: approved.find((b) => b.effective_date <= today) ?? null,
    upcoming: approved.filter((b) => b.effective_date > today).at(-1) ?? null,
    pending: rows.find((b) => b.status === "pending") ?? null,
  };
}

/** Monthly-equivalent cost of a tool; null when unknown. One-time and usage costs aren't a run rate. */
export function monthlyCost(c: { billing: string; amount: number | null } | null): number | null {
  if (!c) return null;
  if (c.billing === "free") return 0;
  if (c.amount == null) return null;
  if (c.billing === "monthly") return c.amount;
  if (c.billing === "annual") return Math.round((c.amount / 12) * 100) / 100;
  return null;
}
