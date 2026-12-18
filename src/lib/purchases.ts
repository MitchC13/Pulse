// Past purchases and payments from Stripe / QuickBooks / spreadsheet exports.
// Pure functions (no I/O) so the browser preview and the tests use the same rules.

export type PurchaseField =
  | "customer_name"
  | "email"
  | "phone"
  | "organization"
  | "customer_ref"
  | "product"
  | "purchase_ref"
  | "purchase_date"
  | "price"
  | "paid_amount"
  | "refunded"
  | "paid_date"
  | "currency"
  | "payment_ref"
  | "payment_status"
  | "method"
  | "status";

export const PURCHASE_FIELDS: { id: PurchaseField; label: string; group: "customer" | "purchase" | "payment"; hint?: string; guesses: string[] }[] = [
  { id: "customer_name", label: "Customer name", group: "customer", guesses: ["customer name", "customer", "name", "full name", "billing name", "card name", "customer description", "client", "client name"] },
  { id: "email", label: "Email", group: "customer", guesses: ["customer email", "email", "email address", "billing email", "receipt email"] },
  { id: "phone", label: "Phone", group: "customer", guesses: ["phone", "customer phone", "phone number", "mobile"] },
  { id: "organization", label: "Team / brokerage", group: "customer", guesses: ["company", "company name", "business name", "brokerage", "team"] },
  { id: "customer_ref", label: "Customer ID", group: "customer", hint: "e.g. Stripe cus_…", guesses: ["customer id", "customer ref", "client id"] },
  { id: "product", label: "Product", group: "purchase", guesses: ["product", "product/service", "product name", "plan", "plan name", "item", "line item description", "description", "memo/description"] },
  { id: "purchase_ref", label: "Purchase / subscription ID", group: "purchase", hint: "Payments with the same ID are one purchase", guesses: ["subscription id", "subscription", "order id", "purchase id"] },
  { id: "purchase_date", label: "Purchase date", group: "purchase", guesses: ["purchase date", "start date", "sale date", "sold date"] },
  { id: "price", label: "Sold price", group: "purchase", hint: "Leave empty to use what was paid", guesses: ["price", "sale price", "sold price", "sales price", "plan amount"] },
  { id: "status", label: "Delivery status", group: "purchase", hint: "Onboarding, active, completed…", guesses: ["delivery status", "onboarding status", "engagement status", "client status"] },
  { id: "paid_amount", label: "Amount paid", group: "payment", guesses: ["amount", "amount paid", "payment amount", "total", "paid", "gross"] },
  { id: "refunded", label: "Amount refunded", group: "payment", guesses: ["amount refunded", "refunded", "refund amount", "refunded amount"] },
  { id: "paid_date", label: "Payment date", group: "payment", guesses: ["created date (utc)", "created (utc)", "created", "payment date", "paid date", "paid at", "date"] },
  { id: "currency", label: "Currency", group: "payment", guesses: ["currency", "currency code"] },
  { id: "payment_ref", label: "Payment ID", group: "payment", hint: "e.g. Stripe ch_… or invoice number", guesses: ["id", "charge id", "payment id", "transaction id", "num", "payment intent id"] },
  { id: "payment_status", label: "Payment status", group: "payment", hint: "Failed / refunded rows are skipped", guesses: ["status", "payment status", "transaction type"] },
  { id: "method", label: "Payment method", group: "payment", guesses: ["payment method", "method", "payment type", "payment method type"] },
];

export type PurchaseMap = Record<PurchaseField, number>;

const norm = (s: string) => s.toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();

export function guessPurchaseMapping(headers: string[]): PurchaseMap {
  const h = headers.map(norm);
  const out = {} as PurchaseMap;
  const used = new Set<number>();
  // Most specific first so "customer id" isn't taken as a name and "amount refunded" isn't taken as the amount.
  const order: PurchaseField[] = ["customer_ref", "email", "refunded", "payment_status", "purchase_ref", "payment_ref", "customer_name", "phone", "organization", "product", "purchase_date", "price", "status", "paid_amount", "paid_date", "currency", "method"];
  for (const id of order) {
    const f = PURCHASE_FIELDS.find((x) => x.id === id)!;
    let idx = -1;
    for (const g of f.guesses) {
      idx = h.findIndex((x, i) => x === norm(g) && !used.has(i));
      if (idx !== -1) break;
    }
    out[id] = idx;
    if (idx !== -1) used.add(idx);
  }
  return out;
}

/** Which system a file probably came from, from its headers. */
export function detectSource(headers: string[]): "stripe" | "quickbooks" | "csv" {
  const h = headers.map(norm);
  if (h.includes("created date (utc)") || h.includes("amount refunded") || (h.includes("customer id") && h.includes("captured"))) return "stripe";
  if (h.includes("transaction type") || h.includes("product/service") || h.includes("num")) return "quickbooks";
  return "csv";
}

// ---------------------------------------------------------------- values

/** "$1,234.50", "1234.5", "(50.00)", "CA$297" → number; anything else → null (unknown stays unknown). */
export function parseMoney(raw: string | undefined): number | null {
  if (raw == null) return null;
  let s = raw.trim();
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[A-Za-z$€£¥\s]/g, "").replace(/,/g, "");
  if (s.startsWith("-")) {
    neg = !neg;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Math.round(Number(s) * 100) / 100;
  return neg ? -n : n;
}

export type DateOrder = "mdy" | "dmy";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Many export formats → "YYYY-MM-DD" (the date as written; times are dropped). */
export function parseDate(raw: string | undefined, order: DateOrder = "mdy"): string | null {
  if (!raw) return null;
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/);
  if (m) return validYmd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ T,].*)?$/);
  if (m) return order === "mdy" ? validYmd(+m[3], +m[1], +m[2]) : validYmd(+m[3], +m[2], +m[1]);
  m = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})/);
  if (m) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mi >= 0) return validYmd(+m[3], mi + 1, +m[2]);
  }
  m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3,9})\.?[\s,-]+(\d{2,4})/);
  if (m) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mi >= 0) return validYmd(+m[3], mi + 1, +m[1]);
  }
  return null;
}

/** Decide month/day order from the values: a first part over 12 means day-first. "unclear" when every date fits both ways. */
export function detectDateOrder(values: string[]): DateOrder | "unclear" {
  let dmy = false;
  let mdy = false;
  for (const v of values) {
    const m = v.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/);
    if (!m) continue;
    if (+m[1] > 12) dmy = true;
    if (+m[2] > 12) mdy = true;
  }
  if (dmy && !mdy) return "dmy";
  if (mdy && !dmy) return "mdy";
  return values.some((v) => /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(v.trim())) ? "unclear" : "mdy";
}

export const DELIVERY_STATUSES = ["onboarding", "active", "paused", "cancelled", "completed"] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export function parseDeliveryStatus(raw: string | undefined): DeliveryStatus | null {
  const s = (raw ?? "").toLowerCase();
  if (!s.trim()) return null;
  if (/onboard|set ?up|in progress|implement/.test(s)) return "onboarding";
  if (/pause|hold/.test(s)) return "paused";
  if (/cancel|churn|ended|inactive|lost/.test(s)) return "cancelled";
  if (/complete|done|finish|deliver/.test(s)) return "completed";
  if (/active|current|live/.test(s)) return "active";
  return null;
}

/** Payments that didn't actually go through. */
export function isFailedPayment(raw: string | undefined): boolean {
  const s = (raw ?? "").toLowerCase().trim();
  if (!s) return false;
  return /fail|declin|cancel|void|incomplete|requires|pending|uncaptured|unpaid|^open$|draft|blocked|disputed|lost|estimate|credit memo|refund receipt|^invoice$/.test(s);
}

function parseMethod(raw: string | undefined): string | undefined {
  const s = (raw ?? "").toLowerCase();
  if (!s.trim()) return undefined;
  if (/card|visa|master|amex|credit|debit/.test(s)) return "card";
  if (/e-?transfer|interac/.test(s)) return "etransfer";
  if (/ach|wire|bank|eft|transfer|acss|sepa/.test(s)) return "bank_transfer";
  if (/cheque|check/.test(s)) return "cheque";
  if (/cash/.test(s)) return "cash";
  return "other";
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

// ---------------------------------------------------------------- building purchases

export interface PaymentDraft {
  key: string;
  amount: number;
  currency: string;
  received_on: string;
  method?: string;
  reference?: string;
  note?: string;
}

export interface PurchaseDraft {
  key: string;
  customer: { name?: string; email?: string; phone?: string; organization?: string; external_id?: string };
  customerKey: string;
  product: string;
  offer_id: string;
  billing: string;
  start_date: string;
  sold_amount: number;
  price_from_payments: boolean;
  currency: string;
  status: DeliveryStatus;
  status_guessed: boolean;
  last_paid: string | null;
  payments: PaymentDraft[];
}

export interface BuildOptions {
  /** Product as written in the file → PULSE offer id; "" = don't import that product. */
  productMap: Record<string, string>;
  offers: { id: string; billing: string }[];
  defaultCurrency: string;
  dateOrder: DateOrder;
  today: string; // YYYY-MM-DD in the business timezone
}

export interface BuildResult {
  purchases: PurchaseDraft[];
  skipped: { row: number; reason: string }[];
}

export const NO_PRODUCT = "(no product in file)";

function cell(r: string[], map: PurchaseMap, f: PurchaseField): string {
  return map[f] >= 0 ? (r[map[f]] ?? "").trim() : "";
}

/** The distinct products in the file with how many rows and how much money each has. */
export function listProducts(data: string[][], map: PurchaseMap): { product: string; rows: number; amount: number }[] {
  const m = new Map<string, { rows: number; amount: number }>();
  for (const r of data) {
    const p = cell(r, map, "product") || NO_PRODUCT;
    const e = m.get(p) ?? { rows: 0, amount: 0 };
    e.rows += 1;
    e.amount += parseMoney(cell(r, map, "paid_amount")) ?? 0;
    m.set(p, e);
  }
  return [...m.entries()].map(([product, v]) => ({ product, ...v })).sort((a, b) => b.rows - a.rows);
}

/**
 * Group payment rows into purchases.
 * - Rows with the same purchase/subscription ID are one purchase; without one, a customer's rows for the same offer are one purchase.
 * - The sold price is the file's price when given; otherwise what was paid (one-time) or the latest payment (subscriptions).
 * - Delivery status comes from the file when given; otherwise it is a guess from recent activity, which the founder reviews.
 */
export function buildPurchases(data: string[][], map: PurchaseMap, opts: BuildOptions): BuildResult {
  const skipped: BuildResult["skipped"] = [];
  const billingOf = new Map(opts.offers.map((o) => [o.id, o.billing]));
  const groups = new Map<string, PurchaseDraft & { prices: number[]; statuses: DeliveryStatus[]; purchaseDates: string[] }>();
  const seenPaymentKeys = new Map<string, number>();

  data.forEach((r, i) => {
    const rowNo = i + 2; // 1-based, after the header row
    const product = cell(r, map, "product") || NO_PRODUCT;
    const offer = opts.productMap[product];
    if (!offer) return skipped.push({ row: rowNo, reason: `Product not imported: ${product}` });
    const billing = billingOf.get(offer);
    if (!billing) return skipped.push({ row: rowNo, reason: `Unknown offer for ${product}` });
    if (isFailedPayment(cell(r, map, "payment_status"))) return skipped.push({ row: rowNo, reason: `Payment ${cell(r, map, "payment_status").toLowerCase()}` });

    const email = cell(r, map, "email").toLowerCase() || undefined;
    const validEmail = email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : undefined;
    const name = cell(r, map, "customer_name") || undefined;
    const org = cell(r, map, "organization") || undefined;
    const cref = cell(r, map, "customer_ref") || undefined;
    const customerKey = validEmail ? `email:${validEmail}` : cref ? `ref:${cref}` : name || org ? `name:${norm(name ?? org ?? "")}` : "";
    if (!customerKey) return skipped.push({ row: rowNo, reason: "No customer name or email" });

    const paidRaw = cell(r, map, "paid_amount");
    const gross = parseMoney(paidRaw);
    const refunded = parseMoney(cell(r, map, "refunded")) ?? 0;
    const paidOn = parseDate(cell(r, map, "paid_date"), opts.dateOrder);
    const purchaseDate = parseDate(cell(r, map, "purchase_date"), opts.dateOrder);
    const price = parseMoney(cell(r, map, "price"));
    if (paidRaw && gross == null) return skipped.push({ row: rowNo, reason: `Amount not readable: ${paidRaw}` });
    if (gross == null && price == null) return skipped.push({ row: rowNo, reason: "No amount" });
    const date = paidOn ?? purchaseDate;
    if (!date) return skipped.push({ row: rowNo, reason: "No readable date" });
    if (date > opts.today) return skipped.push({ row: rowNo, reason: "Date is in the future" });
    const net = gross == null ? null : Math.round((gross - refunded) * 100) / 100;
    if (net != null && net <= 0) return skipped.push({ row: rowNo, reason: gross! <= 0 ? "Zero or negative amount" : "Fully refunded" });

    const currency = (cell(r, map, "currency") || opts.defaultCurrency).toUpperCase().slice(0, 3);
    const pref = cell(r, map, "purchase_ref");
    const key = pref ? pref : `${customerKey}|${offer}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key,
        customer: { name: name ?? org ?? validEmail, email: validEmail, phone: cell(r, map, "phone") || undefined, organization: org, external_id: cref },
        customerKey,
        product,
        offer_id: offer,
        billing,
        start_date: date,
        sold_amount: 0,
        price_from_payments: true,
        currency,
        status: "completed",
        status_guessed: true,
        last_paid: null,
        payments: [],
        prices: [],
        statuses: [],
        purchaseDates: [],
      };
      groups.set(key, g);
    }
    if (price != null && price >= 0) g.prices.push(price);
    if (purchaseDate) g.purchaseDates.push(purchaseDate);
    const st = parseDeliveryStatus(cell(r, map, "status"));
    if (st) g.statuses.push(st);
    if (net != null && paidOn) {
      const ref = cell(r, map, "payment_ref");
      let pkey = ref || `${key}|${paidOn}|${Math.round(net * 100)}`;
      const n = (seenPaymentKeys.get(pkey) ?? 0) + 1;
      seenPaymentKeys.set(pkey, n);
      if (n > 1) {
        if (ref) return skipped.push({ row: rowNo, reason: `Payment ${ref} appears twice in the file` });
        pkey = `${pkey}|${n}`;
      }
      g.payments.push({
        key: pkey,
        amount: net,
        currency,
        received_on: paidOn,
        method: parseMethod(cell(r, map, "method")),
        reference: ref || undefined,
        note: refunded > 0 ? `Partly refunded: ${refunded.toFixed(2)} of ${gross!.toFixed(2)}` : undefined,
      });
    } else if (net != null && !paidOn) {
      return skipped.push({ row: rowNo, reason: "Payment has no readable payment date" });
    }
    if (!g.customer.email && validEmail) g.customer.email = validEmail;
    if (!g.customer.phone) g.customer.phone = cell(r, map, "phone") || undefined;
  });

  const purchases: PurchaseDraft[] = [];
  for (const g of groups.values()) {
    const { prices, statuses, purchaseDates, ...p } = g;
    p.payments.sort((a, b) => a.received_on.localeCompare(b.received_on));
    const paidDates = p.payments.map((x) => x.received_on);
    p.start_date = [...purchaseDates, ...paidDates].sort()[0] ?? p.start_date;
    p.last_paid = paidDates.at(-1) ?? null;
    if (p.payments.length) p.currency = p.payments[0].currency;
    if (prices.length) {
      p.sold_amount = prices[0];
      p.price_from_payments = false;
    } else if (p.billing === "one_time" || p.billing === "production") {
      p.sold_amount = Math.round(p.payments.reduce((s, x) => s + x.amount, 0) * 100) / 100;
    } else {
      p.sold_amount = p.payments.at(-1)?.amount ?? 0;
    }
    if (statuses.length) {
      p.status = statuses.at(-1)!;
      p.status_guessed = false;
    } else {
      p.status = guessStatus(p.billing, p.start_date, p.last_paid, opts.today);
    }
    purchases.push(p);
  }
  purchases.sort((a, b) => b.start_date.localeCompare(a.start_date));
  return { purchases, skipped };
}

/** A starting point the founder reviews: recent one-time sales are still being set up; subscriptions without a recent payment have ended. */
export function guessStatus(billing: string, start: string, lastPaid: string | null, today: string): DeliveryStatus {
  const last = lastPaid ?? start;
  if (billing === "one_time") return daysBetween(start, today) <= 45 ? "onboarding" : "completed";
  if (billing === "monthly") return daysBetween(last, today) <= 45 ? "active" : "cancelled";
  if (billing === "annual") return daysBetween(last, today) <= 400 ? "active" : "cancelled";
  return "active";
}

/** Money per currency (never converted). */
export function totalsByCurrency(items: { amount: number; currency: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const x of items) out[x.currency] = Math.round(((out[x.currency] ?? 0) + x.amount) * 100) / 100;
  return out;
}
