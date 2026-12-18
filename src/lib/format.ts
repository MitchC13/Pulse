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

function zoneParts(d: Date, tz = TZ) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get("year"), mo: get("month"), d: get("day"), h: get("hour"), mi: get("minute"), s: get("second") };
}

/** A `datetime-local` value ("2026-01-20T14:30"), read as business-timezone wall time, to a UTC ISO string. */
export function zonedToUtcISO(local: string, tz = TZ): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Two passes handle the hour around a daylight-saving change.
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const p = zoneParts(new Date(t), tz);
    const asUtc = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s);
    t = t - (asUtc - guess);
  }
  return new Date(t).toISOString();
}

/** A UTC ISO time as a `datetime-local` value in the business timezone. */
export function utcToZonedInput(iso: string | null | undefined, tz = TZ): string {
  if (!iso) return "";
  const p = zoneParts(new Date(iso), tz);
  const z = (v: number) => String(v).padStart(2, "0");
  return `${p.y}-${z(p.mo)}-${z(p.d)}T${z(p.h)}:${z(p.mi)}`;
}
