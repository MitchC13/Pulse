// Payment reconciliation: Stripe and Whop exports against what PULSE expects and has recorded.
//
// Stripe and Whop stay the billing systems. This file only compares; it never charges, refunds,
// changes anything in either system, or writes to PULSE. It also never creates revenue: money counts
// in PULSE only as a payment (pulse_collections) a founder has confirmed. A payment found here is at
// most a *suggested match* for a founder to record and confirm through the existing flow.
//
// The rules are deterministic and cautious. The same inputs always give the same answer; anything
// that isn't a single clear match (unknown or shared customer, two possible bills, a different amount
// or currency, a refund, an unmapped account) goes to a person as an exception, never a guess.
// Nothing here ever says a bill is unpaid. The strongest result is "no match found": every account the
// business takes payments through was checked, from the start of the bill's window up to the day before
// the check, and nothing anywhere could be for it. Even that is for a person to review.
//
// Money is handled as exact decimal strings, never floating-point arithmetic, and only in currencies
// listed in SUPPORTED_CURRENCIES with their minor-unit exponent. Anything else goes to review.
// Times: an export time must carry its timezone (Z or ±hh:mm) and is compared with an explicit
// as-of instant. Missing, zone-less, invalid or future times are "unknown", never fresh, and never
// support an unpaid conclusion.
//
// No imports on purpose: runs the same in the browser, on the server and in the tests.

export type Source = "stripe" | "whop";
/** Stripe and Whop keep live and test data apart; ids from one say nothing about the other. */
export type Environment = "live" | "test";

export type ProviderPayment = {
  externalId: string;
  kind: "payment" | "refund";
  status: "succeeded" | "pending" | "failed" | "refunded" | "disputed";
  /** Smallest currency unit of `currency` (see SUPPORTED_CURRENCIES), as the providers report it. */
  amountMinor: number;
  currency: string;
  paidOn: string; // YYYY-MM-DD
  customerEmail?: string | null;
  customerRef?: string | null;
};

/** One export file from one Stripe or Whop account. */
export type SourceBatch = {
  source: Source;
  sourceAccount: string;
  /** Only "live" exports are matched. Test or unstated exports are listed and never matched. */
  environment: Environment | "unknown";
  /** When the export was made: ISO date-time *with* Z or ±hh:mm. Null, zone-less or invalid = unknown. */
  exportedAt: string | null;
  /** The date range the export was run for (YYYY-MM-DD). Null = unknown: can't support "no match found". */
  coversFrom: string | null;
  coversTo: string | null;
  payments: ProviderPayment[];
};

export type PulseAccount = {
  id: string;
  name: string;
  emails: string[];
  /**
   * Customer IDs already known. Ids aren't assumed unique across provider accounts or live/test, so an
   * id identifies a customer only when source, account and environment are all recorded and all match.
   * An id saved without its account or environment (the purchase import doesn't record them) sends the
   * payment to review instead.
   */
  refs?: { source: Source; sourceAccount?: string | null; environment?: Environment | null; ref: string }[];
};

export type PulseEngagement = {
  id: string;
  accountId: string;
  offerId: string;
  billing: "one_time" | "monthly" | "annual" | "usage" | "production";
  /** As stored in PULSE: major units. Read as an exact decimal; more decimals than the currency has is refused. */
  soldAmount: number | string;
  currency: string;
  startDate: string;
  status: "onboarding" | "active" | "paused" | "cancelled" | "completed";
  /** The business the sale belongs to. Unknown: matched only with care, never called unpaid. */
  business?: string | null;
};

export type PulseCollection = {
  id: string;
  accountId: string;
  /** The sale this payment was recorded against. Only a linked payment can settle a bill. */
  engagementId: string | null;
  amount: number | string;
  currency: string;
  receivedOn: string;
  status: "unconfirmed" | "confirmed" | "rejected";
  externalSource: string | null;
  externalId: string | null;
  /** Which provider account and environment the id came from. Unknown for payments imported so far. */
  externalAccount?: string | null;
  externalEnvironment?: Environment | null;
};

export type ReconcileConfig = {
  /** The business date bills are judged on (YYYY-MM-DD). */
  asOf: string;
  /**
   * The exact moment of the comparison, with Z or ±hh:mm (e.g. the server time the page was made).
   * Without it, only the date is known, so an export time that could be later than the real moment
   * is unknown, and ages are counted as long as they could possibly be.
   */
  asOfInstant?: string | null;
  /** Which business each provider account belongs to, keyed "stripe:<account>" / "whop:<account>". */
  sourceAccounts: Record<string, string>;
  staleAfterDays?: number; // default 3
  windowBeforeDays?: number; // default 7: paid up to this many days before the bill date
  windowAfterDays?: number; // default 21: or up to this many days after
  /**
   * Every live Stripe/Whop account each business takes payments through, as a founder has checked it.
   * Never inferred from the files supplied. A bill can be "no match found" only when its business has a
   * verified list here and every account on it has a supplied, usable export covering the bill's window.
   */
  accountInventory?: { business: string; verified: boolean; accounts: { source: Source; sourceAccount: string }[] }[];
};

/**
 * confirmed: a founder-confirmed payment is in PULSE. recorded_unconfirmed: recorded, awaiting a founder.
 * seen_in_source: a Stripe/Whop payment clearly matches; not in PULSE yet. in_review: a payment might be
 * for it, and a person has to decide. no_match_found: every listed account's export covers the bill's
 * window through to the check, and nothing anywhere could be for it. Still not proof it's unpaid
 * (a payment outside the providers, or after the exports, is invisible here): a person reviews it. not_covered: an export stops before the window ends, so it's unknown.
 * not_due: due later, or still inside its payment window.
 */
export type ExpectedOutcome = "confirmed" | "recorded_unconfirmed" | "seen_in_source" | "in_review" | "no_match_found" | "not_covered" | "not_due";

export type ExpectedPayment = {
  id: string; // <engagement>:<due date>
  engagementId: string;
  accountId: string;
  dueOn: string;
  amountMinor: number;
  currency: string;
  business: string | null;
  outcome: ExpectedOutcome;
  /** For a bill with nothing found: why it's "not covered" or "in review", or what "no match found" rests on. */
  coverageNote?: string;
  collectionId?: string;
  payment?: { source: Source; sourceAccount: string; externalId: string };
};

export type PaymentOutcome = "already_recorded" | "suggested_match" | "not_money" | "exception";

export type ReconciledPayment = {
  source: Source;
  sourceAccount: string;
  externalId: string;
  amountMinor: number;
  currency: string;
  paidOn: string;
  outcome: PaymentOutcome;
  accountId?: string;
  expectedId?: string;
  collectionId?: string;
  /** How sure the match is. Only "clear" matches are suggested; everything else needs a person. */
  confidence: "clear" | "needs_review" | "none";
  /** How the customer was recognised, for a suggested match. */
  identifiedBy?: "customer_id" | "email" | "customer_id_and_email";
  reason: string;
};

export type ExceptionCode =
  | "unmapped_source_account"
  | "stale_source"
  | "duplicate_in_export"
  | "unknown_customer"
  | "ambiguous_customer"
  | "ambiguous_expected"
  | "amount_differs"
  | "currency_differs"
  | "no_expected_payment"
  | "refund_or_dispute"
  | "possible_cross_source_duplicate"
  | "recorded_payment_differs"
  | "possibly_already_recorded"
  | "recorded_id_unverified"
  | "customer_id_unverified"
  | "customer_id_collision"
  | "not_live"
  | "coverage_unknown"
  | "export_time_unknown"
  | "unsupported_currency"
  | "recorded_id_duplicate"
  | "recorded_payment_status_changed"
  | "recorded_payment_unlinked"
  | "recorded_payment_ambiguous"
  | "recorded_payment_duplicate"
  | "recorded_payment_inconsistent"
  | "bill_in_review"
  | "business_mismatch";

export type ReviewException = {
  code: ExceptionCode;
  message: string;
  source?: Source;
  sourceAccount?: string;
  externalId?: string;
  accountId?: string;
  expectedIds?: string[];
  collectionIds?: string[];
  engagementId?: string;
};

export type SourceStatus = {
  source: Source;
  sourceAccount: string;
  environment: Environment | "unknown";
  business: string | null;
  exportedAt: string | null;
  /** Why the export time can't be used: missing, invalid (incl. no timezone), future, or possibly future (date-only as-of). */
  timeIssue: "missing" | "invalid" | "future" | "possibly_future" | null;
  /** Whole days old; when only the as-of date is known, the longest it could be. Null when the time is unusable. */
  ageDays: number | null;
  fresh: boolean;
  coversFrom: string | null;
  coversTo: string | null;
  payments: number;
};

export type Reconciliation = {
  asOf: string;
  asOfInstant: string | null;
  sources: SourceStatus[];
  expected: ExpectedPayment[];
  payments: ReconciledPayment[];
  exceptions: ReviewException[];
  /** Suggested matches, per currency, in minor units. Not revenue until a founder confirms each one. */
  suggestedMinor: Record<string, number>;
};

// ---------------------------------------------------------------- dates and money

const DAY = 86_400_000;
const dayNum = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10)) / DAY;
const ymdOf = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const isYmd = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && ymdOf(dayNum(s)) === s;

/** The same day in a later month, pulled back to the month's last day (Jan 31 → Feb 28). */
function addMonths(ymd: string, months: number): string {
  const y = +ymd.slice(0, 4);
  const m = +ymd.slice(5, 7) - 1 + months;
  const d = +ymd.slice(8, 10);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/**
 * Currencies PULSE can compare, with their minor-unit exponent (USD and CAD: cents). Add one only after
 * checking how each provider reports it; zero- and three-decimal currencies (JPY, KWD) are refused.
 */
export const SUPPORTED_CURRENCIES: Readonly<Record<string, number>> = Object.freeze({ USD: 2, CAD: 2 });
export const minorExponent = (currency: string): number | null =>
  Object.prototype.hasOwnProperty.call(SUPPORTED_CURRENCIES, currency.trim().toUpperCase()) ? SUPPORTED_CURRENCIES[currency.trim().toUpperCase()] : null;

/**
 * An amount in major units to exact minor units, by string digits (no floating-point arithmetic).
 * Null for an unsupported currency, a negative or malformed amount, or more decimals than the currency
 * has (1.005 USD, or 0.1 + 0.2 = 0.30000000000000004, is refused, not rounded).
 */
export function toMinor(major: number | string, currency: string): number | null {
  const exp = minorExponent(currency);
  if (exp === null) return null;
  const s = typeof major === "number" ? (Number.isFinite(major) ? String(major) : "") : major.trim();
  const m = new RegExp(`^(\\d{1,12})(?:\\.(\\d{1,${exp}}))?$`).exec(s);
  if (!m || (exp === 0 && s.includes("."))) return null;
  const n = Number(m[1]) * 10 ** exp + Number((m[2] ?? "").padEnd(exp, "0") || "0");
  return Number.isSafeInteger(n) ? n : null;
}

/** Minor units as text for people ("USD 1,234.50"), exact. Unsupported currencies are shown raw. */
export function formatMinor(minor: number, currency: string): string {
  const cur = currency.trim().toUpperCase();
  const exp = minorExponent(cur);
  if (exp === null || !Number.isSafeInteger(minor)) return `${minor} (minor units, ${cur || "no currency"}: not supported)`;
  const digits = String(Math.abs(minor)).padStart(exp + 1, "0");
  const whole = digits.slice(0, digits.length - exp).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${minor < 0 ? "-" : ""}${cur} ${whole}${exp ? "." + digits.slice(digits.length - exp) : ""}`;
}

// ---------------------------------------------------------------- export times

const INSTANT = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
/** Milliseconds for an ISO date-time that states its timezone, else null (zone-less times are ambiguous). */
export function instantMs(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = INSTANT.exec(s.trim());
  if (!m || !isYmd(m[1])) return null;
  const t = Date.parse(s.trim());
  return Number.isFinite(t) ? t : null;
}

type ExportTime = { timeIssue: SourceStatus["timeIssue"]; ageDays: number | null };
/**
 * How old an export is, against the exact as-of instant when there is one. With only a date, the
 * reference could be any moment of that day in any timezone (UTC-12 to UTC+14): a time after the
 * earliest such moment is "possibly future", and the age is the longest it could be.
 */
export function exportTime(exportedAt: string | null, asOf: string, asOfInstant?: string | null): ExportTime {
  if (!exportedAt) return { timeIssue: "missing", ageDays: null };
  const at = instantMs(exportedAt);
  if (at === null) return { timeIssue: "invalid", ageDays: null };
  const ref = instantMs(asOfInstant ?? null);
  if (ref !== null) return at > ref ? { timeIssue: "future", ageDays: null } : { timeIssue: null, ageDays: Math.floor((ref - at) / DAY) };
  const dayStart = dayNum(asOf) * DAY;
  if (at > dayStart - 14 * 3_600_000) return { timeIssue: "possibly_future", ageDays: null };
  return { timeIssue: null, ageDays: Math.floor((dayStart + DAY + 12 * 3_600_000 - at) / DAY) };
}

// ---------------------------------------------------------------- expected payments

/**
 * Bills PULSE expects, from what was sold. One-time: once, on the start date. Monthly and annual: each
 * period from the start date up to `asOf` plus the window, only while the engagement is onboarding or
 * active (PULSE doesn't record when a paused or cancelled one stopped billing, so those expect nothing
 * further, and their payments go to review). Usage and production have no fixed amount: nothing expected.
 * An amount that can't be read exactly in a supported currency gives no bill (reconcile() flags it).
 */
export function expectedFromEngagements(engagements: readonly PulseEngagement[], asOf: string, windowAfterDays = 21): Omit<ExpectedPayment, "outcome">[] {
  const out: Omit<ExpectedPayment, "outcome">[] = [];
  const horizon = dayNum(asOf) + windowAfterDays;
  for (const e of [...engagements].sort((a, b) => a.id.localeCompare(b.id))) {
    const amountMinor = toMinor(e.soldAmount, e.currency);
    if (!isYmd(e.startDate) || amountMinor === null || amountMinor <= 0) continue; // reconcile() flags these
    const base = { engagementId: e.id, accountId: e.accountId, amountMinor, currency: e.currency.trim().toUpperCase(), business: e.business ?? null };
    if (e.billing === "one_time") {
      out.push({ ...base, id: `${e.id}:${e.startDate}`, dueOn: e.startDate });
      continue;
    }
    if ((e.billing !== "monthly" && e.billing !== "annual") || (e.status !== "onboarding" && e.status !== "active")) continue;
    const step = e.billing === "monthly" ? 1 : 12;
    for (let i = 0; i < 600; i++) {
      const due = addMonths(e.startDate, i * step);
      if (dayNum(due) > horizon) break;
      out.push({ ...base, id: `${e.id}:${due}`, dueOn: due });
    }
  }
  return out;
}

// ---------------------------------------------------------------- reconciliation

export function reconcile(
  input: { accounts: readonly PulseAccount[]; engagements: readonly PulseEngagement[]; collections: readonly PulseCollection[]; batches: readonly SourceBatch[] },
  config: ReconcileConfig,
): Reconciliation {
  const before = config.windowBeforeDays ?? 7;
  const after = config.windowAfterDays ?? 21;
  const staleAfter = config.staleAfterDays ?? 3;
  const today = dayNum(config.asOf);
  const asOfInstant = instantMs(config.asOfInstant ?? null) !== null ? (config.asOfInstant as string) : null;
  const exceptions: ReviewException[] = [];
  const inWindow = (paid: string, due: string) => isYmd(paid) && dayNum(paid) >= dayNum(due) - before && dayNum(paid) <= dayNum(due) + after;

  // Sources: who they belong to, how fresh they are, and what they can prove.
  const batches = [...input.batches].sort((x, y) => x.source.localeCompare(y.source) || x.sourceAccount.localeCompare(y.sourceAccount) || (x.exportedAt ?? "").localeCompare(y.exportedAt ?? ""));
  const sources: SourceStatus[] = batches.map((b) => {
    const t = exportTime(b.exportedAt, config.asOf, asOfInstant);
    const business = config.sourceAccounts[`${b.source}:${b.sourceAccount}`] ?? null;
    const from = b.coversFrom && isYmd(b.coversFrom) ? b.coversFrom : null;
    const to = b.coversTo && isYmd(b.coversTo) ? b.coversTo : null;
    const ordered = from !== null && to !== null && from <= to;
    return { source: b.source, sourceAccount: b.sourceAccount, environment: b.environment, business, exportedAt: b.exportedAt, timeIssue: t.timeIssue, ageDays: t.ageDays,
      fresh: t.timeIssue === null && t.ageDays !== null && t.ageDays <= staleAfter, coversFrom: ordered ? from : null, coversTo: ordered ? to : null, payments: b.payments.length };
  });
  for (const s of sources) {
    const where = `the ${label(s.source)} export for ${s.sourceAccount}`;
    if (s.environment !== "live") {
      exceptions.push({
        code: "not_live", source: s.source, sourceAccount: s.sourceAccount,
        message: s.environment === "test" ? `${cap(where)} is test-mode data. It's listed but never matched to real bills.` : `It isn't stated whether ${where} is live or test data, so nothing in it is matched.`,
      });
    }
    if (!s.business) exceptions.push({ code: "unmapped_source_account", source: s.source, sourceAccount: s.sourceAccount, message: `${label(s.source)} account ${s.sourceAccount} isn't assigned to a business yet. Its payments are listed but not matched.` });
    if (s.timeIssue) {
      const why = {
        missing: "wasn't given",
        invalid: "isn't a valid date and time with a timezone",
        future: "is later than the time of this comparison",
        possibly_future: "could be later than the time of this comparison (only the date of the comparison is known)",
      }[s.timeIssue];
      exceptions.push({ code: "export_time_unknown", source: s.source, sourceAccount: s.sourceAccount, message: `When ${where} was made ${why}. It's treated as unknown: not fresh, and it can't show a bill is unpaid.` });
    } else if (!s.fresh) {
      exceptions.push({ code: "stale_source", source: s.source, sourceAccount: s.sourceAccount, message: `${cap(where)} is ${s.ageDays} days old. Later payments aren't in it.` });
    }
    if (!s.coversFrom || !s.coversTo) exceptions.push({ code: "coverage_unknown", source: s.source, sourceAccount: s.sourceAccount, message: `The dates ${where} covers weren't given (or don't make sense), so it can't show a bill is unpaid.` });
  }

  // Sales PULSE can't turn into exact bills: never matched, never called unpaid.
  for (const e of [...input.engagements].sort((a, b) => a.id.localeCompare(b.id))) {
    if (e.billing === "usage" || e.billing === "production") continue;
    if (toMinor(e.soldAmount, e.currency) === null) {
      exceptions.push({ code: "unsupported_currency", engagementId: e.id, accountId: e.accountId, message: `A sale's amount or currency (${String(e.currency).toUpperCase()}) can't be read exactly, so its bills aren't checked. Only ${Object.keys(SUPPORTED_CURRENCIES).join(" and ")} are supported.` });
    }
  }

  // Expected bills, and which of them PULSE has already recorded. A recorded payment settles a bill
  // only when it's linked to that sale and exactly one billing period fits; anything else is a person's call.
  const expected: ExpectedPayment[] = expectedFromEngagements(input.engagements, config.asOf, after).map((x) => ({ ...x, outcome: "not_due" as ExpectedOutcome }));
  const engagementsById = new Map(input.engagements.map((e) => [e.id, e]));
  const claimed = new Set<string>();
  const blocked = new Set<string>();
  const usable = [...input.collections].filter((c) => c.status !== "rejected").sort((a, b) => a.receivedOn.localeCompare(b.receivedOn) || a.id.localeCompare(b.id));
  const minorOf = (c: PulseCollection) => toMinor(c.amount, c.currency);
  const attributed = new Map<string, PulseCollection[]>();
  const review = (code: ExceptionCode, message: string, c: PulseCollection, ids: string[]) => {
    ids.forEach((id) => blocked.add(id));
    exceptions.push({ code, message, accountId: c.accountId, collectionIds: [c.id], expectedIds: [...ids].sort() });
  };
  for (const c of usable) {
    const cur = c.currency.trim().toUpperCase();
    const m = minorOf(c);
    const around = expected.filter((x) => x.accountId === c.accountId && inWindow(c.receivedOn, x.dueOn));
    if (m === null || !isYmd(c.receivedOn)) {
      review("unsupported_currency", `A payment recorded in PULSE has an amount, currency (${cur}) or date that can't be read exactly. Bills it might be for are in review.`, c, around.map((x) => x.id));
      continue;
    }
    const fits = around.filter((x) => x.currency === cur && x.amountMinor === m);
    if (c.engagementId === null) {
      if (fits.length) review("recorded_payment_unlinked", "A payment recorded in PULSE isn't linked to a sale, and it could be for these bills. Link it to the right sale.", c, fits.map((x) => x.id));
      continue;
    }
    const eng = engagementsById.get(c.engagementId);
    if (!eng || eng.accountId !== c.accountId) {
      review("recorded_payment_inconsistent", "A payment recorded in PULSE is linked to a sale that isn't this customer's (or isn't loaded). Check the link.", c, fits.map((x) => x.id));
      continue;
    }
    const own = fits.filter((x) => x.engagementId === c.engagementId);
    if (own.length > 1) {
      review("recorded_payment_ambiguous", "A payment recorded in PULSE fits more than one billing period of its sale. Choose which one by hand.", c, own.map((x) => x.id));
      continue;
    }
    if (own.length === 1) attributed.set(own[0].id, [...(attributed.get(own[0].id) ?? []), c]);
  }
  for (const x of expected) {
    const cs = attributed.get(x.id);
    if (!cs) continue;
    if (cs.length > 1) {
      blocked.add(x.id);
      exceptions.push({ code: "recorded_payment_duplicate", accountId: x.accountId, expectedIds: [x.id], collectionIds: cs.map((c) => c.id).sort(), message: "More than one payment recorded in PULSE is for the same bill. Check none is a duplicate." });
      continue;
    }
    claimed.add(x.id);
    x.outcome = cs[0].status === "confirmed" ? "confirmed" : "recorded_unconfirmed";
    x.collectionId = cs[0].id;
  }

  // Customer identity: exact email, or a provider customer id already tied to an account.
  type RefIssue = "unverified" | "collision" | null;
  const accountsFor = (b: SourceBatch, p: ProviderPayment): { ids: string[]; by: Map<string, Set<"customer_id" | "email">>; refIssue: RefIssue } => {
    const by = new Map<string, Set<"customer_id" | "email">>();
    const mark = (id: string, how: "customer_id" | "email") => by.set(id, (by.get(id) ?? new Set()).add(how));
    const ref = norm(p.customerRef);
    const email = norm(p.customerEmail);
    let refIssue: RefIssue = null;
    for (const a of input.accounts) {
      for (const r of a.refs ?? []) {
        if (!ref || r.source !== b.source || norm(r.ref) !== ref) continue;
        if (!r.sourceAccount || !r.environment) refIssue ??= "unverified";
        else if (r.sourceAccount === b.sourceAccount && r.environment === b.environment) mark(a.id, "customer_id");
        else refIssue = "collision";
      }
      if (email && a.emails.some((e) => norm(e) === email)) mark(a.id, "email");
    }
    return { ids: [...by.keys()].sort(), by, refIssue };
  };

  // Payments PULSE already holds, by the provider's id. Ids aren't unique across accounts or modes,
  // so every record with the id is kept (none overwritten) and sorted by how well its provenance fits.
  const recordedByExternal = new Map<string, PulseCollection[]>();
  for (const c of usable) {
    if (!c.externalSource || !c.externalId) continue;
    const k = `${norm(c.externalSource)}:${c.externalId}`;
    recordedByExternal.set(k, [...(recordedByExternal.get(k) ?? []), c]);
  }

  // Every payment in a stable order, so the same files always give the same answer.
  const rows: { b: SourceBatch; p: ProviderPayment }[] = [];
  const seen = new Map<string, ProviderPayment>();
  for (const b of batches) {
    for (const p of [...b.payments].sort((x, y) => x.externalId.localeCompare(y.externalId) || JSON.stringify(x).localeCompare(JSON.stringify(y)))) {
      const key = `${b.source}:${b.sourceAccount}:${b.environment}:${p.externalId}`;
      const prev = seen.get(key);
      if (prev) {
        if (JSON.stringify(prev) !== JSON.stringify(p)) {
          exceptions.push({ code: "duplicate_in_export", source: b.source, sourceAccount: b.sourceAccount, externalId: p.externalId, message: `${label(b.source)} payment ${p.externalId} appears twice with different details. Re-export and check.` });
        }
        continue;
      }
      seen.set(key, p);
      rows.push({ b, p });
    }
  }
  rows.sort((x, y) => x.p.paidOn.localeCompare(y.p.paidOn) || x.b.source.localeCompare(y.b.source) || x.b.sourceAccount.localeCompare(y.b.sourceAccount) || x.p.externalId.localeCompare(y.p.externalId));

  const timeBad = new Set(sources.filter((s) => s.timeIssue === "future" || s.timeIssue === "invalid").map((s) => `${s.source}:${s.sourceAccount}:${s.exportedAt}`));
  const payments: ReconciledPayment[] = [];
  const suggestedMinor: Record<string, number> = {};
  for (const { b, p } of rows) {
    const currency = (p.currency ?? "").trim().toUpperCase();
    const base = { source: b.source, sourceAccount: b.sourceAccount, externalId: p.externalId, amountMinor: p.amountMinor, currency, paidOn: p.paidOn };
    const exc = (code: ExceptionCode, reason: string, extra: Partial<ReviewException> = {}) => {
      exceptions.push({ code, message: reason, source: b.source, sourceAccount: b.sourceAccount, externalId: p.externalId, ...extra });
      payments.push({ ...base, outcome: "exception", confidence: "needs_review", reason, accountId: extra.accountId, collectionId: extra.collectionIds?.length === 1 ? extra.collectionIds[0] : undefined });
    };

    if (b.environment !== "live") {
      payments.push({ ...base, outcome: "exception", confidence: "needs_review", reason: b.environment === "test" ? "Test-mode payment: never matched." : "Live or test isn't stated: not matched." });
      continue;
    }
    if (timeBad.has(`${b.source}:${b.sourceAccount}:${b.exportedAt}`)) {
      payments.push({ ...base, outcome: "exception", confidence: "needs_review", reason: "The export's time is invalid or in the future, so its details aren't trusted: not matched." });
      continue;
    }
    if (minorExponent(currency) === null) {
      exc("unsupported_currency", `Currency "${currency || "none"}" isn't supported (only ${Object.keys(SUPPORTED_CURRENCIES).join(" and ")}). Its amount isn't interpreted or matched.`);
      continue;
    }

    // What PULSE already has under this id. Only a record from the same account and live/test mode is
    // the same payment. A record without that provenance, or from a different account or mode, or two
    // records that both fit, could be a collision or a double entry: a person checks.
    const sameId = recordedByExternal.get(`${b.source}:${p.externalId}`) ?? [];
    const exact = sameId.filter((c) => c.externalAccount === b.sourceAccount && c.externalEnvironment === b.environment);
    const unknownProv = sameId.filter((c) => !(c.externalAccount === b.sourceAccount && c.externalEnvironment === b.environment));
    const recorded = exact.length === 1 && unknownProv.length === 0 ? exact[0] : null;
    const collectionIds = sameId.map((c) => c.id).sort();

    // The provider's status first: a refund, dispute, failure or pending state is never hidden behind
    // "already recorded", even when the id, amount and currency all still match.
    if (p.kind === "refund" || p.status === "refunded" || p.status === "disputed") {
      exc("refund_or_dispute", `A ${p.kind === "refund" ? "refund" : p.status === "refunded" ? "refunded payment" : "disputed payment"} in ${label(b.source)}${sameId.length ? ", and PULSE has a payment recorded under this id" : ""}. Refunds and disputes are always checked by a person.`, { accountId: sameId[0]?.accountId, collectionIds });
      continue;
    }
    if (p.status !== "succeeded") {
      if (sameId.length) {
        exc("recorded_payment_status_changed", `PULSE has this payment recorded, but ${label(b.source)} now shows it as ${p.status}. Check it before relying on it.`, { accountId: sameId[0].accountId, collectionIds });
      } else {
        payments.push({ ...base, outcome: "not_money", confidence: "none", reason: `Not collected (${p.status}).` });
      }
      continue;
    }
    if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor <= 0 || !isYmd(p.paidOn)) {
      exc("no_expected_payment", "The amount or date couldn't be read.");
      continue;
    }
    if (exact.length > 1 || (exact.length === 1 && unknownProv.length > 0)) {
      exc("recorded_id_duplicate", `PULSE has more than one payment recorded under this ${label(b.source)} id. Check none is a duplicate before relying on either.`, { accountId: sameId[0].accountId, collectionIds });
      continue;
    }
    if (!recorded && unknownProv.length > 0) {
      exc("recorded_id_unverified", `PULSE already has a payment with this ${label(b.source)} id, but its provider account or live/test mode is unknown or different. Ids aren't unique, so check it's the same payment before recording anything.`, { accountId: unknownProv[0].accountId, collectionIds: unknownProv.map((c) => c.id).sort() });
      continue;
    }
    if (recorded) {
      if (minorOf(recorded) !== p.amountMinor || recorded.currency.trim().toUpperCase() !== currency) {
        exc("recorded_payment_differs", `Already recorded in PULSE, but ${label(b.source)} now shows a different amount or currency. Check it.`, { accountId: recorded.accountId, collectionIds: [recorded.id] });
      } else {
        payments.push({ ...base, outcome: "already_recorded", confidence: "clear", collectionId: recorded.id, accountId: recorded.accountId, reason: "Already recorded in PULSE (same id, account and live/test mode)." });
      }
      continue;
    }
    // Typed into PULSE by hand without the provider's id: same customer, day, amount and currency.
    const lookalike = usable.find(
      (c) => !c.externalId && c.receivedOn === p.paidOn && minorOf(c) === p.amountMinor && c.currency.trim().toUpperCase() === currency && accountsFor(b, p).ids.includes(c.accountId),
    );
    if (lookalike) {
      exc("possibly_already_recorded", "A payment typed into PULSE has the same customer, day, amount and currency. Check it's the same one before recording anything.", { accountId: lookalike.accountId, collectionIds: [lookalike.id] });
      continue;
    }
    if (!config.sourceAccounts[`${b.source}:${b.sourceAccount}`]) {
      payments.push({ ...base, outcome: "exception", confidence: "needs_review", reason: "The account isn't assigned to a business yet." });
      continue;
    }

    const { ids: accts, by, refIssue } = accountsFor(b, p);
    if (refIssue === "collision") {
      exc("customer_id_collision", `This ${label(b.source)} customer id is also recorded for a different account or live/test mode. Ids aren't assumed unique, so choose the customer by hand.`);
      continue;
    }
    if (refIssue === "unverified") {
      exc("customer_id_unverified", `This ${label(b.source)} customer id is known in PULSE, but not which account or live/test mode it belongs to. Confirm the customer by hand.`);
      continue;
    }
    if (accts.length === 0) {
      exc("unknown_customer", "No PULSE customer has this email or customer id.");
      continue;
    }
    if (accts.length > 1) {
      exc("ambiguous_customer", "More than one PULSE customer matches. Choose which one by hand.");
      continue;
    }
    const accountId = accts[0];
    const sourceBusiness = config.sourceAccounts[`${b.source}:${b.sourceAccount}`];
    const near = expected.filter((x) => x.accountId === accountId && !claimed.has(x.id) && inWindow(p.paidOn, x.dueOn));
    const otherBusiness = near.filter((x) => x.business !== null && x.business !== sourceBusiness);
    const open = near.filter((x) => !otherBusiness.includes(x));
    if (otherBusiness.some((x) => x.currency === currency && x.amountMinor === p.amountMinor)) {
      exc("business_mismatch", `A bill of another business fits this payment, but the ${label(b.source)} account is assigned to ${sourceBusiness}. Check which business it belongs to.`, { accountId, expectedIds: otherBusiness.map((x) => x.id).sort() });
      continue;
    }
    const exactBills = open.filter((x) => x.currency === currency && x.amountMinor === p.amountMinor);
    if (exactBills.some((x) => blocked.has(x.id))) {
      exc("bill_in_review", "A bill this payment fits is already in review (a recorded payment might be for it). Settle that first.", { accountId, expectedIds: exactBills.map((x) => x.id).sort() });
      continue;
    }
    if (exactBills.length > 1) {
      exc("ambiguous_expected", "This payment fits more than one bill. Choose which one by hand.", { accountId, expectedIds: exactBills.map((x) => x.id).sort() });
      continue;
    }
    if (exactBills.length === 1) {
      const x = exactBills[0];
      claimed.add(x.id);
      x.outcome = "seen_in_source";
      x.payment = { source: b.source, sourceAccount: b.sourceAccount, externalId: p.externalId };
      suggestedMinor[currency] = (suggestedMinor[currency] ?? 0) + p.amountMinor;
      const how = by.get(accountId)!;
      payments.push({
        ...base,
        outcome: "suggested_match",
        confidence: "clear",
        identifiedBy: how.size === 2 ? "customer_id_and_email" : how.has("customer_id") ? "customer_id" : "email",
        accountId,
        expectedId: x.id,
        reason: "One clear match. Record it, then a founder confirms it.",
      });
      continue;
    }
    if (open.some((x) => x.currency !== currency)) {
      exc("currency_differs", "A bill is due around then, but in a different currency. Nothing is converted.", { accountId, expectedIds: open.map((x) => x.id).sort() });
    } else if (open.length > 0) {
      exc("amount_differs", "A bill is due around then, but for a different amount (partial payment, discount or price change?).", { accountId, expectedIds: open.map((x) => x.id).sort() });
    } else {
      exc("no_expected_payment", "PULSE wasn't expecting a payment from this customer around this date.", { accountId });
    }
  }

  // The same money in both Stripe and Whop (same customer, day, amount and currency): flag, don't count twice.
  const matched = payments.filter((r) => r.outcome === "suggested_match" || r.outcome === "already_recorded" || r.outcome === "exception");
  for (let i = 0; i < matched.length; i++) {
    for (let j = i + 1; j < matched.length; j++) {
      const a = matched[i];
      const c = matched[j];
      if (a.source !== c.source && a.accountId && a.accountId === c.accountId && a.paidOn === c.paidOn && a.amountMinor === c.amountMinor && a.currency === c.currency) {
        exceptions.push({
          code: "possible_cross_source_duplicate",
          accountId: a.accountId,
          message: `The same amount was paid on ${a.paidOn} in both ${label(a.source)} (${a.externalId}) and ${label(c.source)} (${c.externalId}). Check it isn't the same payment seen twice.`,
        });
      }
    }
  }

  // Bills a payment in review might be for: never "no match found", never "not due" in silence.
  const reviewing = new Set([...blocked, ...exceptions.flatMap((e) => e.expectedIds ?? [])]);
  for (const x of expected) if (x.outcome === "not_due" && reviewing.has(x.id)) x.outcome = "in_review";

  // Bills nothing was found for. "No match found" needs evidence the money didn't arrive anywhere it could have:
  // the bill's business is known, a founder has verified the full list of live accounts that business
  // takes payments through (never inferred from the files supplied), and every account on that list
  // has a supplied live export, assigned to that business, with a usable export time, that covers
  // from the window's start to within staleAfterDays of the check (so a late payment would be in it). An export can't cover days after it was made, so its last full day counts at
  // most. Anything short of that is "not covered", with the reason.
  const coveredTo = (s: SourceStatus) => {
    const at = instantMs(s.exportedAt);
    if (s.timeIssue !== null || at === null || !s.coversTo) return null;
    return Math.min(dayNum(s.coversTo), Math.floor(at / DAY) - 1);
  };
  const inventory = new Map<string, NonNullable<ReconcileConfig["accountInventory"]>[number]>();
  const doubled = new Set<string>();
  for (const inv of config.accountInventory ?? []) {
    if (inventory.has(inv.business)) doubled.add(inv.business);
    else inventory.set(inv.business, inv);
  }
  const coverageGap = (x: ExpectedPayment, from: number, to: number): string | null => {
    if (!x.business) return "The sale's business isn't known, so it isn't known which accounts to check.";
    if (doubled.has(x.business)) return `${x.business} has more than one account list; it's unclear which is right.`;
    const inv = inventory.get(x.business);
    if (!inv || !inv.verified) return `No verified list of ${x.business}'s live payment accounts, so a payment could be in an account not supplied.`;
    if (inv.accounts.length === 0) return `${x.business}'s account list is empty.`;
    for (const want of inv.accounts) {
      const exports = sources.filter((s) => s.source === want.source && s.sourceAccount === want.sourceAccount && s.environment === "live" && s.business === x.business);
      if (exports.length === 0) return `No live export assigned to ${x.business} was supplied for ${label(want.source)} account ${want.sourceAccount}.`;
      const ok = exports.some((s) => { const end = coveredTo(s); return s.coversFrom !== null && end !== null && dayNum(s.coversFrom) <= from && end >= to; });
      if (!ok) return `The ${label(want.source)} export for ${want.sourceAccount} doesn't cover from the window's start to within ${staleAfter} days of this check (a late payment could be missing), or its export time is unknown.`;
    }
    return null;
  };
  // Anything that could be this bill's money, at any date and in any account: an unsettled payment from
  // the same customer, of any amount or currency (late, early, partial, split, other currency); an
  // unsettled payment of the same amount, in any currency, from a customer not identified (unknown,
  // ambiguous, test or unassigned account); or a payment recorded in PULSE for this customer (typed in,
  // or paid outside the providers), of any amount or currency, that isn't tied to a bill.
  const attributedCollections = new Set(expected.map((e) => e.collectionId).filter(Boolean));
  const possiblePayment = (x: ExpectedPayment): string | null => {
    const p = payments.find((r) => r.outcome !== "suggested_match" && r.outcome !== "already_recorded" && r.outcome !== "not_money" &&
      (r.accountId === x.accountId || (r.accountId === undefined && r.amountMinor === x.amountMinor)));
    if (p) return `${label(p.source)} payment ${p.externalId} (${p.paidOn}) isn't settled and could be for this bill.`;
    const c = usable.find((c) => c.accountId === x.accountId && !attributedCollections.has(c.id));
    if (c) return `A payment recorded in PULSE on ${c.receivedOn} isn't tied to a bill and could be for this one.`;
    return null;
  };
  for (const x of expected) {
    if (x.outcome !== "not_due") continue;
    const due = dayNum(x.dueOn);
    if (due + after >= today) continue; // not due yet, or still inside its payment window
    // Exports must reach past the window, up to the last few days, so a late payment would show.
    const gap = coverageGap(x, due - before, Math.max(due + after, today - staleAfter - 1));
    if (gap !== null) {
      x.outcome = "not_covered";
      x.coverageNote = gap;
      continue;
    }
    const maybe = possiblePayment(x);
    if (maybe) {
      x.outcome = "in_review";
      x.coverageNote = maybe;
      continue;
    }
    x.outcome = "no_match_found";
    x.coverageNote = `No matching payment found in the covered period stated for each listed account (from the window's start to within ${staleAfter} days of this check). Not proof it's unpaid: other payments, the last few days, and payments outside Stripe and Whop aren't proven absent.`;
  }

  return { asOf: config.asOf, asOfInstant, sources, expected, payments, exceptions, suggestedMinor };
}

const label = (s: Source) => (s === "stripe" ? "Stripe" : "Whop");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
