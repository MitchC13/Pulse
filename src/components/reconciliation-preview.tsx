"use client";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { Badge, Notice, cn } from "./ui";
import { readChosenExport, readExport, type ChosenExport } from "@/lib/reconcile-csv";
import { emptyPick, runPick, type Pick } from "@/lib/pick-guard";
import {
  formatMinor,
  reconcile,
  type ExpectedOutcome,
  type PulseAccount,
  type PulseCollection,
  type PulseEngagement,
  type ReconcileConfig,
  type Reconciliation,
  type ReconciledPayment,
  type SourceBatch,
} from "@/lib/reconcile";
import sample from "@/lib/__fixtures__/payments/synthetic-reconciliation.json";

/**
 * Local, proposal-only payment check. Two parts, kept apart:
 * - The synthetic sample: made-up data only, to show how results look.
 * - A file you choose: never uploaded. While no export layout has been checked against a real export,
 *   every file is refused without being opened; and comparison with PULSE's own records is
 *   switched off until PULSE can load a complete, consistent snapshot of them.
 * Nothing here records, confirms or changes money, in PULSE or in Stripe/Whop.
 */
export function ReconciliationPreview({ comparisonOff }: { comparisonOff: string }) {
  const [mode, setMode] = useState<"sample" | "export">("sample");
  return (
    <div className="space-y-6">
      <Notice tone="plan" title="Proposal only, nothing connected">
        This page doesn&apos;t contact Stripe or Whop, doesn&apos;t send any file to PULSE, and doesn&apos;t record, confirm or change any payment. Revenue still counts only once a founder confirms a payment.
      </Notice>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="What to look at">
        {(["sample", "export"] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => setMode(m)}
            className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", mode === m ? "border-accent bg-accent-soft text-accent" : "border-line bg-surface text-muted hover:text-text")}
          >
            {m === "sample" ? "Synthetic sample" : "Try a file (not supported yet)"}
          </button>
        ))}
      </div>
      {mode === "sample" ? <SampleCheck /> : <ExportCheck comparisonOff={comparisonOff} />}
    </div>
  );
}

// ---------------------------------------------------------------- the synthetic sample (no PULSE data)

function SampleCheck() {
  const r = useMemo(
    () =>
      reconcile(
        {
          // The JSON is the synthetic fixture the tests use; its string fields widen when imported.
          accounts: sample.accounts as unknown as PulseAccount[],
          engagements: sample.engagements as unknown as PulseEngagement[],
          collections: sample.collections as unknown as PulseCollection[],
          batches: sample.batches as unknown as SourceBatch[],
        },
        {
          asOf: sample.asOf,
          asOfInstant: sample.asOfInstant,
          sourceAccounts: sample.sourceAccounts,
          accountInventory: sample.accountInventory as unknown as ReconcileConfig["accountInventory"],
        },
      ),
    [],
  );
  const names = Object.fromEntries(sample.accounts.map((a) => [a.id, a.name]));
  return (
    <>
      <Notice tone="accent" title="Synthetic sample: not real data">
        Made-up customers, bills and payments, as of {sample.asOf}, showing each kind of result. None of it is real, none of it came from Stripe, Whop or PULSE, and it says nothing about what real exports look like.
      </Notice>
      <Results r={r} names={names} />
    </>
  );
}

// ---------------------------------------------------------------- a file the founder chooses

function ExportCheck({ comparisonOff }: { comparisonOff: string }) {
  const [pick, setPick] = useState<Pick<ChosenExport>>(emptyPick<ChosenExport>());
  const seq = useRef(0);
  const read = pick.status === "ready" ? readExport(pick.value.text, pick.value.provenance) : null;

  function onFile(f: File | undefined) {
    // Every new file starts from nothing; a slower read of an earlier file is ignored when it finishes.
    void runPick(++seq.current, setPick, () => readChosenExport(f));
  }

  return (
    <div className="space-y-6">
      <Notice tone="warn" title="Real Stripe and Whop files can't be read yet">
        No export layout has been checked against a real export, so a chosen file is refused without being opened: nothing in it is read, shown, matched or sent. {comparisonOff}
      </Notice>
      <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong bg-surface px-6 py-8 text-center hover:border-accent">
        <span className="tile tile-violet size-12 rounded-2xl">{pick.status === "ready" ? <FileSpreadsheet size={22} /> : <Upload size={22} />}</span>
        <span className="text-sm font-semibold text-ink">{pick.status === "reading" ? "Checking…" : pick.status === "ready" ? pick.value.fileName : "Choose a .csv file"}</span>
        <span className="max-w-md text-xs text-muted">For now it will be refused without being opened. It is never uploaded.</span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            onFile(f);
          }}
          data-testid="recon-file"
        />
      </label>
      {pick.status === "error" && <Notice tone="danger">{pick.error}</Notice>}
      {read && !read.ok && <Notice tone="danger" title="Not read">{read.error}</Notice>}
      {read?.ok && <Notice tone="warn" title="Not compared">{comparisonOff}</Notice>}
    </div>
  );
}

// ---------------------------------------------------------------- results

const PAY_LABEL: Record<ReconciledPayment["outcome"], { label: string; tone: "good" | "muted" | "warn" | "accent" }> = {
  suggested_match: { label: "Suggested match", tone: "accent" },
  already_recorded: { label: "Already in PULSE", tone: "good" },
  not_money: { label: "Not collected", tone: "muted" },
  exception: { label: "Needs a person", tone: "warn" },
};
const BILL_LABEL: Record<ExpectedOutcome, { label: string; tone: "good" | "muted" | "warn" | "accent" | "danger" | "plan" }> = {
  confirmed: { label: "Confirmed", tone: "good" },
  recorded_unconfirmed: { label: "Recorded, awaiting a founder", tone: "plan" },
  seen_in_source: { label: "Seen in export", tone: "accent" },
  in_review: { label: "In review", tone: "warn" },
  no_match_found: { label: "No match found in covered window: review", tone: "warn" },
  not_covered: { label: "Unknown: not covered", tone: "muted" },
  not_due: { label: "Not due yet", tone: "muted" },
};

function Results({ r, names }: { r: Reconciliation; names: Record<string, string> }) {
  const [tab, setTab] = useState<"payments" | "review" | "bills">("payments");
  const n = (o: ReconciledPayment["outcome"]) => r.payments.filter((p) => p.outcome === o).length;
  const who = (id?: string) => (id ? names[id] ?? "Customer" : "—");
  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]" data-testid="recon-results">
      <div className="p-6 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">What the comparison suggests</h2>
          <Badge tone="plan">PROPOSAL</Badge>
          <Badge tone="warn">SYNTHETIC</Badge>
        </div>
        <p className="mt-0.5 text-[13px] text-muted">As of {r.asOfInstant ?? r.asOf}. Nothing has been saved or confirmed.</p>
        <ul className="mt-4 space-y-1 text-xs text-muted">
          {r.sources.map((s) => (
            <li key={`${s.source}:${s.sourceAccount}`}>
              <span className="font-semibold text-text">{s.source === "stripe" ? "Stripe" : "Whop"} · {s.sourceAccount || "(no account)"}</span>
              {" · "}{s.environment === "live" ? "live" : s.environment === "test" ? "test data" : "live/test not stated"}
              {" · "}{s.business ?? "business not decided"}
              {" · "}{s.timeIssue ? "export time unknown" : `exported ${s.exportedAt} (${s.ageDays} days before the check${s.fresh ? "" : ", out of date"})`}
              {" · "}{s.coversFrom && s.coversTo ? `covers ${s.coversFrom} to ${s.coversTo}` : "coverage unknown"}
            </li>
          ))}
        </ul>
        <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Item label="Suggested matches" value={n("suggested_match")} />
          <Item label="Already in PULSE" value={n("already_recorded")} />
          <Item label="Need a person" value={n("exception")} />
          <Item label="Not collected" value={n("not_money")} />
        </dl>
        {Object.keys(r.suggestedMinor).length > 0 && (
          <p className="mt-3 text-xs text-muted">
            Suggested matches total {Object.entries(r.suggestedMinor).map(([c, v]) => formatMinor(v, c)).join(" + ")}, per currency. Not revenue: each one still has to be recorded and confirmed by a founder.
          </p>
        )}
      </div>
      <div className="border-t border-line px-6 py-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Result sections">
          {([
            ["payments", "Payments", r.payments.length],
            ["review", "For review", r.exceptions.length],
            ["bills", "Expected bills", r.expected.length],
          ] as const).map(([t, label, count]) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn("rounded-full border px-3 py-1 text-xs font-semibold", tab === t ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:text-text")}
            >
              {label} <span className="tabular-nums">{count}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto border-t border-line">
        {tab === "payments" && (
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                <th className="px-6 py-2 font-medium">Payment</th>
                <th className="px-3 py-2 font-medium">Paid</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="px-3 py-2 font-medium">Customer</th>
                <th className="px-6 py-2 font-medium">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.payments.map((p) => (
                <tr key={`${p.source}:${p.sourceAccount}:${p.externalId}`}>
                  <td className="px-6 py-2"><span className="font-mono text-[12px] text-text">{p.externalId}</span><div className="text-[11px] text-faint">{p.source === "stripe" ? "Stripe" : "Whop"}</div></td>
                  <td className="px-3 py-2 text-muted">{p.paidOn}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMinor(p.amountMinor, p.currency)}</td>
                  <td className="px-3 py-2 text-muted">{who(p.accountId)}</td>
                  <td className="px-6 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={PAY_LABEL[p.outcome].tone}>{PAY_LABEL[p.outcome].label}</Badge>
                      {p.outcome === "suggested_match" && <span className="text-[11px] text-faint">clear · by {p.identifiedBy === "customer_id_and_email" ? "customer id and email" : p.identifiedBy === "customer_id" ? "customer id" : "email"}</span>}
                    </div>
                    <div className="mt-0.5 text-xs text-muted">{p.reason}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {tab === "review" && (
          r.exceptions.length === 0 ? (
            <p className="px-6 py-4 text-sm text-muted">Nothing needs a person.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {r.exceptions.map((e, i) => (
                <li key={i} className="px-6 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="warn">{e.code.replaceAll("_", " ")}</Badge>
                    {e.externalId && <span className="font-mono text-[12px] text-faint">{e.externalId}</span>}
                    {e.accountId && <span className="text-xs text-muted">{who(e.accountId)}</span>}
                  </div>
                  <p className="mt-1 text-xs text-text">{e.message}</p>
                </li>
              ))}
            </ul>
          )
        )}
        {tab === "bills" && (
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                <th className="px-6 py-2 font-medium">Customer</th>
                <th className="px-3 py-2 font-medium">Due</th>
                <th className="px-3 py-2 text-right font-medium">Amount</th>
                <th className="px-6 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.expected.map((x) => (
                <tr key={x.id}>
                  <td className="px-6 py-2 text-text">{who(x.accountId)}</td>
                  <td className="px-3 py-2 text-muted">{x.dueOn}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatMinor(x.amountMinor, x.currency)}</td>
                  <td className="px-6 py-2">
                    <Badge tone={BILL_LABEL[x.outcome].tone}>{BILL_LABEL[x.outcome].label}</Badge>
                    {x.coverageNote && <div className="mt-0.5 text-xs text-muted">{x.coverageNote}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}

function Item({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-medium uppercase tracking-wide text-faint">{label}</dt>
      <dd className="mt-0.5 font-semibold text-ink">{value}</dd>
    </div>
  );
}
