import { describe, expect, it } from "vitest";
import {
  exportTime,
  formatMinor,
  minorExponent,
  reconcile,
  toMinor,
  type PulseAccount,
  type PulseCollection,
  type PulseEngagement,
  type ProviderPayment,
  type ReconcileConfig,
  type SourceBatch,
} from "./reconcile";

// Small synthetic cases, built inline. Nothing real: example.test addresses and SYN ids only.
const ACCT = "acct_synthetic_main";
const acc: PulseAccount = { id: "acc-a", name: "Synthetic A", emails: ["a@example.test"] };
const eng = (o: Partial<PulseEngagement> = {}): PulseEngagement => ({
  id: "eng-a", accountId: "acc-a", offerId: "o", billing: "one_time", soldAmount: 100, currency: "USD", startDate: "2027-02-01", status: "active", business: "DEMO", ...o,
});
const col = (o: Partial<PulseCollection> = {}): PulseCollection => ({
  id: "col-1", accountId: "acc-a", engagementId: "eng-a", amount: 100, currency: "USD", receivedOn: "2027-02-01", status: "confirmed",
  externalSource: null, externalId: null, externalAccount: null, externalEnvironment: null, ...o,
});
const pay = (o: Partial<ProviderPayment> = {}): ProviderPayment => ({
  externalId: "ch_SYN_1", kind: "payment", status: "succeeded", amountMinor: 10000, currency: "USD", paidOn: "2027-02-01", customerEmail: "a@example.test", ...o,
});
const batch = (payments: ProviderPayment[], o: Partial<SourceBatch> = {}): SourceBatch => ({
  source: "stripe", sourceAccount: ACCT, environment: "live", exportedAt: "2027-03-14T12:00:00Z", coversFrom: "2027-01-01", coversTo: "2027-03-14", payments, ...o,
});
type Inventory = NonNullable<ReconcileConfig["accountInventory"]>;
const run = (x: { engagements?: PulseEngagement[]; collections?: PulseCollection[]; batches?: SourceBatch[]; asOfInstant?: string | null; asOf?: string; sourceAccounts?: Record<string, string>; inventory?: Inventory }) =>
  reconcile(
    { accounts: [acc], engagements: x.engagements ?? [eng()], collections: x.collections ?? [], batches: x.batches ?? [batch([])] },
    {
      asOf: x.asOf ?? "2027-03-15", asOfInstant: x.asOfInstant === undefined ? "2027-03-15T12:00:00Z" : x.asOfInstant,
      sourceAccounts: x.sourceAccounts ?? { [`stripe:${ACCT}`]: "DEMO" },
      accountInventory: x.inventory === undefined ? [{ business: "DEMO", verified: true, accounts: [{ source: "stripe", sourceAccount: ACCT }] }] : x.inventory,
    },
  );
const codes = (r: ReturnType<typeof run>) => r.exceptions.map((e) => e.code);

describe("money: exact, and only in supported currencies", () => {
  it("knows only two-decimal USD and CAD", () => {
    expect([minorExponent("usd"), minorExponent("CAD"), minorExponent("JPY"), minorExponent("KWD"), minorExponent("XXX"), minorExponent("")]).toEqual([2, 2, null, null, null, null]);
  });
  it("converts by digits, never by floating-point multiplication", () => {
    expect(toMinor("997.50", "USD")).toBe(99750);
    expect(toMinor(997.5, "USD")).toBe(99750);
    expect(toMinor(19.99, "CAD")).toBe(1999); // 19.99 * 100 is 1998.9999999999998 in floating point
    expect(toMinor(1.1, "USD")).toBe(110);
    expect(toMinor("0", "USD")).toBe(0);
  });
  it("refuses amounts it can't read exactly instead of rounding", () => {
    expect(toMinor(0.1 + 0.2, "USD")).toBe(null); // 0.30000000000000004
    expect(toMinor(1.005, "USD")).toBe(null);
    expect(toMinor("1.005", "USD")).toBe(null);
    expect(toMinor("1,000.00", "USD")).toBe(null);
    expect(toMinor("-5.00", "USD")).toBe(null);
    expect(toMinor(1e21, "USD")).toBe(null);
    expect(toMinor(Number.NaN, "USD")).toBe(null);
  });
  it("refuses zero-, three-decimal and unknown currencies", () => {
    expect(toMinor("1000", "JPY")).toBe(null);
    expect(toMinor("1.000", "KWD")).toBe(null);
    expect(toMinor("1.00", "ABC")).toBe(null);
  });
  it("formats minor units exactly, and unsupported currencies raw", () => {
    expect(formatMinor(123456789, "USD")).toBe("USD 1,234,567.89");
    expect(formatMinor(5, "cad")).toBe("CAD 0.05");
    expect(formatMinor(1000, "JPY")).toContain("not supported");
  });
  it("sends payments in other currencies to review without interpreting the amount", () => {
    for (const currency of ["JPY", "KWD", "XYZ", ""]) {
      const r = run({ batches: [batch([pay({ currency, amountMinor: 10000 })])] });
      expect(r.payments[0]).toMatchObject({ outcome: "exception", confidence: "needs_review" });
      expect(codes(r)).toContain("unsupported_currency");
      expect(r.suggestedMinor).toEqual({});
    }
  });
  it("flags a sale it can't bill exactly, and never calls it unpaid", () => {
    const r = run({ engagements: [eng({ currency: "JPY", soldAmount: 1000 }), eng({ id: "eng-b", soldAmount: 0.1 + 0.2 })] });
    expect(r.expected).toEqual([]);
    expect(r.exceptions.filter((e) => e.code === "unsupported_currency").map((e) => e.engagementId)).toEqual(["eng-a", "eng-b"]);
  });
});

describe("export times: explicit instant, unknown when in doubt", () => {
  const ref = "2027-03-15T12:00:00Z";
  it("ages an export against the exact as-of instant", () => {
    expect(exportTime("2027-03-15T11:59:59Z", "2027-03-15", ref)).toEqual({ timeIssue: null, ageDays: 0 });
    expect(exportTime("2027-03-15T12:00:00Z", "2027-03-15", ref)).toEqual({ timeIssue: null, ageDays: 0 }); // the boundary itself
    expect(exportTime("2027-03-12T12:00:00Z", "2027-03-15", ref)).toEqual({ timeIssue: null, ageDays: 3 });
  });
  it("treats a later time the same day, the next day or far ahead as future", () => {
    for (const t of ["2027-03-15T12:00:01Z", "2027-03-16T00:00:00Z", "2099-01-01T00:00:00Z"]) expect(exportTime(t, "2027-03-15", ref).timeIssue).toBe("future");
  });
  it("reads offsets correctly on both sides", () => {
    expect(exportTime("2027-03-15T07:59:00-04:00", "2027-03-15", ref)).toEqual({ timeIssue: null, ageDays: 0 }); // 11:59Z
    expect(exportTime("2027-03-15T08:01:00-04:00", "2027-03-15", ref).timeIssue).toBe("future"); // 12:01Z
    expect(exportTime("2027-03-15T21:00:00+09:00", "2027-03-15", "2027-03-15T08:00:00-04:00")).toEqual({ timeIssue: null, ageDays: 0 }); // 12:00Z both
  });
  it("treats missing, zone-less and invalid times as unknown", () => {
    expect(exportTime(null, "2027-03-15", ref).timeIssue).toBe("missing");
    expect(exportTime("2027-03-14T12:00", "2027-03-15", ref).timeIssue).toBe("invalid"); // no timezone: ambiguous
    expect(exportTime("2027-03-14", "2027-03-15", ref).timeIssue).toBe("invalid");
    expect(exportTime("2027-02-30T10:00:00Z", "2027-03-15", ref).timeIssue).toBe("invalid");
    expect(exportTime("yesterday", "2027-03-15", ref).timeIssue).toBe("invalid");
  });
  it("with only a date, treats anything that could be later than the real moment as unknown", () => {
    expect(exportTime("2027-03-15T00:30:00Z", "2027-03-15", null).timeIssue).toBe("possibly_future");
    expect(exportTime("2027-03-14T11:00:00Z", "2027-03-15", null).timeIssue).toBe("possibly_future"); // after Mar 15 00:00 at UTC+14
    expect(exportTime("2027-03-14T09:00:00Z", "2027-03-15", null)).toEqual({ timeIssue: null, ageDays: 2 }); // longest possible age
    expect(exportTime("2027-03-14T09:00:00Z", "2027-03-15", "not a time").timeIssue).toBe(null); // an invalid reference counts as date-only
  });
  it("never lets an unusable export time look fresh or support an unpaid bill", () => {
    const unpaid = (o: Partial<SourceBatch>, asOfInstant?: string | null) => {
      const r = run({ engagements: [eng({ startDate: "2027-01-10" })], batches: [batch([], o)], asOfInstant });
      return { bill: r.expected[0].outcome, fresh: r.sources[0].fresh, age: r.sources[0].ageDays, codes: codes(r) };
    };
    expect(unpaid({})).toMatchObject({ bill: "no_match_found", fresh: true, age: 1 });
    for (const [o, i] of [[{ exportedAt: "2027-03-16T09:00:00Z" }], [{ exportedAt: "2099-01-01T00:00:00Z" }], [{ exportedAt: null }], [{ exportedAt: "2027-03-14 12:00" }], [{}, null]] as [Partial<SourceBatch>, (string | null)?][]) {
      const u = unpaid(o, i);
      expect(u).toMatchObject({ bill: "not_covered", fresh: false, age: null });
      expect(u.codes).toContain("export_time_unknown");
    }
  });
  it("doesn't match payments from an export dated in the future", () => {
    const r = run({ batches: [batch([pay()], { exportedAt: "2027-03-16T00:00:00Z" })] });
    expect(r.payments[0].outcome).toBe("exception");
    expect(r.suggestedMinor).toEqual({});
  });
  it("never counts days after an export was made as covered, or unknown coverage at all", () => {
    // Due Feb 20, window to Mar 13. Exported Mar 13 at noon: Mar 13 isn't complete, so it isn't covered.
    const late = run({ engagements: [eng({ startDate: "2027-02-20" })], batches: [batch([], { exportedAt: "2027-03-13T12:00:00Z", coversTo: "2027-03-31" })] });
    expect(late.expected[0].outcome).toBe("not_covered");
    for (const o of [{ coversFrom: null }, { coversTo: null }, { coversFrom: "2027-03-14", coversTo: "2027-01-01" }]) {
      expect(run({ engagements: [eng({ startDate: "2027-01-10" })], batches: [batch([], o)] }).expected[0].outcome).toBe("not_covered");
    }
  });
});

describe("recorded payment ids: provenance and duplicates", () => {
  const rec = (o: Partial<PulseCollection> = {}) => col({ externalSource: "stripe", externalId: "ch_SYN_1", externalAccount: ACCT, externalEnvironment: "live", ...o });
  it("is already recorded only with exactly one record from the same account and mode", () => {
    expect(run({ collections: [rec()], batches: [batch([pay()])] }).payments[0]).toMatchObject({ outcome: "already_recorded", collectionId: "col-1" });
  });
  it("sends two exact-provenance records for one id to review, naming both, instead of picking the first", () => {
    const r = run({ collections: [rec(), rec({ id: "col-2", engagementId: null })], batches: [batch([pay()])] });
    expect(r.payments[0].outcome).toBe("exception");
    expect(r.exceptions.find((e) => e.code === "recorded_id_duplicate")!.collectionIds).toEqual(["col-1", "col-2"]);
  });
  it("sends an exact record plus a record without provenance to review", () => {
    const r = run({ collections: [rec(), rec({ id: "col-2", engagementId: null, externalAccount: null, externalEnvironment: null })], batches: [batch([pay()])] });
    expect(codes(r)).toContain("recorded_id_duplicate");
  });
  it("sends the same id recorded under another account, or the other mode, or without provenance, to review", () => {
    for (const o of [{ externalAccount: "acct_synthetic_other" }, { externalEnvironment: "test" as const }, { externalAccount: null }, { externalEnvironment: null }]) {
      const r = run({ collections: [rec(o)], batches: [batch([pay()])] });
      expect(r.payments[0].outcome).toBe("exception");
      expect(codes(r)).toContain("recorded_id_unverified");
    }
  });
  it("keeps the same payment id in two different provider accounts apart", () => {
    const r = run({
      collections: [rec()],
      batches: [batch([pay()]), batch([pay()], { sourceAccount: "acct_synthetic_other" })],
    });
    const main = r.payments.find((p) => p.sourceAccount === ACCT)!;
    const other = r.payments.find((p) => p.sourceAccount === "acct_synthetic_other")!;
    expect(main.outcome).toBe("already_recorded");
    expect(other.outcome).toBe("exception"); // a record with this id exists, but from a different account
  });
  it("never hides a refund, dispute, failure or pending state behind an already-recorded id", () => {
    const cases: [Partial<ProviderPayment>, string][] = [
      [{ status: "refunded" }, "refund_or_dispute"],
      [{ status: "disputed" }, "refund_or_dispute"],
      [{ kind: "refund" }, "refund_or_dispute"],
      [{ status: "failed" }, "recorded_payment_status_changed"],
      [{ status: "pending" }, "recorded_payment_status_changed"],
    ];
    for (const [o, code] of cases) {
      const r = run({ collections: [rec()], batches: [batch([pay(o)])] }); // same id, amount and currency
      expect(r.payments[0]).toMatchObject({ outcome: "exception", confidence: "needs_review" });
      expect(codes(r)).toEqual([code]);
    }
  });
  it("still leaves an unrecorded failed payment out without review", () => {
    expect(run({ batches: [batch([pay({ status: "failed" })])] }).payments[0].outcome).toBe("not_money");
  });
});

describe("recorded payments settle a bill only when linked and unambiguous", () => {
  it("settles the one bill of the linked sale", () => {
    const r = run({ collections: [col()] });
    expect(r.expected[0]).toMatchObject({ outcome: "confirmed", collectionId: "col-1" });
  });
  it("never settles a bill from an unlinked payment; every bill it could be for goes to review", () => {
    const r = run({ engagements: [eng(), eng({ id: "eng-b", startDate: "2027-02-03" })], collections: [col({ engagementId: null })] });
    expect(r.expected.map((x) => x.outcome)).toEqual(["in_review", "in_review"]);
    expect(r.exceptions.find((e) => e.code === "recorded_payment_unlinked")!.expectedIds).toEqual(["eng-a:2027-02-01", "eng-b:2027-02-03"]);
  });
  it("doesn't let an unlinked payment leave a competing bill looking unpaid", () => {
    const r = run({ engagements: [eng({ startDate: "2027-01-10" }), eng({ id: "eng-b", startDate: "2027-01-12" })], collections: [col({ engagementId: null, receivedOn: "2027-01-11" })] });
    expect(r.expected.map((x) => x.outcome)).toEqual(["in_review", "in_review"]);
  });
  it("sends a linked payment that fits two overlapping billing periods to review (Jan 31 / Feb 28 monthly)", () => {
    const monthly = eng({ billing: "monthly", startDate: "2027-01-31" });
    const r = run({ engagements: [monthly], collections: [col({ receivedOn: "2027-02-21" })] });
    expect(codes(r)).toContain("recorded_payment_ambiguous");
    expect(r.expected.filter((x) => ["2027-01-31", "2027-02-28"].includes(x.dueOn)).map((x) => x.outcome)).toEqual(["in_review", "in_review"]);
  });
  it("keeps several same-amount sales apart: the link decides, not the nearest date", () => {
    const r = run({ engagements: [eng(), eng({ id: "eng-b", startDate: "2027-02-02" })], collections: [col({ engagementId: "eng-b", receivedOn: "2027-02-01" })] });
    expect(r.expected.find((x) => x.engagementId === "eng-b")!.outcome).toBe("confirmed");
    expect(r.expected.find((x) => x.engagementId === "eng-a")!.outcome).not.toBe("confirmed");
  });
  it("sends two recorded payments for one bill to review instead of choosing", () => {
    const r = run({ collections: [col(), col({ id: "col-2", status: "unconfirmed" })] });
    expect(r.expected[0].outcome).toBe("in_review");
    expect(r.exceptions.find((e) => e.code === "recorded_payment_duplicate")!.collectionIds).toEqual(["col-1", "col-2"]);
  });
  it("sends a payment linked to another customer's sale to review", () => {
    const r = run({ collections: [col({ accountId: "acc-other" })] });
    expect(codes(r)).toContain("recorded_payment_inconsistent");
  });
  it("won't suggest a provider payment for a bill that's in review", () => {
    const r = run({ collections: [col({ engagementId: null })], batches: [batch([pay({ externalId: "ch_SYN_2", paidOn: "2027-02-02" })])] });
    expect(r.payments[0].outcome).toBe("exception");
    expect(codes(r)).toContain("bill_in_review");
  });
});

describe("'no match found' needs a verified, complete account list for the bill's business", () => {
  const due = eng({ startDate: "2027-01-10" }); // window Jan 3 to Jan 31; the export covers it
  const outcome = (x: Parameters<typeof run>[0]) => {
    const r = run({ engagements: [due], ...x });
    return { outcome: r.expected[0].outcome, note: r.expected[0].coverageNote ?? "" };
  };
  it("finds no match when every listed account has a covering export", () => {
    expect(outcome({}).outcome).toBe("no_match_found");
  });
  it("never finds 'no match' when a listed account has no export at all", () => {
    const o = outcome({ inventory: [{ business: "DEMO", verified: true, accounts: [{ source: "stripe", sourceAccount: ACCT }, { source: "whop", sourceAccount: "biz_synthetic_one" }] }] });
    expect(o.outcome).toBe("not_covered");
    expect(o.note).toContain("biz_synthetic_one");
  });
  it("never finds 'no match' without a list, with an unverified or empty list, or with two lists", () => {
    expect(outcome({ inventory: [] }).outcome).toBe("not_covered");
    expect(outcome({ inventory: [{ business: "DEMO", verified: false, accounts: [{ source: "stripe", sourceAccount: ACCT }] }] }).outcome).toBe("not_covered");
    expect(outcome({ inventory: [{ business: "DEMO", verified: true, accounts: [] }] }).outcome).toBe("not_covered");
    const two = [{ business: "DEMO", verified: true, accounts: [{ source: "stripe" as const, sourceAccount: ACCT }] }, { business: "DEMO", verified: true, accounts: [] }];
    expect(outcome({ inventory: two }).outcome).toBe("not_covered");
  });
  it("doesn't infer the list from the files supplied", () => {
    // Only the supplied export's account would be "complete" if the list were inferred; with no list, nothing is.
    expect(outcome({ inventory: [{ business: "OTHER", verified: true, accounts: [{ source: "stripe", sourceAccount: ACCT }] }] }).outcome).toBe("not_covered");
  });
  it("never finds 'no match' when the sale's business is unknown", () => {
    const r = run({ engagements: [eng({ startDate: "2027-01-10", business: null })] });
    expect(r.expected[0].outcome).toBe("not_covered");
  });
  it("needs the export assigned to the bill's own business, not just any export", () => {
    expect(outcome({ sourceAccounts: { [`stripe:${ACCT}`]: "OTHER" } }).outcome).toBe("not_covered"); // mapped elsewhere
    expect(outcome({ sourceAccounts: {} }).outcome).toBe("not_covered"); // unmapped
    expect(outcome({ batches: [batch([], { environment: "unknown" })] }).outcome).toBe("not_covered"); // live/test unknown
  });
  it("ignores unrelated exports, and judges several businesses separately", () => {
    const inv: Inventory = [
      { business: "DEMO", verified: true, accounts: [{ source: "stripe", sourceAccount: ACCT }] },
      { business: "DEMOB", verified: true, accounts: [{ source: "whop", sourceAccount: "biz_synthetic_demob" }] },
    ];
    const r = run({
      engagements: [due, eng({ id: "eng-demob", business: "DEMOB", startDate: "2027-01-10" })],
      batches: [batch([]), batch([], { source: "stripe", sourceAccount: "acct_synthetic_unrelated" })],
      sourceAccounts: { [`stripe:${ACCT}`]: "DEMO", "stripe:acct_synthetic_unrelated": "DEMOB" },
      inventory: inv,
    });
    expect(r.expected.find((x) => x.engagementId === "eng-a")!.outcome).toBe("no_match_found");
    expect(r.expected.find((x) => x.engagementId === "eng-demob")!.outcome).toBe("not_covered"); // AG's listed Whop account has no export
  });
  it("won't match a payment from one business's account to another business's bill", () => {
    const r = run({ engagements: [eng({ business: "DEMOB" })], batches: [batch([pay()])] });
    expect(r.payments[0].outcome).toBe("exception");
    expect(codes(r)).toContain("business_mismatch");
  });
});

describe("'no match found' is never claimed while a payment could be for the bill", () => {
  const due = eng({ startDate: "2027-01-10" }); // window Jan 3 to Jan 31
  const bill = (x: Parameters<typeof run>[0]) => run({ engagements: [due], ...x }).expected[0];
  it("says 'no match found', as a review label, never 'unpaid'", () => {
    expect(bill({})).toMatchObject({ outcome: "no_match_found" });
    expect(bill({}).coverageNote).toContain("No matching payment found in the covered period stated");
    expect(bill({}).coverageNote).toContain("Not proof it's unpaid");
    expect(bill({}).coverageNote!.includes("No payment found")).toBe(false);
  });
  it("puts the bill in review for a late payment from the customer after the window", () => {
    expect(bill({ batches: [batch([pay({ paidOn: "2027-03-05" })])] }).outcome).toBe("in_review");
  });
  it("puts it in review for a partial (different amount) payment from the customer", () => {
    expect(bill({ batches: [batch([pay({ paidOn: "2027-02-20", amountMinor: 5000 })])] }).outcome).toBe("in_review");
  });
  it("puts it in review for a payment typed into PULSE, or paid outside the providers, not tied to a bill", () => {
    expect(bill({ collections: [col({ engagementId: null, receivedOn: "2027-03-01", amount: 40 })] }).outcome).toBe("in_review");
  });
  it("puts it in review for a same-amount payment from an unknown customer, or in another or unassigned account", () => {
    expect(bill({ batches: [batch([pay({ customerEmail: "stranger@example.test" })])] }).outcome).toBe("in_review");
    expect(bill({ batches: [batch([]), batch([pay({ customerEmail: null })], { source: "whop", sourceAccount: "biz_synthetic_unassigned" })] }).outcome).toBe("in_review");
    expect(bill({ batches: [batch([]), batch([pay()], { source: "stripe", sourceAccount: ACCT, environment: "test" })] }).outcome).toBe("in_review");
  });
  it("doesn't claim 'no match' from partial history", () => {
    expect(bill({ batches: [batch([], { coversFrom: "2027-01-15" })] }).outcome).toBe("not_covered"); // starts inside the window
    expect(bill({ batches: [batch([], { coversTo: "2027-02-10" })] }).outcome).toBe("not_covered"); // stops weeks before the check
    expect(bill({ batches: [batch([], { exportedAt: "2027-03-01T12:00:00Z" })] }).outcome).toBe("not_covered"); // made weeks ago
  });
  it("puts it in review for split or other-currency payments from the customer, and recorded ones in another currency", () => {
    expect(bill({ batches: [batch([pay({ externalId: "ch_SYN_S1", amountMinor: 4000 }), pay({ externalId: "ch_SYN_S2", amountMinor: 6000, paidOn: "2027-02-02" })])] }).outcome).toBe("in_review");
    expect(bill({ batches: [batch([pay({ currency: "CAD" })])] }).outcome).toBe("in_review");
    expect(bill({ collections: [col({ engagementId: null, currency: "CAD", amount: 135, receivedOn: "2027-02-15" })] }).outcome).toBe("in_review");
  });
  it("puts it in review for a same-amount payment from an unknown customer in another currency", () => {
    expect(bill({ batches: [batch([pay({ customerEmail: "stranger@example.test", currency: "CAD" })])] }).outcome).toBe("in_review");
  });
  it("still gives 'no match found' when the only other payment is a different amount from an unknown customer", () => {
    expect(bill({ batches: [batch([pay({ customerEmail: "stranger@example.test", amountMinor: 777 })])] }).outcome).toBe("no_match_found");
  });
});
