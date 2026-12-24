// Reading a payments export (CSV) in the browser for the reconciliation preview. Local and
// proposal-only: the file is never sent anywhere, and nothing here records, confirms or changes money.
//
// Strict on purpose. A file is accepted only if its headers match a declared format exactly; nothing
// is guessed. Each value must be in that format's exact form, or the row is set aside for review:
// no inferred columns, amount units, date orders or statuses. What a file can't say about itself
// (which provider account, live or test, when it was exported, which dates it covers) comes only
// from the founder, and stays unknown if they don't give it.
//
// FORMAT STATUS: no format below has been checked against a real export, and genuine imports stay off.
// - Stripe: the layout is written from memory of the payments export and marked unverified. Stripe's
//   dashboard exports follow the filters in use and let people choose columns
//   (docs.stripe.com/reports/activity-breakdown#export), so one fixed layout can't be assumed. Its
//   balance-activity exports are a different thing: amounts are gross, in major units, and "created"
//   is the balance-transaction time, not necessarily when the customer paid. They must not be read
//   as this layout.
// - Whop: no format. The payments table has filters and column settings
//   (docs.whop.com/elements/latest/dashboard/paymentsTable), so its CSV schema isn't known. The tax
//   transaction report has one row per sale, refund or lost dispute *and* per tax jurisdiction
//   (docs.whop.com/api-reference/exports/create-export), so its rows are never payments.
// None of these pages proves a payments CSV's exact schema, meaning or coverage. Before enabling a
// real import: compare the layout with a real (redacted) export, confirm what each column means and
// which account and mode it came from, then set `verified` after review.
//
// THE GATES:
// 1. While no layout is verified (today), readChosenExport() refuses a chosen file without opening it:
//    its contents are never read, so nothing from it can be shown, matched or sent anywhere.
// 2. readExport() looks only at the header line first and refuses unknown, tax-report, duplicated or
//    unverified layouts before any data row is parsed; only a verified layout reaches the row parser.
// parseExportRows() holds the strict row rules so they can be tested with synthetic files.

import { parseCsv } from "./csv";
import { SUPPORTED_CURRENCIES, instantMs, type Environment, type ProviderPayment, type Source, type SourceBatch } from "./reconcile";

export const MAX_EXPORT_BYTES = 5_000_000;
export const MAX_EXPORT_ROWS = 20_000;
/** Currencies PULSE keeps money in (two-decimal only). Others are refused, never converted or re-scaled. */
export const ACCEPTED_CURRENCIES = Object.keys(SUPPORTED_CURRENCIES).filter((c) => SUPPORTED_CURRENCIES[c] === 2);

type Field = "id" | "date" | "amount" | "refunded" | "currency" | "status" | "customer" | "email";

export type ExportFormat = {
  id: string;
  source: Source;
  label: string;
  /** False until checked against a real export. Unverified formats are preview-only. */
  verified: boolean;
  /** Exact header text for each field. All must be present, each exactly once. */
  headers: Record<Field, string>;
  /** Exact status words, case-insensitive. Any other word sends the row to review. */
  statuses: Record<string, ProviderPayment["status"]>;
  /** Accepted date forms: "2027-02-16 14:03" or "2027-02-16 14:03:11", in UTC. */
  date: RegExp;
};

export const EXPORT_FORMATS: readonly ExportFormat[] = [
  {
    id: "stripe-payments-unverified",
    source: "stripe",
    label: "Stripe payments export (layout not yet checked against a real file)",
    verified: false,
    headers: {
      id: "id",
      date: "Created date (UTC)",
      amount: "Amount",
      refunded: "Amount Refunded",
      currency: "Currency",
      status: "Status",
      customer: "Customer ID",
      email: "Customer Email",
    },
    statuses: { paid: "succeeded", failed: "failed", refunded: "refunded" },
    date: /^(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}(:\d{2})?$/,
  },
];

/** Major units with exactly two decimals and no thousands separators ("1000.00"). Anything else is ambiguous. */
const AMOUNT = /^(\d{1,9})\.(\d{2})$/;

export type Provenance = {
  sourceAccount: string;
  environment: Environment | "unknown";
  exportedAt: string | null;
  coversFrom: string | null;
  coversTo: string | null;
};

export type ExportRead =
  | { ok: false; error: string; reason: "too_large" | "empty" | "too_many_rows" | "unknown_format" | "duplicate_header" | "tax_report" | "unverified_format" }
  | {
      ok: true;
      format: ExportFormat;
      batch: SourceBatch;
      review: { row: number; reason: string }[];
      ignoredHeaders: string[];
      dateFrom: string | null;
      dateTo: string | null;
    };

const key = (h: string) => h.replace(/^\uFEFF/, "").trim();

/** The declared format whose headers this file has, or null. Never a best guess. */
export function identifyFormat(headers: string[]): { format: ExportFormat | null; duplicate: string | null } {
  const hs = headers.map(key);
  for (const f of EXPORT_FORMATS) {
    const wanted = Object.values(f.headers);
    // Recognised when every expected header is there; readExport then refuses one that appears twice.
    if (wanted.every((w) => hs.includes(w))) return { format: f, duplicate: wanted.find((w) => hs.filter((h) => h === w).length > 1) ?? null };
  }
  return { format: null, duplicate: null };
}

const validYmd = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** True only once some layout is verified. Until then, chosen files aren't opened at all. */
export const FILE_IMPORT_ENABLED = EXPORT_FORMATS.some((f) => f.verified);
export const NOT_SUPPORTED_YET =
  "Reading payment exports isn't supported yet: no Stripe or Whop layout has been checked against a real export. The file wasn't opened.";

/**
 * Header-first gate for an export's text. Only the first line is examined until the layout is known
 * to be verified; then, and only then, the rows are parsed (by `parseRows`, replaceable in tests).
 */
export function readExport(text: string, provenance: Provenance, parseRows: typeof parseExportRows = parseExportRows): ExportRead {
  if (text.length > MAX_EXPORT_BYTES || new TextEncoder().encode(text).length > MAX_EXPORT_BYTES) {
    return { ok: false, reason: "too_large", error: `That file is over ${MAX_EXPORT_BYTES / 1_000_000} MB. Export a shorter date range.` };
  }
  const nl = text.search(/\r?\n/);
  const firstLine = (nl === -1 ? text : text.slice(0, nl)).replace(/^\uFEFF/, "");
  if (!firstLine.trim()) return { ok: false, reason: "empty", error: "The file is empty." };
  // A header with quotes could hide a line break or a delimiter; it isn't guessed at.
  if (firstLine.includes('"')) return { ok: false, reason: "unknown_format", error: "This file's columns don't match a known export layout, so nothing was read." };
  const headers = parseCsv(firstLine)[0] ?? [];
  if (headers.some((h) => /jurisdiction/i.test(h))) {
    return { ok: false, reason: "tax_report", error: "This looks like a tax report (it has a jurisdiction column). Its rows aren't payments, so nothing was read." };
  }
  const { format, duplicate } = identifyFormat(headers);
  if (!format) return { ok: false, reason: "unknown_format", error: "This file's columns don't match a known export layout, so nothing was read. Other layouts aren't guessed." };
  if (duplicate) return { ok: false, reason: "duplicate_header", error: `The column "${duplicate}" appears twice, so it's unclear which to use.` };
  if (!format.verified) return { ok: false, reason: "unverified_format", error: NOT_SUPPORTED_YET };
  return parseRows(text, provenance);
}

/** Strict row reading for a declared layout, verified or not. Tests only until a layout is verified. */
export function parseExportRows(text: string, provenance: Provenance): ExportRead {
  if (new TextEncoder().encode(text).length > MAX_EXPORT_BYTES) {
    return { ok: false, reason: "too_large", error: `That file is over ${MAX_EXPORT_BYTES / 1_000_000} MB. Export a shorter date range.` };
  }
  const rows = parseCsv(text);
  if (rows.length < 2) return { ok: false, reason: "empty", error: "The file has no payment rows." };
  if (rows.length - 1 > MAX_EXPORT_ROWS) {
    return { ok: false, reason: "too_many_rows", error: `Up to ${MAX_EXPORT_ROWS.toLocaleString("en-US")} payments per file. Export a shorter date range.` };
  }
  // A tax report has a row per sale *and* per tax jurisdiction: those rows are never payments.
  if (rows[0].some((h) => /jurisdiction/i.test(h))) {
    return { ok: false, reason: "tax_report", error: "This looks like a tax report (it has a jurisdiction column). Its rows aren't payments, so nothing was read." };
  }
  const { format, duplicate } = identifyFormat(rows[0]);
  if (!format) {
    return {
      ok: false,
      reason: "unknown_format",
      error: "This file's columns don't match a known export format, so nothing was read. Whop exports aren't supported yet, and other layouts aren't guessed.",
    };
  }
  if (duplicate) return { ok: false, reason: "duplicate_header", error: `The column "${duplicate}" appears twice, so it's unclear which to use.` };

  const hs = rows[0].map(key);
  const col = (f: Field) => hs.indexOf(format.headers[f]);
  const known = new Set(Object.values(format.headers));
  const ignoredHeaders = hs.filter((h) => h && !known.has(h));
  const cell = (r: string[], f: Field) => (r[col(f)] ?? "").trim();

  const payments: ProviderPayment[] = [];
  const review: { row: number; reason: string }[] = [];
  let dateFrom: string | null = null;
  let dateTo: string | null = null;
  rows.slice(1).forEach((r, i) => {
    const row = i + 2;
    if (r.every((c) => c.trim() === "")) return;
    const hold = (reason: string) => void review.push({ row, reason });
    const id = cell(r, "id");
    if (!id) return hold("No payment ID.");
    if (id.length > 200 || /\s/.test(id)) return hold("Payment ID isn't in the expected form.");
    const dm = format.date.exec(cell(r, "date"));
    if (!dm || !validYmd(dm[1])) return hold("Date isn't in the expected form (2027-02-16 14:03 UTC).");
    const am = AMOUNT.exec(cell(r, "amount"));
    if (!am) return hold("Amount isn't in the expected form (e.g. 1000.00). Separators, signs and missing decimals aren't guessed.");
    const rf = cell(r, "refunded");
    const rm = AMOUNT.exec(rf);
    if (!rm) return hold("Amount refunded isn't in the expected form (e.g. 0.00).");
    const currency = cell(r, "currency").toUpperCase();
    if (!ACCEPTED_CURRENCIES.includes(currency)) return hold(`Currency "${cell(r, "currency")}" isn't one PULSE keeps (${ACCEPTED_CURRENCIES.join(" or ")}).`);
    const word = cell(r, "status").toLowerCase();
    const mapped = Object.prototype.hasOwnProperty.call(format.statuses, word) ? format.statuses[word] : undefined;
    if (!mapped) return hold(`Status "${cell(r, "status")}" isn't one this format knows.`);
    // Customer id and email identify people: too long is held for review, never shortened into another identity.
    if (cell(r, "customer").length > 200 || /\s/.test(cell(r, "customer"))) return hold("Customer ID isn't in the expected form.");
    if (cell(r, "email").length > 254 || /\s/.test(cell(r, "email"))) return hold("Customer email isn't in the expected form.");
    const amountMinor = Number(am[1]) * 100 + Number(am[2]);
    const refundedMinor = Number(rm[1]) * 100 + Number(rm[2]);
    if (amountMinor === 0) return hold("Amount is zero.");
    // Any refund at all, partial or full, is a person's call.
    const status = refundedMinor > 0 && mapped === "succeeded" ? "refunded" : mapped;
    payments.push({
      externalId: id,
      kind: "payment",
      status,
      amountMinor,
      currency,
      paidOn: dm[1],
      customerRef: cell(r, "customer") || null,
      customerEmail: cell(r, "email") || null,
    });
    if (!dateFrom || dm[1] < dateFrom) dateFrom = dm[1];
    if (!dateTo || dm[1] > dateTo) dateTo = dm[1];
  });

  const ymdOrNull = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) && validYmd(s) ? s : null);
  // Only a time that states its timezone is kept; the engine treats anything else as unknown.
  const exportedAt = instantMs(provenance.exportedAt) !== null ? provenance.exportedAt : null;
  return {
    ok: true,
    format,
    review,
    ignoredHeaders,
    dateFrom,
    dateTo,
    batch: {
      source: format.source,
      sourceAccount: provenance.sourceAccount.trim(),
      environment: provenance.environment,
      exportedAt,
      coversFrom: ymdOrNull(provenance.coversFrom),
      coversTo: ymdOrNull(provenance.coversTo),
      payments,
    },
  };
}

// ---------------------------------------------------------------- a chosen file, before reading rows

/** What the founder states about a chosen export. Every new file starts from this: nothing carries over. */
export const emptyProvenance = (): Provenance => ({ sourceAccount: "", environment: "unknown", exportedAt: null, coversFrom: null, coversTo: null });

export type ChosenExport = { fileName: string; text: string; provenance: Provenance; business: string };
type FileLike = { name: string; size: number; text: () => Promise<string> };

/**
 * Reads one chosen file locally (never uploaded). While no layout is verified, refuses without opening
 * the file. Otherwise checks name and size first, then reads the text.
 */
export async function readChosenExport(f: FileLike | undefined, enabled = FILE_IMPORT_ENABLED): Promise<{ value: ChosenExport } | { error: string } | null> {
  if (!f) return null;
  if (!enabled) return { error: NOT_SUPPORTED_YET };
  if (!/\.csv$/i.test(f.name)) return { error: "Choose the export as a .csv file." };
  if (!(f.size >= 0) || f.size > MAX_EXPORT_BYTES) return { error: `That file is over ${MAX_EXPORT_BYTES / 1_000_000} MB. Export a shorter date range.` };
  let text: string;
  try {
    text = await f.text();
  } catch {
    return { error: "The file couldn't be read. Choose it again." };
  }
  return { value: { fileName: f.name.slice(0, 200), text, provenance: emptyProvenance(), business: "" } };
}
