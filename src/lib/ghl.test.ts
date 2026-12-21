import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GHL_CONTACT_FIELDS,
  GHL_MAX_EMAIL,
  GHL_MAX_ID,
  GHL_MAX_RECORDS,
  GHL_PROPOSED_SCOPES,
  pagesLookIntact,
  draftFromGhl,
  pagingPlan,
  proposeFromGhl,
  TRUSTED_PULSE_SNAPSHOTS_AVAILABLE,
  type PulseSnapshot,
  readSnapshot,
  type GhlSnapshot,
  type PulseAccountRef,
  type PulseDealRef,
  type SubAccountMap,
} from "./ghl";

// Synthetic only: no HighLevel calls, tokens or real records anywhere in these tests.
const fx: GhlSnapshot = JSON.parse(readFileSync(new URL("./__fixtures__/ghl/synthetic-snapshot.json", import.meta.url), "utf8"));
const NOW = "2027-03-15T12:00:00Z";
const MAP: SubAccountMap = { loc_SYNTHETIC_1: { business: "DEMO", verified: true } };
const read = (o: Partial<GhlSnapshot> = {}, now = NOW, map = MAP) => readSnapshot({ ...fx, ...o }, { now, subAccounts: map });
const codes = (r: { issues: { code: string }[] }) => r.issues.map((i) => i.code);
const accounts: PulseAccountRef[] = [
  { id: "acc-ava", business: "DEMO", emails: ["ava@example.test"] },
  { id: "acc-ben", business: "DEMO", emails: ["Ben@Example.test"] },
  { id: "acc-cy1", business: "DEMO", emails: ["shared@example.test"] },
  { id: "acc-cy2", business: "DEMO", emails: ["shared@example.test"] },
];
const whole = (a: unknown[], d: unknown[]) => ({ assertedComplete: true, scope: "all_businesses" as const, othersRuledOut: false, revision: null, accounts: a, deals: d });
const deals: PulseDealRef[] = [
  { id: "deal-ava", accountId: "acc-ava", stage: "won", ghl: { locationId: "loc_SYNTHETIC_1", opportunityId: "o_SYN_AVA" } },
  { id: "deal-ben", accountId: "acc-ben", stage: "won", ghl: { locationId: "loc_SYNTHETIC_1", opportunityId: "o_SYN_BEN" } },
];

describe("scope and fields", () => {
  it("proposes read-only scopes only", () => {
    expect([...GHL_PROPOSED_SCOPES]).toEqual(["contacts.readonly", "opportunities.readonly"]);
    expect(GHL_PROPOSED_SCOPES.some((s) => /write/.test(s))).toBe(false);
  });
  it("refuses a snapshot taken with write access or without the read scopes", () => {
    expect(read({ grantedScopes: [...GHL_PROPOSED_SCOPES, "contacts.write"] })).toMatchObject({ usable: false, contacts: [] });
    expect(codes(read({ grantedScopes: ["contacts.readonly"] }))).toContain("missing_scope");
  });
  it("keeps only the minimum fields and labels every record with its source", () => {
    const r = read();
    const ava = r.contacts.find((c) => c.id === "c_SYN_AVA")!;
    expect(Object.keys(ava).sort()).toEqual([...GHL_CONTACT_FIELDS, "source"].sort());
    expect(ava.email).toBe("ava@example.test");
    expect(ava.source).toEqual({ system: "ghl", locationId: "loc_SYNTHETIC_1", fetchedAt: "2027-03-15T10:00:00Z", business: "DEMO", fresh: true });
    expect(JSON.stringify(r).includes("555 0100")).toBe(false); // phone dropped
    expect(JSON.stringify(r).includes("monetaryValue")).toBe(false);
  });
  it("plans paging past the 10,000 search cap with searchAfter", () => {
    expect(pagingPlan(9_999, 100)).toEqual({ pages: 100, reachableByPage: 9_999, needsSearchAfter: false });
    expect(pagingPlan(12_000, 100)).toEqual({ pages: 100, reachableByPage: 10_000, needsSearchAfter: true });
  });
});

describe("freshness: explicit instants only", () => {
  const f = (fetchedAt: string, now = NOW) => read({ fetchedAt }, now).freshness;
  it("ages a snapshot against the reference instant, across timezones", () => {
    expect(f("2027-03-15T10:00:00Z")).toMatchObject({ timeIssue: null, ageHours: 2, fresh: true });
    expect(f("2027-03-15T06:00:00-04:00")).toMatchObject({ timeIssue: null, ageHours: 2, fresh: true }); // 10:00Z
    expect(f("2027-03-14T12:00:00Z")).toMatchObject({ ageHours: 24, fresh: true }); // the boundary
    expect(f("2027-03-14T11:59:59Z")).toMatchObject({ ageHours: 24, fresh: true });
    expect(f("2027-03-14T11:00:00Z")).toMatchObject({ ageHours: 25, fresh: false });
    expect(f(NOW)).toMatchObject({ ageHours: 0, fresh: true });
  });
  it("never treats a future fetch as fresh, and never clamps it to zero", () => {
    for (const t of ["2027-03-15T12:00:01Z", "2027-03-15T09:00:00-04:00", "2099-01-01T00:00:00Z"]) {
      expect(f(t)).toMatchObject({ timeIssue: "future", ageHours: null, fresh: false });
    }
  });
  it("treats missing, zone-less or invalid fetch times as unknown", () => {
    for (const t of ["", "2027-03-15T10:00:00", "2027-03-15", "2027-02-30T10:00:00Z", "soon"]) {
      expect(f(t)).toMatchObject({ timeIssue: "fetch_time_invalid", ageHours: null, fresh: false });
    }
  });
  it("treats a missing, zone-less or invalid reference time as unknown (no NaN)", () => {
    for (const now of ["", "2027-03-15T12:00:00", "not a time"]) {
      const fr = f("2027-03-15T10:00:00Z", now);
      expect(fr).toMatchObject({ timeIssue: "reference_invalid", ageHours: null, fresh: false });
      expect(codes(read({}, now))).toContain("fetch_time_unknown");
    }
  });
});

describe("completeness: nothing dropped silently", () => {
  it("marks the read incomplete when the reader didn't confirm completeness", () => {
    expect(read({ complete: false })).toMatchObject({ complete: false });
  });
  it("marks it incomplete when a row is unreadable or from another sub-account", () => {
    expect(read({ contacts: [...fx.contacts, { email: "x@example.test" }] }).complete).toBe(false);
    const wrong = read({ contacts: [...fx.contacts, { id: "c_SYN_OTHER", locationId: "loc_SYNTHETIC_2", email: "o@example.test" }] });
    expect(wrong.complete).toBe(false);
    expect(wrong.contacts.some((c) => c.id === "c_SYN_OTHER")).toBe(false);
  });
  it("marks it incomplete when the list passes the record cap, instead of cutting it silently", () => {
    const many = Array.from({ length: GHL_MAX_RECORDS + 1 }, (_, i) => ({ id: `c_SYN_${i}`, locationId: "loc_SYNTHETIC_1" }));
    const r = read({ contacts: many });
    expect(r.complete).toBe(false);
    expect(codes(r)).toContain("truncated");
  });
  it("drops both copies of a duplicated id and marks the read incomplete", () => {
    const r = read({ contacts: [...fx.contacts, { id: "c_SYN_BEN", locationId: "loc_SYNTHETIC_1", email: "other@example.test" }] });
    expect(r.contacts.some((c) => c.id === "c_SYN_BEN")).toBe(false);
    expect(r.complete).toBe(false);
    expect(codes(r)).toContain("duplicate_ghl_id");
  });
});

describe("proposals: only from a whole, fresh, verified read, within its business", () => {
  it("links a contact by exact email, unique on both sides, and never writes", () => {
    const p = draftFromGhl(read(), whole(accounts, deals));
    expect(p.withheld).toBe(null);
    expect(p.contactLinks).toEqual([
      { ghlContactId: "c_SYN_AVA", accountId: "acc-ava", by: "email" },
      { ghlContactId: "c_SYN_BEN", accountId: "acc-ben", by: "email" },
    ]);
    expect(codes(p)).toContain("email_matches_several_accounts");
    expect(codes(p)).toContain("email_matches_no_account");
  });
  it("shows a status difference for review without changing PULSE", () => {
    const p = draftFromGhl(read(), whole(accounts, deals));
    expect(p.statusDifferences).toEqual([{ dealId: "deal-ben", ghlOpportunityId: "o_SYN_BEN", pulseStage: "won", ghlStatus: "open" }]);
    expect(deals[1].stage).toBe("won");
  });
  it("withholds every proposal from incomplete, stale, unknown-age, unmapped or unverified reads", () => {
    const cases = [
      read({ complete: false }),
      read({ fetchedAt: "2027-03-13T00:00:00Z" }),
      read({ fetchedAt: "2027-03-16T00:00:00Z" }),
      read({}, "nope"),
      read({}, NOW, {}),
      read({}, NOW, { loc_SYNTHETIC_1: { business: "DEMO", verified: false } }),
      read({ grantedScopes: ["contacts.readonly", "contacts.write", "opportunities.readonly"] }),
    ];
    for (const r of cases) {
      const p = draftFromGhl(r, whole(accounts, deals));
      expect(p.contactLinks).toEqual([]);
      expect(p.statusDifferences).toEqual([]);
      expect(typeof p.withheld).toBe("string");
    }
  });
  it("never links across businesses, or to a customer whose business is unknown", () => {
    const other: PulseAccountRef[] = [{ id: "acc-demob", business: "DEMOB", emails: ["ava@example.test"] }, { id: "acc-none", business: null, emails: ["ben@example.test"] }];
    const p = draftFromGhl(read(), whole(other, []));
    expect(p.contactLinks).toEqual([]);
    expect(codes(p).filter((c) => c === "email_in_other_business")).toHaveLength(2);
    // Even alongside a same-business customer, the other-business owner sends it to review.
    const both = draftFromGhl(read(), whole([accounts[0], other[0]], []));
    expect(both.contactLinks.some((l) => l.ghlContactId === "c_SYN_AVA")).toBe(false);
  });
  it("links nothing for an email two GHL contacts share", () => {
    const r = read({ contacts: [...fx.contacts, { id: "c_SYN_AVA2", locationId: "loc_SYNTHETIC_1", email: "ava@example.test" }] });
    const p = draftFromGhl(r, whole(accounts, []));
    expect(p.contactLinks.some((l) => l.accountId === "acc-ava")).toBe(false);
    expect(codes(p)).toContain("duplicate_ghl_email");
  });
  it("flags a deal tied to an opportunity missing from the read, rather than calling it closed or gone", () => {
    const p = draftFromGhl(read({ opportunities: fx.opportunities.filter((o) => (o as { id: string }).id !== "o_SYN_AVA") }), whole(accounts, deals));
    expect(codes(p)).toContain("opportunity_not_found");
  });
  it("ignores deals tied to another sub-account", () => {
    const p = draftFromGhl(read(), whole(accounts, [{ ...deals[1], ghl: { locationId: "loc_SYNTHETIC_2", opportunityId: "o_SYN_BEN" } }]));
    expect(p.statusDifferences).toEqual([]);
  });
  it("has no write path and no network call", () => {
    const src = readFileSync(new URL("./ghl.ts", import.meta.url), "utf8");
    for (const api of ["fetch(", "XMLHttpRequest", "WebSocket", "import(", "method:", "POST", "PUT", "DELETE"]) expect(src.includes(api)).toBe(false);
  });
});

describe("identities are never shortened into other identities", () => {
  const C = (o: Record<string, unknown>) => ({ locationId: "loc_SYNTHETIC_1", ...o });
  it("holds back an overlong id instead of cutting it to a prefix another record has", () => {
    const base = "c_" + "x".repeat(GHL_MAX_ID - 2); // exactly at the limit: kept
    const longer = base + "TAIL"; // would collide with `base` if cut
    const r = read({ contacts: [C({ id: base, email: "p1@example.test" }), C({ id: longer, email: "p2@example.test" })] });
    expect(r.contacts.map((c) => c.id)).toEqual([base]);
    expect(r.complete).toBe(false);
    expect(codes(r)).toContain("unreadable_record");
  });
  it("holds back overlong or malformed sub-account ids and contact ids on opportunities", () => {
    const loc = "loc_SYNTHETIC_1" + "9".repeat(GHL_MAX_ID);
    expect(read({ contacts: [C({ id: "c1", locationId: loc })] }).complete).toBe(false);
    expect(read({ contacts: [C({ id: "c 1" })] }).contacts).toEqual([]);
    expect(read({ contacts: [C({ id: 42 })] }).contacts).toEqual([]);
    const o = read({ opportunities: [{ id: "o1", locationId: "loc_SYNTHETIC_1", status: "open", contactId: "c".repeat(GHL_MAX_ID + 1) }] });
    expect(o.opportunities).toEqual([]);
    expect(o.complete).toBe(false);
    const snap = read({ locationId: "loc_" + "z".repeat(GHL_MAX_ID) });
    expect(snap.usable).toBe(false);
  });
  it("holds back an overlong or malformed email, so it can't match a different customer", () => {
    const local = "a".repeat(GHL_MAX_EMAIL - "@example.test".length);
    const atLimit = `${local}@example.test`;
    expect(atLimit.length).toBe(GHL_MAX_EMAIL);
    const ok = read({ contacts: [C({ id: "c1", email: atLimit })] });
    expect(ok.contacts[0].email).toBe(atLimit);
    for (const email of [`${local}b@example.test`, "not-an-email", "two words@example.test"]) {
      const r = read({ contacts: [C({ id: "c1", email })] });
      expect(r.contacts).toEqual([]);
      expect(r.complete).toBe(false);
    }
  });
  it("matches PULSE emails exactly (case aside), never by prefix", () => {
    const r = read({ contacts: [C({ id: "c1", email: "ava@example.test" })] });
    const p = draftFromGhl(r, whole([{ id: "acc-long", business: "DEMO", emails: ["ava@example.testing"] }, { id: "acc-pre", business: "DEMO", emails: ["ava@example.tes"] }], []));
    expect(p.contactLinks).toEqual([]);
  });
  it("uses the sub-account mapping only on an exact id", () => {
    const r = read({}, NOW, { loc_SYNTHETIC: { business: "DEMO", verified: true }, "loc_SYNTHETIC_1 ": { business: "DEMO", verified: true } });
    expect(r.business).toBe(null);
    expect(draftFromGhl(r, whole(accounts, deals)).withheld).toBe("The sub-account's business isn't verified.");
  });
});

describe("the PULSE side must be a complete, consistent, readable set", () => {
  const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `acc-${from + i}` }));
  it("accepts contiguous pages that add up to an unchanged total", () => {
    expect(pagesLookIntact([{ offset: 0, rows: rows(2), total: 3 }, { offset: 2, rows: rows(1, 2), total: 3 }], 3)).toMatchObject({ intact: true, proof: false });
  });
  it("refuses a missing page, overlap, changing totals, a changed recount, or a repeated id", () => {
    expect(pagesLookIntact([{ offset: 0, rows: rows(2), total: 4 }, { offset: 3, rows: rows(1, 3), total: 4 }], 4).reason).toBe("A page is missing.");
    expect(pagesLookIntact([{ offset: 0, rows: rows(2), total: 3 }, { offset: 1, rows: rows(2, 1), total: 3 }], 3).intact).toBe(false);
    expect(pagesLookIntact([{ offset: 0, rows: rows(2), total: 3 }, { offset: 2, rows: rows(1, 2), total: 4 }], 4).reason).toBe("The total changed while loading.");
    expect(pagesLookIntact([{ offset: 0, rows: rows(3), total: 3 }], 4).reason).toBe("The records changed while loading.");
    expect(pagesLookIntact([{ offset: 0, rows: [{ id: "a" }, { id: "a" }], total: 2 }], 2).intact).toBe(false);
    expect(pagesLookIntact([{ offset: 0, rows: rows(2), total: 5 }], 5).intact).toBe(false); // capped page
    expect(pagesLookIntact([], 0).intact).toBe(false);
  });
  it("withholds every proposal when PULSE's load isn't proven complete", () => {
    const p = draftFromGhl(read(), { ...whole(accounts, deals), assertedComplete: false });
    expect(p).toMatchObject({ contactLinks: [], statusDifferences: [] });
    expect(p.withheld).toContain("PULSE's own records");
    expect(codes(p)).toContain("pulse_snapshot_incomplete");
    expect(codes(p).includes("email_matches_no_account")).toBe(false); // no absence claims from a partial set
  });
  it("sees a same-email customer in another business only because the load covers every business", () => {
    const p = draftFromGhl(read(), whole([...accounts, { id: "acc-demob", business: "DEMOB", emails: ["ava@example.test"] }], []));
    expect(p.contactLinks.some((l) => l.ghlContactId === "c_SYN_AVA")).toBe(false);
    expect(codes(p)).toContain("email_in_other_business");
  });
  it("withholds when the load covers only the mapped business and a same-email customer elsewhere was left out", () => {
    // PULSE really holds a DEMOB customer with c_SYN_AVA's email; seen, it blocks the link.
    const demob = { id: "acc-demob", business: "DEMOB", emails: ["ava@example.test"] };
    const seen = draftFromGhl(read(), whole([...accounts, demob], deals));
    expect(seen.contactLinks.some((l) => l.ghlContactId === "c_SYN_AVA")).toBe(false);
    expect(codes(seen)).toContain("email_in_other_business");
    // Same DEMO rows, wrongly presented as everything: the link would slip through. That's why scope matters.
    expect(draftFromGhl(read(), whole(accounts, deals)).contactLinks.some((l) => l.ghlContactId === "c_SYN_AVA")).toBe(true);
    // Honestly labelled as a DEMO-only load (the DEMOB duplicate omitted): nothing is proposed.
    const demoOnly = { ...whole(accounts, deals), scope: "these_businesses" as const };
    const p = draftFromGhl(read(), demoOnly);
    expect(p.contactLinks).toEqual([]);
    expect(p.statusDifferences).toEqual([]);
    expect(p.withheld).toContain("PULSE's own records");
    expect(codes(p)).toContain("pulse_snapshot_incomplete");
    expect(codes(p).includes("email_matches_no_account")).toBe(false);
    // A caller-set flag alone isn't treated as evidence unless it's literally true; a missing scope is refused.
    expect(draftFromGhl(read(), { ...demoOnly, othersRuledOut: "yes" as unknown as boolean }).contactLinks).toEqual([]);
    expect(draftFromGhl(read(), { assertedComplete: true, accounts, deals } as unknown as Parameters<typeof proposeFromGhl>[1]).contactLinks).toEqual([]);
  });
  it("holds malformed PULSE records for review without throwing or shortening", () => {
    const bad = [
      { id: "acc-x", business: "DEMO", emails: ["a".repeat(300) + "@example.test"] },
      { id: "acc-y", business: "DEMO", emails: "ava@example.test" },
      { id: 7, business: "DEMO", emails: [] },
      null,
      { id: "acc-z", business: "DEMO", emails: ["not an email"] },
    ];
    for (const b of bad) {
      const p = draftFromGhl(read(), whole([...accounts, b], deals));
      expect(p.contactLinks).toEqual([]);
      expect(codes(p)).toContain("pulse_record_unreadable");
    }
    const dup = draftFromGhl(read(), whole([...accounts, accounts[0]], []));
    expect(dup.withheld).toContain("PULSE's own records");
    const badDeal = draftFromGhl(read(), whole(accounts, [{ id: "d1", accountId: "acc-ava", stage: "won", ghl: { locationId: "loc_SYNTHETIC_1", opportunityId: "o".repeat(200) } }]));
    expect(badDeal.statusDifferences).toEqual([]);
    expect(codes(badDeal)).toContain("pulse_record_unreadable");
  });
});

describe("same counts aren't proof: proposals need a trusted snapshot", () => {
  const page = (offset: number, rows: unknown[], total: number) => ({ offset, rows, total });
  it("can't see an edit to a row already read: counts and ids match, so it says 'intact' but never 'proof'", () => {
    // Page 1 read acc-ava with her old email; before page 2, she changed it to Ben's. Same count, same ids.
    const before = [{ id: "acc-ava", business: "DEMO", emails: ["ava@example.test"] }, { id: "acc-x", business: "DEMO", emails: [] }];
    const p1 = page(0, before, 3);
    const p2 = page(2, [{ id: "acc-ben", business: "DEMO", emails: ["ben@example.test"] }], 3);
    const check = pagesLookIntact([p1, p2], 3);
    expect(check).toMatchObject({ intact: true, proof: false });
    // The rows as loaded would link c_SYN_AVA to acc-ava, though in the database that email has moved.
    const loaded = whole([...p1.rows, ...p2.rows], []);
    expect(draftFromGhl(read(), loaded).proven).toBe(false);
    const p = proposeFromGhl(read(), loaded);
    expect(p).toMatchObject({ contactLinks: [], statusDifferences: [] });
    expect(p.withheld).toContain("consistent snapshot");
    expect(codes(p)).toContain("pulse_snapshot_unproven");
  });
  it("can't see a delete plus an insert during paging: the total stays the same", () => {
    // acc-old (already read on page 1) was deleted and acc-new (sorting before it) was inserted, so
    // nothing shifted: the load holds a customer that no longer exists and misses one that does.
    const p1 = page(0, [{ id: "acc-old", business: "DEMO", emails: ["ava@example.test"] }], 2);
    const p2 = page(1, [{ id: "acc-ben", business: "DEMO", emails: ["ben@example.test"] }], 2);
    expect(pagesLookIntact([p1, p2], 2)).toMatchObject({ intact: true, proof: false });
    const p = proposeFromGhl(read(), whole([...p1.rows, ...p2.rows], []));
    expect(p.contactLinks).toEqual([]);
    expect(codes(p).includes("email_matches_no_account")).toBe(false); // no absence claim either
  });
  it("treats every caller claim as an assertion: complete, all businesses and others ruled out still withhold", () => {
    expect(TRUSTED_PULSE_SNAPSHOTS_AVAILABLE).toBe(false);
    const claimed = { ...whole(accounts, deals), othersRuledOut: true };
    expect(proposeFromGhl(read(), claimed).withheld).toContain("consistent snapshot");
    // Even a forged revision is ignored while no trusted source exists.
    const forged = { ...claimed, revision: { revision: "r1" } as unknown as PulseSnapshot["revision"] };
    expect(proposeFromGhl(read(), forged).contactLinks).toEqual([]);
    // Malformed records are still reported while withholding.
    expect(codes(proposeFromGhl(read(), whole([null], [])))).toContain("pulse_record_unreadable");
  });
  it("labels drafts as unproven and words absence as 'not in this load'", () => {
    const d = draftFromGhl(read(), whole(accounts, deals));
    expect(d.proven).toBe(false);
    for (const i of d.issues.filter((x) => x.code === "email_matches_no_account")) expect(i.message).toContain("not proven absent");
  });
});
