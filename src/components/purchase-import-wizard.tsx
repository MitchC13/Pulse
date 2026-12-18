"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, FileSpreadsheet, Upload } from "lucide-react";
import { Button, Field, Notice, cn, inputClass } from "./ui";
import { parseCsv } from "@/lib/csv";
import {
  DELIVERY_STATUSES,
  NO_PRODUCT,
  PURCHASE_FIELDS,
  buildPurchases,
  detectDateOrder,
  detectSource,
  guessPurchaseMapping,
  listProducts,
  totalsByCurrency,
  type DateOrder,
  type DeliveryStatus,
  type PurchaseDraft,
  type PurchaseMap,
} from "@/lib/purchases";
import type { PurchaseImportResult } from "@/app/(app)/crm-actions";

type Offer = { id: string; name: string; business: string; billing: string };
type Source = "stripe" | "quickbooks" | "csv";

const MAX_ROWS = 20_000;
const BATCH = 250;
const STATUS_LABEL: Record<DeliveryStatus, string> = {
  onboarding: "Still onboarding",
  active: "Active",
  paused: "Paused",
  cancelled: "Cancelled / ended",
  completed: "Completed",
};
const SOURCE_LABEL: Record<Source, string> = { stripe: "Stripe export", quickbooks: "QuickBooks export", csv: "Other spreadsheet" };

const fmt = (v: number, cur: string) =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency: cur, currencyDisplay: "code", maximumFractionDigits: 2 }).format(v);
const fmtTotals = (t: Record<string, number>) =>
  Object.keys(t).length ? Object.entries(t).map(([c, v]) => fmt(v, c)).join(" + ") : "nothing";

/** Best guess of which offer a product name means: the longest offer name it contains. */
function guessOffer(product: string, offers: Offer[]): string {
  const p = product.toLowerCase();
  const hit = [...offers].sort((a, b) => b.name.length - a.name.length).find((o) => p.includes(o.name.toLowerCase()) || p.includes(o.id.toLowerCase()));
  return hit?.id ?? "";
}

export function PurchaseImportWizard({
  offers,
  today,
  action,
}: {
  offers: Offer[];
  today: string;
  action: (batch: unknown, source: string) => Promise<PurchaseImportResult>;
}) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [grid, setGrid] = useState<string[][] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<PurchaseMap | null>(null);
  const [source, setSource] = useState<Source>("csv");
  const [currency, setCurrency] = useState("CAD");
  const [dateOrder, setDateOrder] = useState<DateOrder>("mdy");
  const [productMap, setProductMap] = useState<Record<string, string>>({});
  const [statusOverride, setStatusOverride] = useState<Record<string, DeliveryStatus>>({});
  const [showAll, setShowAll] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<PurchaseImportResult | null>(null);
  const [pending, start] = useTransition();

  async function onFile(f: File | undefined) {
    setError(null);
    setGrid(null);
    setMap(null);
    setResult(null);
    setConfirmed(false);
    setStatusOverride({});
    if (!f) return;
    if (/\.xlsx?$/i.test(f.name)) {
      setError("Save the Excel file as CSV first (File → Save as → CSV), then choose the CSV here.");
      return;
    }
    if (!/\.(csv|txt|tsv)$/i.test(f.name)) {
      setError("Choose a CSV file (exported from Stripe, QuickBooks, Excel or Google Sheets).");
      return;
    }
    if (f.size > 15_000_000) {
      setError("That file is over 15 MB. Export a shorter date range and import it in parts.");
      return;
    }
    const rows = parseCsv(await f.text());
    if (rows.length < 2) {
      setError("The file needs a header row and at least one payment.");
      return;
    }
    if (rows.length - 1 > MAX_ROWS) {
      setError(`That file has ${(rows.length - 1).toLocaleString()} rows. Import up to ${MAX_ROWS.toLocaleString()} at a time.`);
      return;
    }
    const m = guessPurchaseMapping(rows[0]);
    const data = rows.slice(1);
    setFileName(f.name);
    setGrid(rows);
    setMap(m);
    setSource(detectSource(rows[0]));
    const order = m.paid_date >= 0 ? detectDateOrder(data.map((r) => r[m.paid_date] ?? "")) : "mdy";
    setDateOrder(order === "dmy" ? "dmy" : "mdy");
    const pm: Record<string, string> = {};
    for (const p of listProducts(data, m)) pm[p.product] = p.product === NO_PRODUCT ? "" : guessOffer(p.product, offers);
    setProductMap(pm);
  }

  const headers = grid?.[0] ?? [];
  const data = useMemo(() => grid?.slice(1) ?? [], [grid]);
  const products = useMemo(() => (map ? listProducts(data, map) : []), [data, map]);
  const dateUnclear = useMemo(
    () => (map && map.paid_date >= 0 ? detectDateOrder(data.map((r) => r[map.paid_date] ?? "")) === "unclear" : false),
    [data, map],
  );
  const built = useMemo(
    () => (map ? buildPurchases(data, map, { productMap, offers, defaultCurrency: currency, dateOrder, today }) : { purchases: [], skipped: [] }),
    [data, map, productMap, offers, currency, dateOrder, today],
  );
  const purchases: PurchaseDraft[] = useMemo(
    () => built.purchases.map((p) => (statusOverride[p.key] ? { ...p, status: statusOverride[p.key], status_guessed: false } : p)),
    [built.purchases, statusOverride],
  );
  const payments = purchases.flatMap((p) => p.payments);
  const totals = totalsByCurrency(payments);
  const customers = new Set(purchases.map((p) => p.customerKey)).size;
  const onboarding = purchases.filter((p) => p.status === "onboarding").length;
  const guessed = purchases.filter((p) => p.status_guessed).length;
  const fromPayments = purchases.filter((p) => p.price_from_payments).length;
  const skippedReasons = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of built.skipped) m.set(s.reason, (m.get(s.reason) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [built.skipped]);

  const hasAmount = map && (map.paid_amount >= 0 || map.price >= 0);
  const hasDate = map && (map.paid_date >= 0 || map.purchase_date >= 0);
  const hasCustomer = map && (map.email >= 0 || map.customer_name >= 0 || map.customer_ref >= 0 || map.organization >= 0);
  const blocker = !hasCustomer ? "Match a customer name or email column" : !hasAmount ? "Match the amount column" : !hasDate ? "Match a date column" : purchases.length === 0 ? "Nothing to import: match products to offers" : null;

  function runImport() {
    setResult(null);
    start(async () => {
      const send = purchases.map((p) => ({
        key: p.key,
        customer: p.customer,
        offer_id: p.offer_id,
        start_date: p.start_date,
        sold_amount: p.sold_amount,
        currency: p.currency,
        status: p.status,
        payments: p.payments,
      }));
      const total: PurchaseImportResult = {
        ok: true, customers_created: 0, customers_matched: 0, purchases_created: 0, purchases_existing: 0, payments_created: 0,
        payments_existing: 0, payments_possible_duplicate: 0, possible_duplicates: [], onboarding_started: 0, collected: {}, errors: [],
      };
      setProgress({ done: 0, total: send.length });
      for (let i = 0; i < send.length; i += BATCH) {
        let r: PurchaseImportResult;
        try {
          r = await action(send.slice(i, i + BATCH), source);
        } catch {
          r = { ok: false, message: "The connection dropped. Run the import again: anything already imported is skipped." };
        }
        if (!r.ok) {
          setResult({ ...total, ok: false, message: `${r.message ?? "Import stopped."} ${i} of ${send.length} purchases were sent before it stopped.` });
          setProgress(null);
          return;
        }
        for (const k of ["customers_created", "customers_matched", "purchases_created", "purchases_existing", "payments_created", "payments_existing", "payments_possible_duplicate", "onboarding_started"] as const)
          total[k] = (total[k] ?? 0) + (r[k] ?? 0);
        total.possible_duplicates = [...(total.possible_duplicates ?? []), ...(r.possible_duplicates ?? [])];
        total.errors = [...(total.errors ?? []), ...(r.errors ?? []).map((e) => ({ ...e, purchase: e.purchase + i }))];
        for (const [c, v] of Object.entries(r.collected ?? {})) total.collected![c] = Math.round(((total.collected![c] ?? 0) + Number(v)) * 100) / 100;
        setProgress({ done: Math.min(i + BATCH, send.length), total: send.length });
      }
      setProgress(null);
      setResult(total);
    });
  }

  const card = "rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-card)]";
  const h2 = "text-[17px] font-bold tracking-[-0.02em] text-ink";
  const sub = "mt-0.5 text-[13px] text-muted";

  return (
    <div className="space-y-6">
      <label
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong bg-surface px-6 py-10 text-center transition-colors hover:border-accent",
          grid && "py-6",
        )}
      >
        <span className="tile tile-violet size-12 rounded-2xl">{grid ? <FileSpreadsheet size={22} /> : <Upload size={22} />}</span>
        <span className="text-sm font-semibold text-ink">{fileName ?? "Choose a CSV file"}</span>
        <span className="max-w-md text-xs text-muted">
          {grid
            ? `${data.length.toLocaleString()} rows found. Choose a different file to start over.`
            : "A Stripe payments export, a QuickBooks sales report, or your own sheet, saved as CSV. It's read in your browser; nothing is saved until you press Import."}
        </span>
        <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {error && <Notice tone="danger">{error}</Notice>}

      {grid && map && (
        <>
          {/* 1. Columns */}
          <section className={card}>
            <h2 className={h2}>1 · Match the columns</h2>
            <p className={sub}>
              Looks like a <strong>{SOURCE_LABEL[source]}</strong>. We guessed the columns from the headers; fix anything that&apos;s wrong.
            </p>
            {(["customer", "purchase", "payment"] as const).map((g) => (
              <div key={g} className="mt-5">
                <p className="eyebrow mb-2">{g === "customer" ? "Customer" : g === "purchase" ? "What they bought" : "Each payment"}</p>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {PURCHASE_FIELDS.filter((f) => f.group === g).map((f) => (
                    <Field key={f.id} label={f.label} htmlFor={`pmap-${f.id}`} hint={f.hint}>
                      <select
                        id={`pmap-${f.id}`}
                        value={map[f.id]}
                        onChange={(e) => {
                          setMap({ ...map, [f.id]: Number(e.target.value) });
                          setStatusOverride({});
                        }}
                        className={inputClass}
                      >
                        <option value={-1}>Not in this file</option>
                        {headers.map((h, i) => (
                          <option key={i} value={i}>{h || `Column ${i + 1}`}</option>
                        ))}
                      </select>
                    </Field>
                  ))}
                </div>
              </div>
            ))}
            <div className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-3">
              <Field label="Where is this file from?" htmlFor="p-source" hint="Re-importing from the same place skips what's already in.">
                <select id="p-source" value={source} onChange={(e) => setSource(e.target.value as Source)} className={inputClass}>
                  {(Object.keys(SOURCE_LABEL) as Source[]).map((s) => (
                    <option key={s} value={s}>{SOURCE_LABEL[s]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Currency when the file doesn't say" htmlFor="p-cur" hint="Amounts are never converted between currencies.">
                <select id="p-cur" value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputClass}>
                  <option value="CAD">CAD</option>
                  <option value="USD">USD</option>
                </select>
              </Field>
              <Field label="Dates are written" htmlFor="p-dates" hint={dateUnclear ? "Can't tell from this file. Check a date you know." : "Worked out from the file."}>
                <select id="p-dates" value={dateOrder} onChange={(e) => setDateOrder(e.target.value as DateOrder)} className={inputClass}>
                  <option value="mdy">Month first (03/04 = March 4)</option>
                  <option value="dmy">Day first (03/04 = 3 April)</option>
                </select>
              </Field>
            </div>
            {dateUnclear && (
              <div className="mt-4">
                <Notice tone="warn">Every date in this file could be read either way. Check the preview below against a payment you remember.</Notice>
              </div>
            )}
          </section>

          {/* 2. Products */}
          <section className={card}>
            <h2 className={h2}>2 · Which offer is each product?</h2>
            <p className={sub}>Pick the PULSE offer for each product in the file. Choose “Don&apos;t import” for anything that isn&apos;t a sale to a customer (fees, transfers, merch…).</p>
            <div className="mt-4 divide-y divide-line rounded-xl border border-line">
              {products.map((p) => (
                <div key={p.product} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className={cn("truncate text-sm font-semibold", p.product === NO_PRODUCT ? "text-muted" : "text-ink")}>{p.product}</p>
                    <p className="text-xs text-faint">{p.rows.toLocaleString()} rows</p>
                  </div>
                  <select
                    aria-label={`Offer for ${p.product}`}
                    value={productMap[p.product] ?? ""}
                    onChange={(e) => setProductMap({ ...productMap, [p.product]: e.target.value })}
                    className={cn(inputClass, "w-full sm:w-72")}
                  >
                    <option value="">Don&apos;t import</option>
                    {offers.map((o) => (
                      <option key={o.id} value={o.id}>{o.name} ({o.business})</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </section>

          {/* 3. Review */}
          <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]">
            <div className="px-6 pb-4 pt-5">
              <h2 className={h2}>3 · Check before importing</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-4">
                {[
                  { k: "Customers", v: customers.toLocaleString() },
                  { k: "Purchases", v: purchases.length.toLocaleString() },
                  { k: "Payments", v: payments.length.toLocaleString() },
                  { k: "Money received", v: fmtTotals(totals) },
                ].map((s) => (
                  <div key={s.k} className="rounded-xl bg-canvas px-4 py-3">
                    <p className="text-xs text-muted">{s.k}</p>
                    <p className="mt-0.5 text-[15px] font-bold text-ink">{s.v}</p>
                  </div>
                ))}
              </div>
              <ul className="mt-4 space-y-1 text-[13px] text-muted">
                <li>
                  <strong className="text-ink">{onboarding}</strong> still onboarding: they get the onboarding checklist, scheduled from today. Change any status in the table.
                </li>
                {guessed > 0 && (
                  <li>
                    <strong className="text-ink">{guessed}</strong> statuses are guesses: one-time sales from the last 45 days → onboarding, older → completed; subscriptions paid in the last 45 days → active, otherwise ended.
                  </li>
                )}
                {fromPayments > 0 && (
                  <li>
                    <strong className="text-ink">{fromPayments}</strong> sold prices come from what was paid (the file has no price): one-time = total paid, subscriptions = latest payment.
                  </li>
                )}
                {skippedReasons.length > 0 && (
                  <li>
                    <strong className="text-ink">{built.skipped.length}</strong> rows left out: {skippedReasons.slice(0, 6).map(([r, n]) => `${r} (${n})`).join(" · ")}
                    {skippedReasons.length > 6 ? " · …" : ""}
                  </li>
                )}
              </ul>
            </div>
            {purchases.length > 0 && (
              <div className="overflow-x-auto border-t border-line">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-faint">
                      {["Customer", "Offer", "Since", "Sold price", "Paid", "Status"].map((h) => (
                        <th key={h} className="px-4 py-2.5 font-semibold first:pl-6">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {(showAll ? purchases : purchases.slice(0, 25)).map((p) => (
                      <tr key={p.key}>
                        <td className="px-4 py-2.5 pl-6">
                          <p className="font-semibold text-ink">{p.customer.name ?? p.customer.email}</p>
                          {p.customer.email && p.customer.name && <p className="text-xs text-faint">{p.customer.email}</p>}
                        </td>
                        <td className="px-4 py-2.5">{offers.find((o) => o.id === p.offer_id)?.name}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{p.start_date}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {fmt(p.sold_amount, p.currency)}
                          {p.price_from_payments && <span className="ml-1 text-xs text-faint" title="Taken from payments">*</span>}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {p.payments.length ? `${fmtTotals(totalsByCurrency(p.payments))} · ${p.payments.length}×` : <span className="text-faint">no payments</span>}
                        </td>
                        <td className="px-4 py-2.5">
                          <select
                            aria-label={`Status for ${p.customer.name ?? p.customer.email}`}
                            value={p.status}
                            onChange={(e) => setStatusOverride({ ...statusOverride, [p.key]: e.target.value as DeliveryStatus })}
                            className={cn(inputClass, "py-1.5", p.status_guessed && "italic")}
                          >
                            {DELIVERY_STATUSES.map((s) => (
                              <option key={s} value={s}>{STATUS_LABEL[s]}{p.status_guessed && s === p.status ? " (guess)" : ""}</option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {purchases.length > 25 && (
                  <div className="border-t border-line px-6 py-3">
                    <button type="button" onClick={() => setShowAll(!showAll)} className="text-[13px] font-semibold text-accent hover:underline">
                      {showAll ? "Show fewer" : `Show all ${purchases.length.toLocaleString()} purchases`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* 4. Confirm */}
          {!result?.ok && (
            <section className={card}>
              <Notice tone="accent" title="Safe to run more than once">
                Purchases and payments already imported from the same place are skipped. A payment that matches one already in PULSE from somewhere else
                (same customer, day and amount, e.g. Stripe and QuickBooks) is left out and listed so you can check it.
              </Notice>
              <label className="mt-4 flex items-start gap-3 text-sm text-text">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 size-4 accent-[var(--color-accent)]" />
                <span>
                  I confirm these {payments.length.toLocaleString()} payments ({fmtTotals(totals)}) were received. They&apos;ll count as collected revenue, confirmed by me.
                </span>
              </label>
              {progress && (
                <div className="mt-4">
                  <div className="h-2 overflow-hidden rounded-full bg-canvas">
                    <div className="h-full bg-brand transition-all" style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} />
                  </div>
                  <p className="mt-1.5 text-xs text-muted">{progress.done.toLocaleString()} of {progress.total.toLocaleString()} purchases imported…</p>
                </div>
              )}
              {result && !result.ok && (
                <div className="mt-4">
                  <Notice tone="danger">{result.message}</Notice>
                </div>
              )}
              <div className="mt-4 flex justify-end">
                <Button variant="primary" onClick={runImport} disabled={!!blocker || !confirmed || pending} title={blocker ?? (!confirmed ? "Tick the box to confirm the payments" : undefined)}>
                  {pending ? "Importing…" : `Import ${purchases.length.toLocaleString()} purchases`}
                </Button>
              </div>
              {blocker && <p className="mt-2 text-right text-xs text-faint">{blocker}</p>}
            </section>
          )}

          {result?.ok && <ImportSummary r={result} />}
        </>
      )}
    </div>
  );
}

function ImportSummary({ r }: { r: PurchaseImportResult }) {
  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
      <div className="flex items-center gap-2">
        <CheckCircle2 className="text-good" size={20} />
        <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">Import finished</h2>
      </div>
      <ul className="mt-3 space-y-1 text-sm text-text">
        <li>{r.purchases_created} purchases added{r.purchases_existing ? ` · ${r.purchases_existing} already in PULSE` : ""}</li>
        <li>{r.payments_created} payments added ({fmtTotals(r.collected ?? {})}){r.payments_existing ? ` · ${r.payments_existing} already in PULSE` : ""}</li>
        <li>{r.customers_created} new customers · {r.customers_matched} matched to customers already in PULSE</li>
        <li>{r.onboarding_started} onboarding checklists started</li>
      </ul>
      {(r.payments_possible_duplicate ?? 0) > 0 && (
        <div className="mt-4">
          <Notice tone="warn" title={`${r.payments_possible_duplicate} payments look like ones already in PULSE, so they were left out`}>
            <ul className="mt-1 space-y-0.5">
              {(r.possible_duplicates ?? []).slice(0, 15).map((d, i) => (
                <li key={i}>
                  {d.customer} · {d.date} · {fmt(d.amount, d.currency)} (already from {d.already_from})
                </li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
      {(r.errors?.length ?? 0) > 0 && (
        <div className="mt-4">
          <Notice tone="danger" title={`${r.errors!.length} purchases weren't imported`}>
            <ul className="mt-1 space-y-0.5">
              {r.errors!.slice(0, 15).map((e, i) => (
                <li key={i}>{e.customer}: {e.error}</li>
              ))}
            </ul>
          </Notice>
        </div>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <Link href="/customers" className="text-sm font-semibold text-accent hover:underline">See customers →</Link>
        <Link href="/finance#collected" className="text-sm font-semibold text-accent hover:underline">See collected revenue →</Link>
        <Link href="/delivery" className="text-sm font-semibold text-accent hover:underline">See onboarding →</Link>
      </div>
    </section>
  );
}
