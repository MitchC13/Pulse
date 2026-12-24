// HighLevel (GHL): read-only, offline foundation. Not connected.
//
// Boundary: GHL is the contact CRM and the communication system. PULSE owns delivery, who owns
// what, and high-level status. So this file only *reads* GHL data that someone already fetched,
// keeps a minimum set of fields, labels every record with where it came from and how fresh it is,
// and *proposes* links and differences for a person to review. It never writes to GHL and never
// changes PULSE: there is no write function here, and nothing calls GHL.
//
// Planned access (not granted): a sub-account (location) token with only
//   contacts.readonly       GET a contact
//   opportunities.readonly  search opportunities
// per HighLevel's docs (marketplace.gohighlevel.com/docs/ghl/contacts/get-contact/ and
// .../opportunities/search-opportunities-advanced/). Known limits from those pages:
// - Opportunity search can lag behind recent changes, so a snapshot is never treated as up to the minute.
// - page × limit is capped at 10,000 results; beyond that the searchAfter cursor is needed.
// - The contact's ETag is weak and doesn't support conditional requests, so a refresh re-reads.
// The payload shapes below are assumptions to check against real (redacted) responses before use.

export const GHL_PROPOSED_SCOPES = ["contacts.readonly", "opportunities.readonly"] as const;
export const GHL_SEARCH_CAP = 10_000;
export const GHL_STALE_AFTER_HOURS = 24;

/** The fields PULSE would keep. Everything else in a GHL payload is dropped on read. */
export const GHL_CONTACT_FIELDS = ["id", "locationId", "firstName", "lastName", "email", "dateUpdated"] as const;
export const GHL_OPPORTUNITY_FIELDS = ["id", "locationId", "name", "status", "pipelineId", "pipelineStageId", "contactId", "lastStatusChangeAt", "updatedAt"] as const;

export type GhlContact = { id: string; locationId: string; firstName: string | null; lastName: string | null; email: string | null; dateUpdated: string | null };
export type GhlOpportunityStatus = "open" | "won" | "lost" | "abandoned" | "unknown";
export type GhlOpportunity = {
  id: string;
  locationId: string;
  name: string | null;
  status: GhlOpportunityStatus;
  pipelineId: string | null;
  pipelineStageId: string | null;
  contactId: string | null;
  lastStatusChangeAt: string | null;
  updatedAt: string | null;
};

/** One read of one sub-account, as fetched by someone else (or a synthetic fixture). */
export type GhlSnapshot = {
  locationId: string;
  /** When it was fetched: ISO date-time with Z or ±hh:mm. Anything else is unknown. */
  fetchedAt: string;
  grantedScopes: string[];
  /** True only when the reader proved it got every record (no cap hit, every page read). */
  complete: boolean;
  contacts: unknown[];
  opportunities: unknown[];
};

/** Which business a GHL sub-account belongs to, and whether a founder has checked that. */
export type SubAccountMap = Record<string, { business: string; verified: boolean }>;

export type Labelled<T> = T & { source: { system: "ghl"; locationId: string; fetchedAt: string; business: string | null; fresh: boolean } };

export type GhlIssueCode =
  | "over_scoped"
  | "missing_scope"
  | "unmapped_sub_account"
  | "unverified_sub_account"
  | "fetch_time_unknown"
  | "stale_snapshot"
  | "incomplete_snapshot"
  | "truncated"
  | "unreadable_record"
  | "wrong_sub_account"
  | "duplicate_ghl_id"
  | "duplicate_ghl_email"
  | "unknown_status"
  | "email_matches_no_account"
  | "email_matches_several_accounts"
  | "email_in_other_business"
  | "opportunity_not_found"
  | "status_differs"
  | "pulse_snapshot_incomplete"
  | "pulse_snapshot_unproven"
  | "pulse_record_unreadable";

export type GhlIssue = { code: GhlIssueCode; message: string; ghlId?: string; accountId?: string; dealId?: string };

// ---------------------------------------------------------------- paging (for the eventual reader)

/** How a full read would page. Past the 10,000 cap, page/limit stops working and searchAfter is required. */
export function pagingPlan(total: number, limit: number): { pages: number; reachableByPage: number; needsSearchAfter: boolean } {
  const l = Math.max(1, Math.min(Math.floor(limit), 500));
  const reachableByPage = Math.min(Math.max(0, total), GHL_SEARCH_CAP);
  return { pages: Math.ceil(reachableByPage / l), reachableByPage, needsSearchAfter: total > GHL_SEARCH_CAP };
}

// ---------------------------------------------------------------- reading a snapshot

/** Most records read from one snapshot; more marks the read truncated (incomplete), never silently cut. */
export const GHL_MAX_RECORDS = 50_000;

/** Display text only (names). Shortening is fine here; it is never used to identify anything. */
const str = (v: unknown, max = 300): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/**
 * An identity value (id, sub-account, email), exactly as given: never shortened or altered beyond
 * surrounding spaces. "absent" when missing; "bad" when overlong, not a string, or holding spaces or
 * control characters, so the record can be held back instead of turning into a different identity.
 */
export const GHL_MAX_ID = 100;
export const GHL_MAX_EMAIL = 254;
function ident(v: unknown, max: number): { ok: string } | "absent" | "bad" {
  if (v === undefined || v === null || v === "") return "absent";
  if (typeof v !== "string") return "bad";
  const t = v.trim();
  if (!t) return "absent";
  if (t.length > max || /[\s\u0000-\u001f\u007f]/.test(t)) return "bad";
  return { ok: t };
}
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const isoOrNull = (v: unknown) => (typeof v === "string" && instantMs(v) !== null ? v : null);
const STATUSES: GhlOpportunityStatus[] = ["open", "won", "lost", "abandoned"];

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
/** Milliseconds for an ISO date-time that states its timezone; null for missing, zone-less or invalid. */
export function instantMs(s: string | null | undefined): number | null {
  if (typeof s !== "string") return null;
  const m = INSTANT.exec(s.trim());
  if (!m) return null;
  const day = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (day.getUTCFullYear() !== +m[1] || day.getUTCMonth() !== +m[2] - 1 || day.getUTCDate() !== +m[3]) return null;
  const t = Date.parse(s.trim());
  return Number.isFinite(t) ? t : null;
}

export type GhlFreshness = {
  fetchedAt: string;
  /** Why the age isn't known: missing/invalid fetch time, missing/invalid reference time, or a fetch after the reference. */
  timeIssue: "fetch_time_invalid" | "reference_invalid" | "future" | null;
  ageHours: number | null;
  fresh: boolean;
  note: string;
};

export type GhlRead = {
  locationId: string;
  usable: boolean;
  /** Every record was read and kept: nothing capped, skipped or dropped, and the reader said it was whole. */
  complete: boolean;
  contacts: Labelled<GhlContact>[];
  opportunities: Labelled<GhlOpportunity>[];
  issues: GhlIssue[];
  freshness: GhlFreshness;
  business: string | null;
  businessVerified: boolean;
};

/**
 * Check a snapshot and keep only the minimum fields. A snapshot taken with any write scope, or
 * without the read scopes, isn't used at all. Records from another sub-account, unreadable records,
 * duplicate ids and anything past the cap are dropped *and* mark the read incomplete, so nothing
 * downstream can claim a record is missing or a match is unique.
 */
export function readSnapshot(s: GhlSnapshot, opts: { now: string; subAccounts: SubAccountMap }): GhlRead {
  const issues: GhlIssue[] = [];
  const locOk = ident(s.locationId, GHL_MAX_ID);
  if (typeof locOk !== "object") {
    const freshness: GhlFreshness = { fetchedAt: String(s.fetchedAt ?? ""), timeIssue: "fetch_time_invalid", ageHours: null, fresh: false, note: "" };
    issues.push({ code: "unreadable_record", message: "The snapshot's sub-account id is missing, overlong or malformed. Not used." });
    return { locationId: String(s.locationId ?? ""), usable: false, complete: false, contacts: [], opportunities: [], issues, freshness, business: null, businessVerified: false };
  }
  const scopes = (Array.isArray(s.grantedScopes) ? s.grantedScopes : []).map((x) => String(x).trim());
  const extra = scopes.filter((x) => !(GHL_PROPOSED_SCOPES as readonly string[]).includes(x));
  const missing = GHL_PROPOSED_SCOPES.filter((x) => !scopes.includes(x));
  if (extra.length) issues.push({ code: "over_scoped", message: `Taken with more access than read-only (${extra.join(", ")}). Not used; re-read with only ${GHL_PROPOSED_SCOPES.join(" and ")}.` });
  if (missing.length) issues.push({ code: "missing_scope", message: `Missing ${missing.join(", ")}. Not used.` });

  const at = instantMs(s.fetchedAt);
  const ref = instantMs(opts.now);
  const timeIssue: GhlFreshness["timeIssue"] = at === null ? "fetch_time_invalid" : ref === null ? "reference_invalid" : at > ref ? "future" : null;
  const ageHours = timeIssue === null ? Math.floor((ref! - at!) / 3_600_000) : null;
  const fresh = ageHours !== null && ageHours <= GHL_STALE_AFTER_HOURS;
  const freshness: GhlFreshness = { fetchedAt: String(s.fetchedAt ?? ""), timeIssue, ageHours, fresh, note: "GHL search can lag recent changes; treat this as of the fetch time at best." };
  if (timeIssue) {
    const why = { fetch_time_invalid: "The fetch time is missing, invalid or has no timezone.", reference_invalid: "The time to compare against is missing, invalid or has no timezone.", future: "The fetch time is later than now." }[timeIssue];
    issues.push({ code: "fetch_time_unknown", message: `${why} Its age is unknown, so it isn't treated as fresh.` });
  } else if (!fresh) {
    issues.push({ code: "stale_snapshot", message: `Fetched ${ageHours} hours ago.` });
  }

  let complete = s.complete === true;
  if (!complete) issues.push({ code: "incomplete_snapshot", message: "The reader didn't confirm it got every record (e.g. the 10,000-result cap). Nothing is called missing or unique." });
  const mapping = Object.prototype.hasOwnProperty.call(opts.subAccounts, s.locationId) ? opts.subAccounts[s.locationId] : null;
  const business = mapping?.business ?? null;
  const businessVerified = mapping?.verified === true;
  if (!mapping) issues.push({ code: "unmapped_sub_account", message: `Sub-account ${s.locationId} isn't assigned to a business yet. Records are listed but not linked.` });
  else if (!businessVerified) issues.push({ code: "unverified_sub_account", message: `Sub-account ${s.locationId} → ${business} hasn't been checked by a founder. Records are listed but not linked.` });

  if (extra.length || missing.length) return { locationId: s.locationId, usable: false, complete: false, contacts: [], opportunities: [], issues, freshness, business, businessVerified };

  const label = { system: "ghl" as const, locationId: s.locationId, fetchedAt: freshness.fetchedAt, business, fresh };
  const read = <T extends { id: string }>(rows: unknown, kind: "contact" | "opportunity", make: (r: Record<string, unknown>, id: string, loc: string) => T | null): T[] => {
    const list = Array.isArray(rows) ? rows : [];
    if (!Array.isArray(rows)) {
      complete = false;
      issues.push({ code: "unreadable_record", message: `The ${kind} list couldn't be read.` });
    }
    if (list.length > GHL_MAX_RECORDS) {
      complete = false;
      issues.push({ code: "truncated", message: `More than ${GHL_MAX_RECORDS.toLocaleString("en-US")} ${kind}s; only the first ${GHL_MAX_RECORDS.toLocaleString("en-US")} were read. The read is incomplete.` });
    }
    const kept: T[] = [];
    for (const raw of list.slice(0, GHL_MAX_RECORDS)) {
      const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
      const idv = ident(r.id, GHL_MAX_ID);
      const locv = ident(r.locationId, GHL_MAX_ID);
      if (typeof idv !== "object" || typeof locv !== "object") {
        complete = false;
        const why = idv === "bad" || locv === "bad" ? "an overlong or malformed id or sub-account" : "no id or sub-account";
        issues.push({ code: "unreadable_record", message: `A ${kind} with ${why} was held back, not shortened. The read is incomplete.` });
        continue;
      }
      const id = idv.ok;
      const loc = locv.ok;
      const bad = make(r, id, loc);
      if (bad === null) {
        complete = false;
        issues.push({ code: "unreadable_record", ghlId: id, message: `A ${kind} with an overlong or malformed identity field was held back, not shortened. The read is incomplete.` });
        continue;
      }
      if (loc !== s.locationId) {
        complete = false;
        issues.push({ code: "wrong_sub_account", ghlId: id, message: `A ${kind} from a different sub-account was in this read and was skipped. The read is incomplete.` });
        continue;
      }
      kept.push(bad);
    }
    // The same id twice: neither copy is trusted.
    const counts = new Map<string, number>();
    for (const k of kept) counts.set(k.id, (counts.get(k.id) ?? 0) + 1);
    for (const [id, n] of [...counts].sort()) {
      if (n > 1) {
        complete = false;
        issues.push({ code: "duplicate_ghl_id", ghlId: id, message: `${n} ${kind}s have id ${id}. Neither is used.` });
      }
    }
    return kept.filter((k) => counts.get(k.id) === 1).sort((x, y) => x.id.localeCompare(y.id));
  };

  const contacts = read<Labelled<GhlContact>>(s.contacts, "contact", (r, id, loc) => {
    const e = ident(r.email, GHL_MAX_EMAIL);
    if (e === "bad" || (typeof e === "object" && !EMAIL.test(e.ok))) return null;
    return {
      id, locationId: loc, firstName: str(r.firstName, 100), lastName: str(r.lastName, 100),
      email: typeof e === "object" ? e.ok.toLowerCase() : null,
      dateUpdated: isoOrNull(r.dateUpdated), source: label,
    };
  });
  const opportunities = read<Labelled<GhlOpportunity>>(s.opportunities, "opportunity", (r, id, loc) => {
    const st = str(r.status, 30)?.toLowerCase() ?? "";
    const status = (STATUSES as string[]).includes(st) ? (st as GhlOpportunityStatus) : "unknown";
    if (status === "unknown") issues.push({ code: "unknown_status", ghlId: id, message: "An opportunity has a status PULSE doesn't know; it's shown as unknown." });
    const contact = ident(r.contactId, GHL_MAX_ID);
    if (contact === "bad") return null;
    return {
      id, locationId: loc, name: str(r.name, 200), status, pipelineId: str(r.pipelineId, 100), pipelineStageId: str(r.pipelineStageId, 100),
      contactId: typeof contact === "object" ? contact.ok : null, lastStatusChangeAt: isoOrNull(r.lastStatusChangeAt), updatedAt: isoOrNull(r.updatedAt), source: label,
    };
  });
  return { locationId: s.locationId, usable: true, complete, contacts, opportunities, issues, freshness, business, businessVerified };
}

// ---------------------------------------------------------------- proposals (never applied here)

/** A PULSE customer, with the business it belongs to. Unknown business: never linked from GHL. */
export type PulseAccountRef = { id: string; business: string | null; emails: string[] };
/** A PULSE deal explicitly tied to a GHL opportunity id *and* sub-account. Ties are never inferred. */
export type PulseDealRef = { id: string; accountId: string; stage: string; ghl?: { locationId: string; opportunityId: string } | null };

/**
 * Proof that PULSE's records were read as ONE consistent snapshot: a single transaction (or a
 * database revision checked before and after) covering every account, email and deal field used
 * here. Only such a proof lets a match be called unique, or a customer absent.
 *
 * Nothing can make one today: the brand below isn't exported and there is no constructor. It is meant
 * to be issued server-side once PULSE has a transactional read (for example one database function that
 * returns every account, email and deal from one statement, with a revision number). Paging checks,
 * recounts and a caller's "complete: true" are assertions, not proof.
 */
declare const trustedSnapshot: unique symbol;
export type TrustedRevision = { readonly [trustedSnapshot]: true; readonly revision: string };
/** False until PULSE can issue a TrustedRevision. While false, proposeFromGhl proposes nothing. */
export const TRUSTED_PULSE_SNAPSHOTS_AVAILABLE = false;

/**
 * The PULSE side, as one load. Uniqueness ("only this customer has that email") and absence ("no
 * customer has it") need a load that covers *every* business (so a same-email customer elsewhere is
 * seen) and a TrustedRevision showing nothing changed while it loaded.
 */
export type PulseSnapshot = {
  /** The caller's claim that nothing was left out. An assertion: necessary, never sufficient. */
  assertedComplete: boolean;
  /**
   * What the load covers. "all_businesses": every PULSE customer and deal, whatever its business.
   * A list limited to some businesses ("these_businesses") can't show that no customer elsewhere has
   * the same email, so it is only usable with `othersRuledOut`.
   */
  scope: "all_businesses" | "these_businesses";
  /**
   * Separate, trustworthy evidence that no customer outside the loaded businesses can share an email
   * with one inside them (for example a verified database-wide uniqueness rule). PULSE has none today,
   * so this stays false; a caller's say-so isn't evidence.
   */
  othersRuledOut: boolean;
  /** Proof of one consistent snapshot. Always null today (see TrustedRevision). */
  revision: TrustedRevision | null;
  accounts: unknown[];
  deals: unknown[];
};

export type PulsePage = { offset: number; rows: unknown[]; total: number | null };
/**
 * Catches *visible* breakage in paged loads: a gap, an overlap, a total that changed between pages, a
 * recount that differs, too few or too many rows, a missing or repeated id. Passing proves nothing:
 * an edit to a row already read, or a delete plus an insert, keeps every count the same while the set
 * read is not the set that exists. So `proof` is always false, and nothing here makes a load trusted.
 */
export function pagesLookIntact(pages: PulsePage[], totalAfter: number | null): { intact: boolean; reason: string | null; proof: false } {
  const no = (reason: string) => ({ intact: false, reason, proof: false as const });
  if (pages.length === 0) return no("Nothing was loaded.");
  const sorted = [...pages].sort((a, b) => a.offset - b.offset);
  const total = sorted[0].total;
  if (total === null || !Number.isSafeInteger(total)) return no("The total wasn't reported.");
  let next = 0;
  const ids = new Set<string>();
  for (const pg of sorted) {
    if (pg.total !== total) return no("The total changed while loading.");
    if (pg.offset !== next) return no(pg.offset > next ? "A page is missing." : "Pages overlap.");
    for (const r of pg.rows) {
      const id = r && typeof r === "object" ? (r as { id?: unknown }).id : undefined;
      if (typeof id !== "string" || ids.has(id)) return no("A row has no id, or an id appears twice.");
      ids.add(id);
    }
    next += pg.rows.length;
  }
  if (next !== total) return no("Fewer or more rows than the total.");
  if (totalAfter !== total) return no("The records changed while loading.");
  return { intact: true, reason: "No visible gaps. Not proof the records were unchanged while loading.", proof: false };
}

/** Reads PULSE-side accounts and deals exactly: anything malformed is reported, never shortened or thrown. */
function readPulse(snap: PulseSnapshot, issues: GhlIssue[]): { ok: boolean; accounts: PulseAccountRef[]; deals: PulseDealRef[] } {
  const covered = snap.scope === "all_businesses" || (snap.scope === "these_businesses" && snap.othersRuledOut === true);
  let ok = snap.assertedComplete === true && covered && Array.isArray(snap.accounts) && Array.isArray(snap.deals);
  const accounts: PulseAccountRef[] = [];
  for (const raw of Array.isArray(snap.accounts) ? snap.accounts : []) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const id = ident(r.id, GHL_MAX_ID);
    const business = r.business === null ? null : ident(r.business, GHL_MAX_ID);
    const emails = Array.isArray(r.emails) ? r.emails.map((e) => ident(e, GHL_MAX_EMAIL)) : null;
    if (typeof id !== "object" || (business !== null && typeof business !== "object") || emails === null || emails.some((e) => e === "bad" || (typeof e === "object" && !EMAIL.test(e.ok)))) {
      ok = false;
      issues.push({ code: "pulse_record_unreadable", accountId: typeof id === "object" ? id.ok : undefined, message: "A PULSE customer record has a malformed id, business or email. Nothing is proposed until it's fixed." });
      continue;
    }
    accounts.push({ id: id.ok, business: business === null ? null : business.ok, emails: emails.filter((e): e is { ok: string } => typeof e === "object").map((e) => e.ok.toLowerCase()) });
  }
  if (new Set(accounts.map((a) => a.id)).size !== accounts.length) {
    ok = false;
    issues.push({ code: "pulse_record_unreadable", message: "A PULSE customer id appears twice. Nothing is proposed until it's fixed." });
  }
  const deals: PulseDealRef[] = [];
  for (const raw of Array.isArray(snap.deals) ? snap.deals : []) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const id = ident(r.id, GHL_MAX_ID);
    const acc = ident(r.accountId, GHL_MAX_ID);
    const g = r.ghl && typeof r.ghl === "object" ? (r.ghl as Record<string, unknown>) : null;
    const gl = g ? ident(g.locationId, GHL_MAX_ID) : null;
    const go = g ? ident(g.opportunityId, GHL_MAX_ID) : null;
    if (typeof id !== "object" || typeof acc !== "object" || typeof r.stage !== "string" || (g && (typeof gl !== "object" || typeof go !== "object"))) {
      ok = false;
      issues.push({ code: "pulse_record_unreadable", dealId: typeof id === "object" ? id.ok : undefined, message: "A PULSE deal record is malformed. Nothing is proposed until it's fixed." });
      continue;
    }
    deals.push({ id: id.ok, accountId: acc.ok, stage: r.stage, ghl: g ? { locationId: (gl as { ok: string }).ok, opportunityId: (go as { ok: string }).ok } : null });
  }
  if (!covered) issues.push({ code: "pulse_snapshot_incomplete", message: "PULSE's records were loaded for some businesses only, with nothing ruling out a customer elsewhere sharing an email. No match can be called unique and no customer absent." });
  if (snap.assertedComplete !== true) issues.push({ code: "pulse_snapshot_incomplete", message: "PULSE's own records weren't even claimed to be complete, so no match can be called unique and no customer absent." });
  return { ok, accounts, deals };
}

export type GhlProposals = {
  /** Empty unless the read is usable, complete, fresh and its sub-account's business is verified. */
  contactLinks: { ghlContactId: string; accountId: string; by: "email" }[];
  statusDifferences: { dealId: string; ghlOpportunityId: string; pulseStage: string; ghlStatus: GhlOpportunityStatus }[];
  /** Why no proposals were made at all, when that's the case. */
  withheld: string | null;
  issues: GhlIssue[];
};

export type GhlDrafts = GhlProposals & { proven: false };

/**
 * The proposals a person may act on. Withheld unless PULSE's records come with a TrustedRevision,
 * which nothing can issue yet: so today this always withholds, whatever the caller claims.
 */
export function proposeFromGhl(read: GhlRead, snap: PulseSnapshot): GhlProposals {
  if (!TRUSTED_PULSE_SNAPSHOTS_AVAILABLE || !snap || snap.revision == null) {
    const issues: GhlIssue[] = [];
    readPulse(snap ?? ({} as PulseSnapshot), issues); // still report malformed records
    issues.push({
      code: "pulse_snapshot_unproven",
      message: "PULSE can't yet read its records as one consistent snapshot. A same-count edit, or a delete plus an insert, while loading would go unseen, so no match is called unique and no customer absent.",
    });
    return { contactLinks: [], statusDifferences: [], withheld: "PULSE's own records aren't proven to be one consistent snapshot.", issues };
  }
  return draftFromGhl(read, snap);
}

/**
 * The matching rules on their own, for tests and for checking the rules offline. NOT proposals:
 * `proven` is always false, links here are only "unique in this load", and an "absent" note means
 * absent from this load. Never shown as a finding.
 *
 * Suggest which GHL contact is which PULSE customer (exact email, unique on both sides, within the
 * sub-account's verified business only) and where GHL's opportunity status disagrees with the PULSE
 * deal it's explicitly tied to. PULSE's own status stays the record; a difference is for a person to
 * look at, never to copy across. Stale, incomplete or unverified reads, on either side, give no
 * proposals at all.
 */
export function draftFromGhl(read: GhlRead, snap: PulseSnapshot): GhlDrafts {
  const issues: GhlIssue[] = [];
  const contactLinks: GhlProposals["contactLinks"] = [];
  const statusDifferences: GhlProposals["statusDifferences"] = [];
  const pulse = readPulse(snap, issues);
  const withheld = !pulse.ok
    ? "PULSE's own records aren't a complete, consistent, readable set."
    : !read.usable
    ? "The read wasn't usable (scopes)."
    : !read.business || !read.businessVerified
      ? "The sub-account's business isn't verified."
      : !read.complete
        ? "The read is incomplete, so no match can be shown to be unique."
        : !read.freshness.fresh
          ? "The read is stale or its age is unknown."
          : null;
  if (withheld) return { contactLinks, statusDifferences, withheld, issues, proven: false };
  const business = read.business!;

  // GHL side: an email on more than one contact links nothing.
  const byEmail = new Map<string, string[]>();
  for (const c of read.contacts) if (c.email) byEmail.set(c.email, [...(byEmail.get(c.email) ?? []), c.id]);
  for (const [, ids] of [...byEmail].sort()) {
    if (ids.length > 1) for (const id of ids) issues.push({ code: "duplicate_ghl_email", ghlId: id, message: "More than one GHL contact has this email. Link by hand." });
  }

  for (const c of read.contacts) {
    if (!c.email || (byEmail.get(c.email)?.length ?? 0) > 1) continue;
    const owners = pulse.accounts.filter((a) => a.emails.includes(c.email!));
    const inBusiness = owners.filter((a) => a.business === business).map((a) => a.id).sort();
    const elsewhere = owners.filter((a) => a.business !== business);
    if (elsewhere.length) {
      issues.push({ code: "email_in_other_business", ghlId: c.id, message: `A PULSE customer outside ${business} (or with no business) has this email. Not linked; check by hand.` });
      continue;
    }
    if (inBusiness.length === 1) contactLinks.push({ ghlContactId: c.id, accountId: inBusiness[0], by: "email" });
    else if (inBusiness.length > 1) issues.push({ code: "email_matches_several_accounts", ghlId: c.id, message: "This contact's email belongs to more than one PULSE customer. Link by hand." });
    else issues.push({ code: "email_matches_no_account", ghlId: c.id, message: `No ${business} customer in this load of PULSE has this contact's email (not proven absent).` });
  }

  const inBusinessAccounts = new Set(pulse.accounts.filter((a) => a.business === business).map((a) => a.id));
  for (const d of [...pulse.deals].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!d.ghl || d.ghl.locationId !== read.locationId) continue;
    if (!inBusinessAccounts.has(d.accountId)) continue;
    const o = read.opportunities.find((x) => x.id === d.ghl!.opportunityId);
    if (!o) {
      issues.push({ code: "opportunity_not_found", dealId: d.id, ghlId: d.ghl.opportunityId, message: "The GHL opportunity this deal is tied to isn't in this read (or was a duplicate). Check the tie." });
      continue;
    }
    if (o.status === "unknown") continue;
    const pulseSays = d.stage === "won" ? "won" : d.stage === "lost" ? "lost" : "open";
    const ghlSays = o.status === "abandoned" ? "lost" : o.status;
    if (pulseSays !== ghlSays) {
      statusDifferences.push({ dealId: d.id, ghlOpportunityId: o.id, pulseStage: d.stage, ghlStatus: o.status });
      issues.push({ code: "status_differs", dealId: d.id, ghlId: o.id, message: `GHL says ${o.status}; PULSE says ${d.stage}. PULSE isn't changed; check which is right.` });
    }
  }
  return { contactLinks, statusDifferences, withheld: null, issues, proven: false };
}
