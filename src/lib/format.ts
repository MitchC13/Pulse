export const TZ = "America/Toronto";

export function usd(v: number | null | undefined, opts: { cents?: boolean; compact?: boolean } = {}) {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: opts.compact ? "compact" : "standard",
    minimumFractionDigits: opts.cents ? 2 : 0,
    maximumFractionDigits: opts.cents ? 2 : opts.compact ? 1 : 0,
  }).format(v);
}

export function cad(v: number | null | undefined) {
  if (v === null || v === undefined) return "—";
  return "C" + new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
}

export function num(v: number | null | undefined) {
  if (v === null || v === undefined) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);
}

export function pct(v: number | null | undefined, digits = 1) {
  if (v === null || v === undefined) return "—";
  return `${(v * 100).toFixed(digits)}%`;
}

/** Today's date (YYYY-MM-DD) in the business timezone. */
export function todayISO() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function shortDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00Z" : iso);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: iso.length === 10 ? "UTC" : TZ }).format(d);
}

export function dateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ }).format(new Date(iso));
}

export function monthLabel(period: string) {
  const [y, m] = period.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

export function relativeDue(due: string | null, today = todayISO()) {
  if (!due) return { label: "No date", tone: "muted" as const };
  const d = daysBetween(today, due);
  if (d < 0) return { label: `${-d}d overdue`, tone: "danger" as const };
  if (d === 0) return { label: "Due today", tone: "warn" as const };
  if (d <= 7) return { label: `Due in ${d}d`, tone: "warn" as const };
  return { label: shortDate(due), tone: "muted" as const };
}
