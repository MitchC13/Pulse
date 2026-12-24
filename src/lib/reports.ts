// Standard reports. The numbers come from pulse_report() in the database, which checks who may see each one.
// This file only describes them: titles, where the numbers come from, what they mean, and how to show columns.

export type ColFormat = "int" | "money" | "rate" | "date" | "month" | "text" | "label";
export interface Col { key: string; label: string; format: ColFormat; currencyKey?: string; currency?: "USD" | "CAD"; labels?: Record<string, string> }
export interface ReportTable { key: string; title: string; note?: string; cols: Col[]; link?: (row: Record<string, unknown>) => string | null }
export interface ReportDef {
  key: string;
  title: string;
  area: string;
  summary: string;
  source: string;
  basis: string;
  defaultDays: number;
  tables: ReportTable[];
}

const STAGE_PIPE = { acquisition: "Acquisition", recruiting: "Recruiting", agency: "Agency", partner: "Partner", other: "Other" };
const KIND = { campaign: "Campaign", workshop: "Workshop", partner: "Partner", event: "Event" };
const linkFor = (r: Record<string, unknown>) => {
  const id = String(r.id ?? "");
  switch (r.kind) {
    case "campaign": return `/marketing/campaigns/${id}`;
    case "partner": return `/partners/${id}`;
    case "event": return `/events/${id}`;
    default: return null;
  }
};

export const REPORTS: ReportDef[] = [
  {
    key: "pipeline", title: "Pipeline and close rate", area: "Sales",
    summary: "Deals created in the range by pipeline, and how many booked calls that were held went on to close.",
    source: "Deals and their stage history in Sales.",
    basis: "Created = deals whose record was created in the range. Win rate = won ÷ (won + lost) of those deals. Close rate = of deals whose call was marked held in the range, how many are now won.",
    defaultDays: 90,
    tables: [
      { key: "by_pipeline", title: "Deals created", cols: [
        { key: "pipeline", label: "Pipeline", format: "label", labels: STAGE_PIPE }, { key: "created", label: "Created", format: "int" },
        { key: "open", label: "Still open", format: "int" }, { key: "won", label: "Won", format: "int" }, { key: "lost", label: "Lost", format: "int" },
        { key: "win_rate", label: "Win rate", format: "rate" },
      ] },
      { key: "held", title: "Calls held", cols: [
        { key: "pipeline", label: "Pipeline", format: "label", labels: STAGE_PIPE }, { key: "held", label: "Held", format: "int" },
        { key: "won", label: "Won since", format: "int" }, { key: "close_rate", label: "Close rate", format: "rate" },
      ] },
    ],
  },
  {
    key: "sources", title: "Where deals come from", area: "Sales & marketing",
    summary: "Deals by lead source, and by the campaign, workshop, partner or event they were credited to.",
    source: "The source and \u201cwhere it came from\u201d fields on each deal.",
    basis: "Counts deals created in the range. A deal is credited to at most one of each record type; deals with nothing picked are only in the first table.",
    defaultDays: 90,
    tables: [
      { key: "by_source", title: "By source", cols: [
        { key: "source", label: "Source", format: "text" }, { key: "deals", label: "Deals", format: "int" }, { key: "won", label: "Won", format: "int" }, { key: "lost", label: "Lost", format: "int" },
      ] },
      { key: "by_record", title: "By campaign, workshop, partner or event", link: linkFor, cols: [
        { key: "kind", label: "Type", format: "label", labels: KIND }, { key: "name", label: "Name", format: "text" },
        { key: "deals", label: "Deals", format: "int" }, { key: "won", label: "Won", format: "int" },
      ] },
    ],
  },
  {
    key: "collections", title: "Collections", area: "Finance",
    summary: "Confirmed payments received, by month and by what was bought.",
    source: "Payments in Sales and Customers that a founder confirmed. Unconfirmed payments are left out.",
    basis: "Grouped by the date the money was received. Amounts stay in their own currency; USD and CAD are never added together.",
    defaultDays: 365,
    tables: [
      { key: "by_month", title: "By month", cols: [
        { key: "month", label: "Month", format: "month" }, { key: "currency", label: "Currency", format: "text" }, { key: "amount", label: "Collected", format: "money", currencyKey: "currency" },
        { key: "payments", label: "Payments", format: "int" }, { key: "customers", label: "Customers", format: "int" },
      ] },
      { key: "by_offer", title: "By offer", cols: [
        { key: "offer", label: "Offer", format: "text" }, { key: "currency", label: "Currency", format: "text" },
        { key: "amount", label: "Collected", format: "money", currencyKey: "currency" }, { key: "payments", label: "Payments", format: "int" },
      ] },
    ],
  },
  {
    key: "delivery", title: "Onboarding and delivery", area: "Customer success",
    summary: "Purchases started in the range, how many finished their required checklist, and how long it took.",
    source: "Onboarding checklists created when a deal is won or a purchase is imported.",
    basis: "Completed = every required step done or cancelled. Days = from the purchase start date to the last required step done. Overdue and blocked are as of today.",
    defaultDays: 180,
    tables: [
      { key: "by_offer", title: "By offer", cols: [
        { key: "offer", label: "Offer", format: "text" }, { key: "started", label: "Started", format: "int" }, { key: "completed", label: "Completed", format: "int" },
        { key: "avg_days_to_complete", label: "Avg days", format: "text" }, { key: "steps_overdue_now", label: "Steps overdue", format: "int" },
        { key: "steps_blocked_now", label: "Steps blocked", format: "int" },
      ] },
    ],
  },
  {
    key: "marketing", title: "Ad spend and results", area: "Marketing",
    summary: "Spend entered each week against the plan, and cost per lead and per won deal for each campaign.",
    source: "Weekly spend typed in from the ad platforms (not synced), plan figures from the kit, and deals credited to each campaign.",
    basis: "A week counts in the month its Monday falls in. Cost per lead uses only weeks where leads were entered. Cost per won deal divides spend in the range by deals won that were created in the range.",
    defaultDays: 90,
    tables: [
      { key: "by_month", title: "By month", note: "Plan and ceiling are PLAN figures from the kit, in USD.", cols: [
        { key: "month", label: "Month", format: "month" }, { key: "spend_usd", label: "Spent (USD)", format: "money", currency: "USD" },
        { key: "spend_cad", label: "Spent (CAD)", format: "money", currency: "CAD" }, { key: "plan_usd", label: "Plan (USD)", format: "money", currency: "USD" },
        { key: "ceiling_usd", label: "Ceiling (USD)", format: "money", currency: "USD" },
      ] },
      { key: "by_campaign", title: "By campaign", link: (r) => `/marketing/campaigns/${r.id}`, cols: [
        { key: "name", label: "Campaign", format: "text" }, { key: "spend", label: "Spent", format: "money", currencyKey: "currency" },
        { key: "leads", label: "Leads", format: "int" }, { key: "deals", label: "Deals", format: "int" }, { key: "won", label: "Won", format: "int" },
        { key: "cost_per_lead", label: "Per lead", format: "money", currencyKey: "currency" }, { key: "cost_per_win", label: "Per won deal", format: "money", currencyKey: "currency" },
      ] },
    ],
  },
  {
    key: "workshops", title: "Workshops", area: "Marketing & sales",
    summary: "Each workshop's registrations, attendance, calls booked and the deals credited to it.",
    source: "Counts the team enters after each workshop, and deals credited to it.",
    basis: "Show rate = attended ÷ registered. A blank means it wasn't recorded, not zero.",
    defaultDays: 90,
    tables: [
      { key: "rows", title: "Workshops", cols: [
        { key: "date", label: "Date", format: "date" }, { key: "title", label: "Workshop", format: "text" }, { key: "status", label: "Status", format: "text" },
        { key: "registered", label: "Registered", format: "int" }, { key: "attended", label: "Attended", format: "int" }, { key: "show_rate", label: "Show rate", format: "rate" },
        { key: "booked", label: "Booked", format: "int" }, { key: "deals", label: "Deals", format: "int" }, { key: "won", label: "Won", format: "int" },
      ] },
    ],
  },
  {
    key: "partners", title: "Partners", area: "Partnerships",
    summary: "Every partner's fit, terms status, and the deals and workshops in the range.",
    source: "Partner records, fit checklists and deals credited to each partner. Commission amounts are not in this report.",
    basis: "Fit counts criteria marked yes out of those assessed (of 8). Deals and workshops are those in the range.",
    defaultDays: 180,
    tables: [
      { key: "rows", title: "Partners", link: (r) => `/partners/${r.id}`, cols: [
        { key: "name", label: "Partner", format: "text" }, { key: "status", label: "Status", format: "text" }, { key: "agreement_status", label: "Terms", format: "text" },
        { key: "fit_yes", label: "Fit yes", format: "int" }, { key: "fit_assessed", label: "Assessed", format: "int" }, { key: "agents_reported", label: "Agents", format: "int" },
        { key: "deals", label: "Deals", format: "int" }, { key: "won", label: "Won", format: "int" }, { key: "workshops", label: "Workshops", format: "int" },
      ] },
    ],
  },
  {
    key: "events", title: "Events", area: "Events",
    summary: "Invites, RSVPs, attendance and the deals each event created.",
    source: "Guest lists and deals credited to each event. Events with no date yet are included.",
    basis: "Said yes includes plus-ones and guests who later attended or didn't show.",
    defaultDays: 365,
    tables: [
      { key: "rows", title: "Events", link: (r) => `/events/${r.id}`, cols: [
        { key: "date", label: "Date", format: "date" }, { key: "name", label: "Event", format: "text" }, { key: "status", label: "Status", format: "text" },
        { key: "invited", label: "Invited", format: "int" }, { key: "said_yes", label: "Said yes", format: "int" }, { key: "attended", label: "Attended", format: "int" },
        { key: "rsvp_target", label: "Target", format: "int" }, { key: "deals", label: "Deals", format: "int" }, { key: "won", label: "Won", format: "int" },
      ] },
    ],
  },
  {
    key: "work", title: "Team workload", area: "Operations",
    summary: "Open, overdue and blocked tasks per person today, and how many they finished on time in the range.",
    source: "All tasks in PULSE.",
    basis: "Open, overdue and blocked are as of today. Done and on-time rate cover tasks completed in the range that had a due date.",
    defaultDays: 30,
    tables: [
      { key: "by_person", title: "By person", cols: [
        { key: "person", label: "Person", format: "text" }, { key: "open", label: "Open", format: "int" }, { key: "overdue", label: "Overdue", format: "int" },
        { key: "blocked", label: "Blocked", format: "int" }, { key: "done", label: "Done in range", format: "int" }, { key: "on_time_rate", label: "On time", format: "rate" },
      ] },
    ],
  },
  {
    key: "tech", title: "Tools and renewals", area: "Technology",
    summary: "What the tool stack costs per month today, and which subscriptions renew in the range.",
    source: "The tool inventory in Tech and the costs entered for each tool.",
    basis: "Monthly run rate counts monthly costs and annual costs ÷ 12 in effect today. Usage-based and one-time costs aren't included. Tools with no cost entered are counted separately.",
    defaultDays: 90,
    tables: [
      { key: "run_rate", title: "Monthly run rate today", cols: [
        { key: "currency", label: "Currency", format: "text" }, { key: "tools", label: "Tools", format: "int" },
        { key: "monthly", label: "Per month", format: "money", currencyKey: "currency" }, { key: "unknown_cost", label: "Cost unknown", format: "int" },
      ] },
      { key: "renewals", title: "Renewals in range", link: (r) => `/tech/${r.id}`, cols: [
        { key: "renewal_date", label: "Renews", format: "date" }, { key: "name", label: "Tool", format: "text" }, { key: "owner", label: "Owner", format: "text" },
        { key: "billing", label: "Billing", format: "text" }, { key: "amount", label: "Amount", format: "money", currencyKey: "currency" },
      ] },
    ],
  },
];

export const REPORT_KEYS = REPORTS.map((r) => r.key);
export const reportByKey = (k: string) => REPORTS.find((r) => r.key === k) ?? null;
export const SHARE_ROLE_LABEL = { marketing: "Marketing", technology: "Technology", sales: "Sales", member_success: "Member success", viewer: "Viewer" } as const;

export function fmtCell(row: Record<string, unknown>, c: Col, forCsv = false): string {
  const v = row[c.key];
  if (v === null || v === undefined || v === "") return forCsv ? "" : "—";
  switch (c.format) {
    case "int": return forCsv ? String(v) : Number(v).toLocaleString("en-US");
    case "rate": return forCsv ? String(v) : `${Math.round(Number(v) * 1000) / 10}%`;
    case "money": {
      const cur = c.currency ?? (c.currencyKey ? String(row[c.currencyKey] ?? "USD") : "USD");
      if (forCsv) return String(v);
      return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, maximumFractionDigits: 2 }).format(Number(v));
    }
    case "label": return c.labels?.[String(v)] ?? String(v);
    case "month": {
      if (forCsv) return String(v);
      const [y, m] = String(v).split("-").map(Number);
      return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
    }
    case "date": {
      if (forCsv) return String(v);
      const d = new Date(`${String(v)}T12:00:00Z`);
      return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    }
    default: return String(v);
  }
}

export function toCsv(def: ReportDef, data: Record<string, unknown>, from: string, to: string): string {
  const esc = (s: string) => {
    // Neutralize spreadsheet formulas and quote every cell.
    const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const lines: string[] = [esc(`${def.title} · ${from} to ${to}`), esc(`Source: ${def.source}`), esc(`Basis: ${def.basis}`), ""];
  for (const t of def.tables) {
    const rows = (data[t.key] ?? []) as Record<string, unknown>[];
    lines.push(esc(t.title));
    lines.push(t.cols.map((c) => esc(c.label + (c.format === "money" && c.currencyKey ? ` (in its currency)` : ""))).join(","));
    for (const r of rows) lines.push(t.cols.map((c) => esc(fmtCell(r, c, true))).join(","));
    lines.push("");
  }
  if (def.key === "tech" && data.no_cost != null) lines.push(esc(`Tools with no cost entered: ${data.no_cost}`));
  return lines.join("\r\n");
}

/** Default range: the last N days, ending today. */
export function defaultRange(days: number, today: string) {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days + 1);
  return { from: d.toISOString().slice(0, 10), to: today };
}
