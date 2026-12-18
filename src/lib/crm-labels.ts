// Labels shared by server pages and client forms (no data access here).

export type Stage = "new" | "workshop" | "booked" | "held" | "won" | "lost";
export type BadgeTone = "neutral" | "good" | "warn" | "danger" | "accent" | "plan" | "muted";

export const STAGES: { id: Stage; label: string; tone: BadgeTone; hint: string }[] = [
  { id: "new", label: "New lead", tone: "neutral", hint: "Came in, not yet engaged" },
  { id: "workshop", label: "Workshop", tone: "plan", hint: "Registered for or attended a workshop" },
  { id: "booked", label: "Call booked", tone: "accent", hint: "Has a sales call on the calendar" },
  { id: "held", label: "Call held", tone: "warn", hint: "Call happened; decision pending" },
  { id: "won", label: "Won", tone: "good", hint: "Sold: onboarding has started" },
  { id: "lost", label: "Lost", tone: "danger", hint: "Closed without a sale" },
];
export const STAGE = Object.fromEntries(STAGES.map((s) => [s.id, s])) as Record<Stage, (typeof STAGES)[number]>;
export const OPEN_STAGES: Stage[] = ["new", "workshop", "booked", "held"];

export const PIPELINES = {
  acquisition: "Agent acquisition",
  recruiting: "Recruiting",
  agency: "Agency",
  partner: "Partner",
  other: "Other",
} as const;
export type Pipeline = keyof typeof PIPELINES;

export const SOURCES = {
  meta_ads: "Meta ads",
  organic: "Organic social",
  youtube: "YouTube",
  referral: "Referral",
  partner: "Partner",
  workshop: "Workshop",
  outbound: "Outbound",
  database: "Database",
  event: "Event",
  google: "Google",
  other: "Other",
  unknown: "Unknown",
} as const;
export type Source = keyof typeof SOURCES;

export const KINDS = { individual: "Individual agent", team: "Team", brokerage: "Brokerage", agency: "Agency", other: "Other" } as const;
export type Kind = keyof typeof KINDS;

export const ACCOUNT_STATUS = {
  prospect: { label: "Prospect", tone: "neutral" },
  customer: { label: "Customer", tone: "good" },
  former: { label: "Former", tone: "muted" },
  archived: { label: "Archived", tone: "muted" },
} as const satisfies Record<string, { label: string; tone: BadgeTone }>;
export type AccountStatus = keyof typeof ACCOUNT_STATUS;

export const HEALTH = {
  good: { label: "Healthy", tone: "good" },
  watch: { label: "Watch", tone: "warn" },
  at_risk: { label: "At risk", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: BadgeTone }>;
export type Health = keyof typeof HEALTH;

export const CONSENT = {
  unknown: { label: "Consent unknown", tone: "muted" },
  granted: { label: "Marketing OK", tone: "good" },
  withdrawn: { label: "Do not market", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: BadgeTone }>;
export type Consent = keyof typeof CONSENT;

export const ENGAGEMENT_STATUS = {
  onboarding: { label: "Onboarding", tone: "accent" },
  active: { label: "Active", tone: "good" },
  paused: { label: "Paused", tone: "warn" },
  cancelled: { label: "Cancelled", tone: "danger" },
  completed: { label: "Completed", tone: "muted" },
} as const satisfies Record<string, { label: string; tone: BadgeTone }>;
export type EngagementStatus = keyof typeof ENGAGEMENT_STATUS;

export const PAYMENT_METHODS = { card: "Card", bank_transfer: "Bank transfer", etransfer: "e-Transfer", cheque: "Cheque", cash: "Cash", other: "Other" } as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

export const PAYMENT_STATUS = {
  unconfirmed: { label: "Waiting for founder", tone: "warn" },
  confirmed: { label: "Confirmed", tone: "good" },
  rejected: { label: "Rejected", tone: "danger" },
} as const satisfies Record<string, { label: string; tone: BadgeTone }>;
export type PaymentStatus = keyof typeof PAYMENT_STATUS;

export const keysOf = <T extends object>(o: T) => Object.keys(o) as (keyof T & string)[];
