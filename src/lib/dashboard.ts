// Period maths and plan lookups for the company dashboard. Pure functions, so they can be tested.

export type PeriodKind = "month" | "quarter" | "ytd";

export const PERIODS: { id: PeriodKind; label: string }[] = [
  { id: "month", label: "This month" },
  { id: "quarter", label: "This quarter" },
  { id: "ytd", label: "Year to date" },
];

export interface Period {
  kind: PeriodKind;
  /** First day, YYYY-MM-DD. */
  from: string;
  /** Last day, YYYY-MM-DD (the end of the month or quarter, or today for year to date). */
  to: string;
  /** Every month the period touches, oldest first, as YYYY-MM. */
  months: string[];
  label: string;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function parsePeriod(raw: unknown): PeriodKind {
  return raw === "quarter" || raw === "ytd" ? raw : "month";
}

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, "0")}`;
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The period containing `today` (YYYY-MM-DD). Months are calendar months; quarters are calendar quarters. */
export function periodRange(kind: PeriodKind, today: string): Period {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  let startM = m;
  let endM = m;
  if (kind === "quarter") {
    startM = Math.floor((m - 1) / 3) * 3 + 1;
    endM = startM + 2;
  } else if (kind === "ytd") {
    startM = 1;
  }
  const months: string[] = [];
  for (let i = startM; i <= endM; i++) months.push(ym(y, i));
  const from = `${ym(y, startM)}-01`;
  const to = kind === "ytd" ? today : `${ym(y, endM)}-${String(lastDay(y, endM)).padStart(2, "0")}`;
  const label =
    kind === "month"
      ? `${MONTH_NAMES[m - 1]} ${y}`
      : kind === "quarter"
        ? `Q${Math.floor((m - 1) / 3) + 1} ${y}`
        : `Jan–${MONTH_NAMES[m - 1]} ${y}`;
  return { kind, from, to, months, label };
}

/** True when a date or timestamp falls inside the period (compared on its YYYY-MM-DD part). */
export function inPeriod(value: string | null | undefined, p: Pick<Period, "from" | "to">): boolean {
  if (!value) return false;
  const day = value.slice(0, 10);
  return day >= p.from && day <= p.to;
}

/** The `n` months ending with the month of `today`, oldest first. */
export function recentMonths(today: string, n: number): string[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(ym(d.getUTCFullYear(), d.getUTCMonth() + 1));
  }
  return out;
}

export function shortMonth(month: string): string {
  return MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month;
}

export interface PlanTarget {
  metric_key: string;
  period: string;
  target: number | null;
}

/**
 * The plan figure for the period.
 * "sum": a flow (calls, installs, spend): add the monthly targets inside the period.
 * "last": a level (MRR, active members, pilots): the target for the latest month in the period that has one.
 * Null when the plan has no monthly target for any month in the period: unknown, never zero.
 */
export function planValue(targets: PlanTarget[], keys: string | string[], months: string[], mode: "sum" | "last"): number | null {
  const wanted = new Set(Array.isArray(keys) ? keys : [keys]);
  const inRange = targets.filter((t) => wanted.has(t.metric_key) && months.includes(t.period) && t.target !== null);
  if (inRange.length === 0) return null;
  if (mode === "sum") return inRange.reduce((a, t) => a + (t.target as number), 0);
  const latest = inRange.map((t) => t.period).sort().at(-1)!;
  return inRange.filter((t) => t.period === latest).reduce((a, t) => a + (t.target as number), 0);
}

/** The first month that has any plan target, so an empty period can say when the plan starts. */
export function firstPlanMonth(targets: PlanTarget[]): string | null {
  const months = targets.filter((t) => /^\d{4}-\d{2}$/.test(t.period)).map((t) => t.period).sort();
  return months[0] ?? null;
}

/** Adds amounts per currency, never converting between them. */
export function sumByCurrency(items: { amount: number; currency: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) out[i.currency] = Math.round(((out[i.currency] ?? 0) + i.amount) * 100) / 100;
  return out;
}

/** Monthly value of a recurring engagement; one-off and production billing contribute nothing. */
export function monthlyValue(billing: string, amount: number): number {
  if (billing === "monthly") return amount;
  if (billing === "annual") return Math.round((amount / 12) * 100) / 100;
  return 0;
}
