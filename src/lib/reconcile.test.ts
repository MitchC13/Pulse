import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { expectedFromEngagements, reconcile, type PulseEngagement, type SourceBatch } from "./reconcile";

// Synthetic data only (see the fixture's _note). No real customers, payments or provider calls.
const fx = JSON.parse(readFileSync(new URL("./__fixtures__/payments/synthetic-reconciliation.json", import.meta.url), "utf8"));
const run = (over: Partial<typeof fx> = {}) => {
  const d = { ...fx, ...over };
  return reconcile(
    { accounts: d.accounts, engagements: d.engagements, collections: d.collections, batches: d.batches },
    { asOf: d.asOf, asOfInstant: d.asOfInstant, sourceAccounts: d.sourceAccounts, accountInventory: d.accountInventory },
  );
};
const r = run();
const pay = (id: string) => r.payments.find((p) => p.externalId === id)!;
const exp = (id: string) => r.expected.find((x) => x.id === id)!;
const codes = (id: string) => r.exceptions.filter((e) => e.externalId === id).map((e) => e.code);

describe("expectedFromEngagements", () => {
  const e = (o: Partial<PulseEngagement>): PulseEngagement => ({ id: "e", accountId: "a", offerId: "o", billing: "monthly", soldAmount: 100, currency: "usd", startDate: "2027-01-31", status: "active", ...o });
  it("bills monthly on the same day, pulled back to short months", () => {
    expect(expectedFromEngagements([e({})], "2027-03-15", 0).map((x) => x.dueOn)).toEqual(["2027-01-31", "2027-02-28"]);
  });
  it("expects nothing further from paused or cancelled plans, and nothing for usage billing", () => {
    expect(expectedFromEngagements([e({ status: "cancelled" }), e({ id: "u", billing: "usage" })], "2027-03-15")).toEqual([]);
  });
  it("uses cents and upper-case currency", () => {
    expect(expectedFromEngagements([e({ billing: "one_time", soldAmount: 997.5 })], "2027-03-15")[0]).toEqual({
      engagementId: "e", accountId: "a", amountMinor: 99750, currency: "USD", business: null, id: "e:2027-01-31", dueOn: "2027-01-31",
    });
  });
});

describe("reconcile: payments", () => {
  it("recognizes a payment already imported with its Stripe id", () => {
    expect(pay("ch_SYN_ACQ")).toMatchObject({ outcome: "already_recorded", collectionId: "col-ava-acq", confidence: "clear" });
  });
  it("suggests exactly one clear match, and says how the customer was recognized", () => {
    expect(pay("ch_SYN_FEB")).toMatchObject({ outcome: "suggested_match", expectedId: "eng-ava-coach:2027-02-15", confidence: "clear", identifiedBy: "customer_id_and_email" });
    expect(pay("pay_SYN_DEE_JAN")).toMatchObject({ outcome: "suggested_match", expectedId: "eng-dee-site:2027-01-05", identifiedBy: "email" });
  });
  it("sends a lookalike of a payment typed into PULSE to review instead of matching it again", () => {
    expect(pay("ch_SYN_JAN").outcome).toBe("exception");
    expect(codes("ch_SYN_JAN")).toEqual(["possibly_already_recorded"]);
  });
  it("never guesses between two possible bills or two possible customers", () => {
    expect(codes("ch_SYN_BEN")).toEqual(["ambiguous_expected"]);
    expect(r.exceptions.find((e) => e.externalId === "ch_SYN_BEN")!.expectedIds).toEqual(["eng-ben-exp2:2027-02-03", "eng-ben-exp:2027-02-01"].sort());
    expect(codes("ch_SYN_SHARED")).toEqual(["ambiguous_customer"]);
    expect(codes("ch_SYN_STRANGER")).toEqual(["unknown_customer"]);
  });
  it("flags a different amount or currency instead of matching", () => {
    expect(codes("ch_SYN_MAR")).toEqual(["amount_differs"]);
    expect(codes("pay_SYN_DEE_FEB")).toEqual(["currency_differs"]);
  });
  it("leaves failed payments out and sends refunds to a person", () => {
    expect(pay("ch_SYN_FAIL")).toMatchObject({ outcome: "not_money", confidence: "none" });
    expect(codes("re_SYN_1")).toEqual(["refund_or_dispute"]);
  });
  it("flags the same money seen in both Stripe and Whop", () => {
    expect(codes("pay_SYN_AVA_TWICE")).toEqual(["no_expected_payment"]);
    const dup = r.exceptions.filter((e) => e.code === "possible_cross_source_duplicate");
    expect(dup).toHaveLength(1);
    expect(dup[0].message).toContain("ch_SYN_FEB");
    expect(dup[0].message).toContain("pay_SYN_AVA_TWICE");
  });
  it("doesn't match payments from an account not assigned to a business", () => {
    expect(pay("pay_SYN_ORPHAN")).toMatchObject({ outcome: "exception", confidence: "needs_review" });
    expect(r.exceptions.some((e) => e.code === "unmapped_source_account" && e.sourceAccount === "biz_synthetic_unassigned")).toBe(true);
  });
});

describe("reconcile: expected bills", () => {
  it("keeps confirmed, recorded and seen-in-source apart", () => {
    expect(exp("eng-ava-acq:2027-01-10")).toMatchObject({ outcome: "confirmed", collectionId: "col-ava-acq" });
    expect(exp("eng-ava-coach:2027-01-15")).toMatchObject({ outcome: "recorded_unconfirmed", collectionId: "col-ava-jan" });
    expect(exp("eng-ava-coach:2027-02-15").outcome).toBe("seen_in_source");
  });
  it("marks bills a payment in review might be for", () => {
    expect(["eng-ava-coach:2027-03-15", "eng-ben-exp:2027-02-01", "eng-ben-exp2:2027-02-03", "eng-dee-site:2027-02-05"].map((id) => exp(id).outcome)).toEqual(["in_review", "in_review", "in_review", "in_review"]);
  });
  it("never finds 'no match' while a listed account's export is weeks old: a late payment could be in it", () => {
    expect(exp("eng-eve-exp:2027-01-20")).toMatchObject({ outcome: "not_covered" });
    expect(exp("eng-eve-exp:2027-01-20").coverageNote).toContain("biz_synthetic_one");
    expect(exp("eng-fay-exp:2027-02-20").outcome).toBe("not_covered"); // the Whop export stops on Feb 28
    expect(exp("eng-dee-site:2027-03-05").outcome).toBe("not_due");
  });
});

describe("reconcile: ids aren't assumed unique", () => {
  // One synthetic payment from Ava's customer id, run against variations of what PULSE knows.
  const febFrom = (batch: Partial<SourceBatch>, refs?: unknown[], collections?: unknown[]) => {
    const ava = { ...fx.accounts[0], emails: [], refs: refs ?? fx.accounts[0].refs }; // no email: the id alone decides
    const b: SourceBatch = { ...fx.batches[0], payments: [{ ...fx.batches[0].payments[2], customerEmail: null }], ...batch };
    const out = reconcile(
      { accounts: [ava, ...fx.accounts.slice(1)], engagements: fx.engagements, collections: collections ?? fx.collections, batches: [b] },
      { asOf: fx.asOf, asOfInstant: fx.asOfInstant, sourceAccounts: { ...fx.sourceAccounts, "stripe:acct_synthetic_other": "DEMO" }, accountInventory: fx.accountInventory },
    );
    return { pay: out.payments[0], codes: out.exceptions.map((e) => e.code) };
  };

  it("matches by customer id only when account and live/test mode both match", () => {
    expect(febFrom({})).toMatchObject({ pay: { outcome: "suggested_match", identifiedBy: "customer_id" } });
  });
  it("sends the same customer id seen in a different provider account to review (collision)", () => {
    const r2 = febFrom({ sourceAccount: "acct_synthetic_other" });
    expect(r2.pay).toMatchObject({ outcome: "exception", confidence: "needs_review" });
    expect(r2.codes).toContain("customer_id_collision");
  });
  it("sends a customer id saved without its account or mode to review", () => {
    for (const ref of [
      { source: "stripe", ref: "cus_SYN_AVA" },
      { source: "stripe", sourceAccount: "acct_synthetic_main", ref: "cus_SYN_AVA" },
      { source: "stripe", environment: "live", ref: "cus_SYN_AVA" },
    ]) {
      const r2 = febFrom({}, [ref]);
      expect(r2.pay.outcome).toBe("exception");
      expect(r2.codes).toContain("customer_id_unverified");
    }
  });
  it("never matches a test-mode id to a live payment, or a test-mode export at all", () => {
    const testRef = febFrom({}, [{ source: "stripe", sourceAccount: "acct_synthetic_main", environment: "test", ref: "cus_SYN_AVA" }]);
    expect(testRef.codes).toContain("customer_id_collision");
    const testExport = febFrom({ environment: "test" });
    expect(testExport.pay).toMatchObject({ outcome: "exception", reason: "Test-mode payment: never matched." });
    expect(testExport.codes).toContain("not_live");
    expect(febFrom({ environment: "unknown" }).pay.outcome).toBe("exception");
  });
  it("treats a recorded payment id without account or mode as unverified, not as already recorded", () => {
    const col = { ...fx.collections[0], externalId: "ch_SYN_FEB", externalAccount: null, externalEnvironment: null, receivedOn: "2027-02-16", amount: 500 };
    const r2 = febFrom({}, undefined, [col]);
    expect(r2.pay.outcome).toBe("exception");
    expect(r2.codes).toEqual(["recorded_id_unverified"]);
    const otherMode = febFrom({}, undefined, [{ ...col, externalAccount: "acct_synthetic_main", externalEnvironment: "test" }]);
    expect(otherMode.codes).toEqual(["recorded_id_unverified"]);
  });
  it("leaves test-mode exports out of coverage, so no bill gets 'no match found' from them", () => {
    const allTest = run({ batches: fx.batches.map((b: SourceBatch) => ({ ...b, environment: "test" })) });
    expect(allTest.expected.find((x) => x.id === "eng-eve-exp:2027-01-20")!.outcome).toBe("not_covered");
    expect(allTest.payments.every((p) => p.outcome === "exception")).toBe(true);
    expect(allTest.suggestedMinor).toEqual({});
  });
});

describe("reconcile: sources and safety", () => {
  it("labels each source with its business and freshness", () => {
    const whop = r.sources.find((s) => s.sourceAccount === "biz_synthetic_one")!;
    expect(whop).toMatchObject({ business: "DEMO", ageDays: 14, fresh: false, timeIssue: null }); // Mar 1 09:00Z → Mar 15 12:00Z: 14 full days
    expect(r.sources.find((s) => s.sourceAccount === "acct_synthetic_main")!.fresh).toBe(true);
    expect(r.exceptions.some((e) => e.code === "stale_source" && e.sourceAccount === "biz_synthetic_one")).toBe(true);
  });
  it("totals only suggested matches, per currency, and never more than once per bill", () => {
    expect(r.suggestedMinor).toEqual({ USD: 50000, CAD: 19700 });
    const ids = r.payments.filter((p) => p.expectedId).map((p) => p.expectedId);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("gives the same answer whatever order the exports and payments arrive in", () => {
    const shuffled = [...fx.batches].reverse().map((b: SourceBatch) => ({ ...b, payments: [...b.payments].reverse() }));
    expect(JSON.stringify(run({ batches: shuffled }))).toBe(JSON.stringify(r));
  });
  it("ignores an exact repeat of a payment, and flags a conflicting one", () => {
    const b0 = fx.batches[0];
    const again = run({ batches: [{ ...b0, payments: [...b0.payments, b0.payments[2]] }, ...fx.batches.slice(1)] });
    expect(again.payments.filter((p) => p.externalId === "ch_SYN_FEB")).toHaveLength(1);
    const changed = run({ batches: [{ ...b0, payments: [...b0.payments, { ...b0.payments[2], amountMinor: 1 }] }, ...fx.batches.slice(1)] });
    expect(changed.exceptions.some((e) => e.code === "duplicate_in_export" && e.externalId === "ch_SYN_FEB")).toBe(true);
  });
  it("doesn't change its inputs", () => {
    const before = JSON.stringify(fx);
    run();
    expect(JSON.stringify(fx)).toBe(before);
  });
});
