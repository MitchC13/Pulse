import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv";
import { buildPurchases, detectDateOrder, detectSource, guessPurchaseMapping, guessStatus, listProducts, parseDate, parseMoney, totalsByCurrency } from "./purchases";

const offers = [
  { id: "TLD-ACQ", billing: "one_time" },
  { id: "TLD-COACH", billing: "monthly" },
  { id: "TLD-EXP", billing: "one_time" },
];
const today = "2026-12-18";

const STRIPE = `id,Created date (UTC),Amount,Amount Refunded,Currency,Status,Description,Customer ID,Customer Email,Card Name
ch_1,2025-01-15 14:02:11,297.00,0.00,cad,Paid,Acquisition Coaching,cus_A,jo@example.com,Jo Lender
ch_2,2025-02-15 14:02:11,297.00,0.00,cad,Paid,Acquisition Coaching,cus_A,jo@example.com,Jo Lender
ch_3,2025-03-15 14:02:11,297.00,0.00,cad,Failed,Acquisition Coaching,cus_A,jo@example.com,Jo Lender
ch_4,2026-12-01 10:00:00,"1,750.00",0.00,usd,Paid,Acquisition,cus_B,sam@example.com,Sam Team
ch_5,2026-12-10 10:00:00,"1,750.00",0.00,usd,Paid,Acquisition,cus_B,sam@example.com,Sam Team
ch_6,2024-06-01 10:00:00,500.00,500.00,usd,Refunded,Express,cus_C,refund@example.com,Ref Und
ch_7,2024-06-01 10:00:00,500.00,100.00,usd,Paid,Express,cus_D,part@example.com,Part Ial
ch_8,2024-06-01 10:00:00,25.00,0.00,usd,Paid,Merch,cus_E,merch@example.com,Mer Ch`;

describe("money and dates", () => {
  it("reads money the way exports write it", () => {
    expect(parseMoney("$1,234.50")).toBe(1234.5);
    expect(parseMoney("CA$297")).toBe(297);
    expect(parseMoney("(50.00)")).toBe(-50);
    expect(parseMoney("-12")).toBe(-12);
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("n/a")).toBeNull();
  });
  it("reads dates in common export formats", () => {
    expect(parseDate("2025-01-15 14:02:11")).toBe("2025-01-15");
    expect(parseDate("2025-01-15T14:02:11Z")).toBe("2025-01-15");
    expect(parseDate("03/04/2025", "mdy")).toBe("2025-03-04");
    expect(parseDate("03/04/2025", "dmy")).toBe("2025-04-03");
    expect(parseDate("Jan 5, 2025")).toBe("2025-01-05");
    expect(parseDate("5-Jan-2025")).toBe("2025-01-05");
    expect(parseDate("02/30/2025")).toBeNull();
    expect(parseDate("soon")).toBeNull();
  });
  it("works out day-first vs month-first from the values", () => {
    expect(detectDateOrder(["25/01/2025", "03/02/2025"])).toBe("dmy");
    expect(detectDateOrder(["01/25/2025"])).toBe("mdy");
    expect(detectDateOrder(["01/02/2025"])).toBe("unclear");
    expect(detectDateOrder(["2025-01-02"])).toBe("mdy");
  });
});

describe("Stripe export", () => {
  const grid = parseCsv(STRIPE);
  const map = guessPurchaseMapping(grid[0]);
  const data = grid.slice(1);

  it("recognises the file and its columns", () => {
    expect(detectSource(grid[0])).toBe("stripe");
    expect(grid[0][map.payment_ref]).toBe("id");
    expect(grid[0][map.paid_amount]).toBe("Amount");
    expect(grid[0][map.refunded]).toBe("Amount Refunded");
    expect(grid[0][map.customer_ref]).toBe("Customer ID");
    expect(grid[0][map.email]).toBe("Customer Email");
    expect(grid[0][map.product]).toBe("Description");
    expect(grid[0][map.payment_status]).toBe("Status");
    expect(grid[0][map.customer_name]).toBe("Card Name");
    expect(listProducts(data, map).map((p) => p.product)).toEqual(["Acquisition Coaching", "Acquisition", "Express", "Merch"]);
  });

  const { purchases, skipped } = buildPurchases(data, map, {
    productMap: { "Acquisition Coaching": "TLD-COACH", Acquisition: "TLD-ACQ", Express: "TLD-EXP", Merch: "" },
    offers,
    defaultCurrency: "USD",
    dateOrder: "mdy",
    today,
  });

  it("groups a subscription's payments into one purchase and skips failed ones", () => {
    const sub = purchases.find((p) => p.offer_id === "TLD-COACH")!;
    expect(sub.payments.map((p) => p.key)).toEqual(["ch_1", "ch_2"]);
    expect(sub.sold_amount).toBe(297);
    expect(sub.price_from_payments).toBe(true);
    expect(sub.currency).toBe("CAD");
    expect(sub.start_date).toBe("2025-01-15");
    expect(sub.status).toBe("cancelled"); // no payment for over 45 days
    expect(sub.customer).toMatchObject({ email: "jo@example.com", external_id: "cus_A", name: "Jo Lender" });
  });

  it("adds up a payment plan into one sale and marks a recent one as onboarding", () => {
    const acq = purchases.find((p) => p.offer_id === "TLD-ACQ")!;
    expect(acq.payments).toHaveLength(2);
    expect(acq.sold_amount).toBe(3500);
    expect(acq.status).toBe("onboarding");
  });

  it("nets partial refunds and skips full refunds, failures and unmapped products", () => {
    const exp = purchases.find((p) => p.offer_id === "TLD-EXP")!;
    expect(exp.payments[0].amount).toBe(400);
    expect(exp.payments[0].note).toMatch(/Partly refunded/);
    expect(skipped.map((s) => s.reason).sort()).toEqual(["Fully refunded", "Payment failed", "Product not imported: Merch"].sort());
    expect(purchases).toHaveLength(3);
  });

  it("totals money per currency without converting", () => {
    expect(totalsByCurrency(purchases.flatMap((p) => p.payments))).toEqual({ CAD: 594, USD: 3900 });
  });
});

describe("spreadsheet with its own price and status", () => {
  const grid = parseCsv(`Customer,Email,Product,Sale Price,Delivery Status,Amount,Date,Num
Pat Team,pat@example.com,Recruit pkg,5000,In progress,2500,25/11/2026,INV-1
Pat Team,pat@example.com,Recruit pkg,5000,In progress,2500,05/12/2026,INV-2
Lee,,Coaching,297,,297,01/02/2025,INV-3`);
  const map = guessPurchaseMapping(grid[0]);
  const order = detectDateOrder(grid.slice(1).map((r) => r[map.paid_date]));
  const { purchases, skipped } = buildPurchases(grid.slice(1), map, {
    productMap: { "Recruit pkg": "TLD-ACQ", Coaching: "TLD-COACH" },
    offers,
    defaultCurrency: "CAD",
    dateOrder: order === "unclear" ? "mdy" : order,
    today,
  });
  it("uses the file's price, status and day-first dates", () => {
    expect(order).toBe("dmy");
    expect(skipped).toEqual([]);
    const pat = purchases.find((p) => p.customer.email === "pat@example.com")!;
    expect(pat.sold_amount).toBe(5000);
    expect(pat.price_from_payments).toBe(false);
    expect(pat.status).toBe("onboarding");
    expect(pat.status_guessed).toBe(false);
    expect(pat.start_date).toBe("2026-11-25");
    expect(pat.payments.map((p) => p.key)).toEqual(["INV-1", "INV-2"]);
    expect(pat.currency).toBe("CAD");
  });
  it("keeps customers without an email, matched by name", () => {
    const lee = purchases.find((p) => p.customer.name === "Lee")!;
    expect(lee.customerKey).toBe("name:lee");
    expect(lee.start_date).toBe("2025-02-01");
  });
});

describe("duplicates and guesses", () => {
  it("rejects the same payment id twice in one file", () => {
    const grid = parseCsv(`id,Amount,Date,Email,Product
ch_1,100,2025-01-01,a@example.com,Express
ch_1,100,2025-01-01,a@example.com,Express`);
    const map = guessPurchaseMapping(grid[0]);
    const r = buildPurchases(grid.slice(1), map, { productMap: { Express: "TLD-EXP" }, offers, defaultCurrency: "USD", dateOrder: "mdy", today });
    expect(r.purchases[0].payments).toHaveLength(1);
    expect(r.skipped[0].reason).toMatch(/appears twice/);
  });
  it("keeps two identical payments without ids as two payments with stable keys", () => {
    const grid = parseCsv(`Amount,Date,Email,Product
100,2025-01-01,a@example.com,Express
100,2025-01-01,a@example.com,Express`);
    const map = guessPurchaseMapping(grid[0]);
    const r = buildPurchases(grid.slice(1), map, { productMap: { Express: "TLD-EXP" }, offers, defaultCurrency: "USD", dateOrder: "mdy", today });
    expect(r.purchases[0].payments.map((p) => p.key)).toEqual(["email:a@example.com|TLD-EXP|2025-01-01|10000", "email:a@example.com|TLD-EXP|2025-01-01|10000|2"]);
  });
  it("skips future dates", () => {
    const grid = parseCsv(`Amount,Date,Email,Product
100,2027-01-01,a@example.com,Express`);
    const r = buildPurchases(grid.slice(1), guessPurchaseMapping(grid[0]), { productMap: { Express: "TLD-EXP" }, offers, defaultCurrency: "USD", dateOrder: "mdy", today });
    expect(r.skipped[0].reason).toBe("Date is in the future");
  });
  it("guesses status from recent activity", () => {
    expect(guessStatus("monthly", "2025-01-01", "2026-12-01", today)).toBe("active");
    expect(guessStatus("annual", "2026-01-10", "2026-01-10", today)).toBe("active");
    expect(guessStatus("one_time", "2025-01-01", null, today)).toBe("completed");
  });
});
