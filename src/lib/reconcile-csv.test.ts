import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EXPORT_FORMATS, FILE_IMPORT_ENABLED, NOT_SUPPORTED_YET, identifyFormat, parseExportRows, readChosenExport, readExport, type Provenance } from "./reconcile-csv";
import { reconcile } from "./reconcile";

// Synthetic files only (see __fixtures__/payments/README.md). Neither layout is a verified real format.
const file = (n: string) => readFileSync(new URL(`./__fixtures__/payments/${n}`, import.meta.url), "utf8");
const STRIPE = file("stripe-layout-unverified-SYNTHETIC.csv");
const LIVE: Provenance = { sourceAccount: "acct_synthetic_main", environment: "live", exportedAt: "2027-03-14T12:00:00Z", coversFrom: "2027-01-01", coversTo: "2027-03-14" };
const HEAD = "id,Created date (UTC),Amount,Amount Refunded,Currency,Status,Customer ID,Customer Email";

describe("formats", () => {
  it("has no verified format yet, and no Whop format at all", () => {
    expect(EXPORT_FORMATS.every((f) => !f.verified)).toBe(true);
    expect(EXPORT_FORMATS.some((f) => f.source === "whop")).toBe(false);
  });
  it("doesn't open a chosen file at all while no layout is verified", async () => {
    expect(FILE_IMPORT_ENABLED).toBe(false);
    let opened = 0;
    const file = { name: "stripe-SYNTHETIC.csv", size: STRIPE.length, text: async () => (opened++, STRIPE) };
    expect(await readChosenExport(file)).toEqual({ error: NOT_SUPPORTED_YET });
    expect(opened).toBe(0);
  });
  it("never reaches the row parser for unverified, unknown, tax, duplicated or malformed files", () => {
    let parsed = 0;
    const spy = ((t: string, p: Provenance) => (parsed++, parseExportRows(t, p))) as typeof parseExportRows;
    const files = [
      STRIPE,
      file("unknown-format-whop-like-SYNTHETIC.csv"),
      file("tax-report-like-SYNTHETIC.csv"),
      `${HEAD},Amount\nch_1,2027-02-16 14:03,1.00,0.00,usd,Paid,,a@example.test,2.00`,
      `"id\n",Created date (UTC)\nx,y`,
      "",
      "\n\n",
      `${HEAD}\n"unterminated,2027-02-16 14:03,1.00`,
    ];
    for (const f of files) {
      const r = readExport(f, LIVE, spy);
      expect(r.ok).toBe(false);
      // Errors are fixed text: nothing from a data row (ids, emails, amounts) appears in them.
      if (!r.ok) for (const leak of ["ch_", "@example", "500.00", "SYN"]) expect(r.error.includes(leak)).toBe(false);
    }
    expect(parsed).toBe(0);
  });
  it("has no way to send a file anywhere", () => {
    const src = readFileSync(new URL("./reconcile-csv.ts", import.meta.url), "utf8");
    for (const api of ["fetch(", "XMLHttpRequest", "sendBeacon", "WebSocket", "EventSource", "import("]) expect(src.includes(api)).toBe(false);
  });
  it("refuses a chosen file in the unverified Stripe layout before reading any row", () => {
    const r = readExport(STRIPE, LIVE);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("unverified_format");
      expect(r.error).toBe(NOT_SUPPORTED_YET);
    }
    // Even a single perfectly clean row is refused: the gate is the layout, not the data.
    const clean = readExport(`${HEAD}\nch_SYN_X,2027-02-16 14:03,500.00,0.00,usd,Paid,cus_SYN_AVA,ava@example.test`, LIVE);
    expect(clean.ok).toBe(false);
    if (!clean.ok) expect(clean.reason).toBe("unverified_format");
  });
  it("rejects the Whop-like layout instead of guessing its columns", () => {
    const r = readExport(file("unknown-format-whop-like-SYNTHETIC.csv"), LIVE);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("unknown_format");
  });
  it("never reads a tax report's rows as payments, even with payment-like columns", () => {
    const tax = readExport(file("tax-report-like-SYNTHETIC.csv"), LIVE);
    expect(tax.ok).toBe(false);
    if (!tax.ok) expect(tax.reason).toBe("tax_report");
    // The Stripe-like headers plus a jurisdiction column: still refused.
    const mixed = readExport(`${HEAD},Tax Jurisdiction\nch_1,2027-02-16 14:03,1.00,0.00,usd,Paid,,a@example.test,Synthetic Province A`, LIVE);
    expect(mixed.ok).toBe(false);
    if (!mixed.ok) expect(mixed.reason).toBe("tax_report");
  });
  it("rejects near-miss headers: renamed, missing or lower-cased", () => {
    for (const head of [
      HEAD.replace("Amount Refunded", "Refunded"),
      HEAD.replace(",Customer Email", ""),
      HEAD.toLowerCase(),
      "Payment ID,Date,Total,Currency,State,Email",
    ]) {
      expect(identifyFormat(head.split(",")).format).toBe(null);
      const r = readExport(`${head}\nch_1,2027-02-16 14:03,1.00,0.00,usd,Paid,,a@example.test`, LIVE);
      expect(r.ok).toBe(false);
    }
  });
  it("rejects a file with a required column twice", () => {
    const r = readExport(`${HEAD},Amount\nch_1,2027-02-16 14:03,1.00,0.00,usd,Paid,,a@example.test,2.00`, LIVE);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("duplicate_header");
  });
  it("rejects oversize and empty files", () => {
    expect(readExport(HEAD, LIVE).ok).toBe(false);
    expect(readExport("", LIVE)).toMatchObject({ ok: false, reason: "empty" });
    expect(readExport(HEAD + "\n" + "x".repeat(5_000_001), LIVE).ok).toBe(false);
  });
});

describe("rows", () => {
  const r = parseExportRows(STRIPE, LIVE);
  if (!r.ok) throw new Error("fixture should be readable");
  const held = (n: number) => r.review.find((x) => x.row === n)?.reason ?? "";

  it("reads only rows in the exact expected form", () => {
    expect(r.batch.payments.map((p) => p.externalId)).toEqual(["ch_SYN_FEB", "ch_SYN_PART", "ch_SYN_FAIL"]);
    expect(r.batch.payments[0]).toEqual({
      externalId: "ch_SYN_FEB", kind: "payment", status: "succeeded", amountMinor: 50000, currency: "USD", paidOn: "2027-02-16",
      customerRef: "cus_SYN_AVA", customerEmail: "ava@example.test",
    });
    expect(r.ignoredHeaders).toEqual(["Captured"]);
  });
  it("treats any refund as a refund, and failed as failed", () => {
    expect(r.batch.payments[1].status).toBe("refunded");
    expect(r.batch.payments[2].status).toBe("failed");
  });
  it("sends ambiguous amounts to review instead of guessing units or separators", () => {
    expect(held(5)).toContain("Amount isn't in the expected form"); // "1,000.00"
    expect(held(6)).toContain("Amount isn't in the expected form"); // "1000"
    expect(held(7)).toContain("Amount isn't in the expected form"); // "1.000,00"
    expect(held(8)).toContain("Amount isn't in the expected form"); // "-50.00"
  });
  it("sends unknown statuses to review instead of mapping them", () => {
    expect(held(9)).toContain('Status "Pending"');
    expect(held(10)).toContain('Status "Succeeded"');
  });
  it("refuses other currencies and other date forms", () => {
    expect(held(11)).toContain('Currency "jpy"');
    expect(held(12)).toContain("Date isn't in the expected form"); // day-first
    expect(held(13)).toContain("Date isn't in the expected form"); // Feb 30
    expect(held(14)).toBe("No payment ID.");
    expect(r.review).toHaveLength(10);
  });
});

describe("identities aren't shortened", () => {
  it("holds a row with an overlong customer id or email instead of cutting it", () => {
    const long = "cus_" + "x".repeat(200);
    const r = parseExportRows(`${HEAD}\nch_SYN_L1,2027-02-16 14:03,1.00,0.00,usd,Paid,${long},a@example.test\nch_SYN_L2,2027-02-16 14:03,1.00,0.00,usd,Paid,,${"a".repeat(250)}@example.test`, LIVE);
    if (!r.ok) throw new Error("readable");
    expect(r.batch.payments).toEqual([]);
    expect(r.review.map((x) => x.reason)).toEqual(["Customer ID isn't in the expected form.", "Customer email isn't in the expected form."]);
  });
});

describe("provenance comes only from the founder", () => {
  it("keeps what the file can't say unknown, and the engine then matches nothing", () => {
    const r = parseExportRows(STRIPE, { sourceAccount: "acct_synthetic_main", environment: "unknown", exportedAt: "2027-03-14T12:00", coversFrom: null, coversTo: "not a date" });
    if (!r.ok) throw new Error("readable");
    expect(r.batch).toMatchObject({ environment: "unknown", exportedAt: null, coversFrom: null, coversTo: null });
    const fx = JSON.parse(file("synthetic-reconciliation.json"));
    const out = reconcile(
      { accounts: fx.accounts, engagements: fx.engagements, collections: fx.collections, batches: [r.batch] },
      { asOf: fx.asOf, asOfInstant: fx.asOfInstant, sourceAccounts: fx.sourceAccounts, accountInventory: fx.accountInventory },
    );
    expect(out.payments.every((p) => p.outcome !== "suggested_match")).toBe(true);
    expect(out.exceptions.map((e) => e.code).sort()).toEqual(["coverage_unknown", "export_time_unknown", "not_live"]);
    expect(out.sources[0]).toMatchObject({ ageDays: null, fresh: false });
    expect(out.expected.filter((x) => x.outcome === "no_match_found")).toEqual([]);
  });
  it("doesn't infer coverage from the file's own dates", () => {
    const r = parseExportRows(STRIPE, { ...LIVE, coversFrom: null, coversTo: null });
    if (!r.ok) throw new Error("readable");
    expect(r.dateFrom).toBe("2027-02-14");
    expect(r.batch.coversFrom).toBe(null);
  });
  it("matches a clean live row with full provenance, as a proposal only (rows read by the test-only parser)", () => {
    const r = parseExportRows(STRIPE, LIVE);
    if (!r.ok) throw new Error("readable");
    const fx = JSON.parse(file("synthetic-reconciliation.json"));
    const out = reconcile(
      { accounts: fx.accounts, engagements: fx.engagements, collections: fx.collections, batches: [r.batch] },
      { asOf: fx.asOf, asOfInstant: fx.asOfInstant, sourceAccounts: fx.sourceAccounts, accountInventory: fx.accountInventory },
    );
    const feb = out.payments.find((p) => p.externalId === "ch_SYN_FEB")!;
    expect(feb).toMatchObject({ outcome: "suggested_match", confidence: "clear", reason: "One clear match. Record it, then a founder confirms it." });
  });
});
