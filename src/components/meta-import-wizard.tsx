"use client";
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, FileSpreadsheet, Upload } from "lucide-react";
import { Badge, Button, Field, Notice, cn, inputClass } from "./ui";
import { parseCsv } from "@/lib/csv";
import {
  MAX_META_ROWS,
  parseMetaExport,
  sha256Hex,
  type CampaignChoice,
  type Currency,
  type MetaImportCampaign,
  type MetaImportPayload,
  type MetaImportReport,
  type MetaParse,
} from "@/lib/meta-ads";
import type { MetaImportResult } from "@/app/(app)/ops-actions";

type Existing = { id: string; name: string; currency: string };
type Option = { id: string; name: string };

const fmt = (v: number, cur: string) =>
  new Intl.NumberFormat("en-CA", { style: "currency", currency: cur, currencyDisplay: "code", maximumFractionDigits: 2 }).format(v);
const count = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;

export function MetaImportWizard({
  existing,
  businesses,
  pipelines,
  action,
}: {
  existing: Existing[];
  businesses: Option[];
  pipelines: Option[];
  action: (payload: unknown, apply: boolean) => Promise<MetaImportResult>;
}) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [sha, setSha] = useState<string | null>(null);
  const [parsed, setParsed] = useState<Extract<MetaParse, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [currency, setCurrency] = useState<Currency | "">("");
  const [choices, setChoices] = useState<Record<string, CampaignChoice>>({});
  const [report, setReport] = useState<MetaImportReport | null>(null);
  const [stale, setStale] = useState(false);
  const [result, setResult] = useState<MetaImportReport | null>(null);
  const [pending, start] = useTransition();

  async function onFile(f: File | undefined) {
    setError(null);
    setParsed(null);
    setReport(null);
    setResult(null);
    setChoices({});
    if (!f) return;
    if (!/\.(csv|txt|tsv)$/i.test(f.name)) {
      setError("Export the report as CSV (Ads Manager → Reports → Export table data → .csv).");
      return;
    }
    if (f.size > 8_000_000) {
      setError("That file is over 8 MB. Export a shorter date range.");
      return;
    }
    const text = await f.text();
    const p = parseMetaExport(parseCsv(text));
    if (!p.ok) {
      setError(p.error);
      return;
    }
    if (p.rows.length > MAX_META_ROWS) {
      setError(`That export has ${p.rows.length.toLocaleString()} campaign-days. Upload up to ${MAX_META_ROWS.toLocaleString()} at a time (a shorter date range).`);
      return;
    }
    setFileName(f.name);
    setSha(await sha256Hex(text));
    setParsed(p);
    setCurrency(p.currency ?? "");
  }

  const payload = useMemo<MetaImportPayload | null>(
    () =>
      parsed && fileName && currency
        ? { file_name: fileName, sha256: sha, currency, rows: parsed.rows, campaigns: choices }
        : null,
    [parsed, fileName, sha, currency, choices],
  );

  function run(apply: boolean) {
    if (!payload) return;
    setError(null);
    start(async () => {
      const res = await action(payload, apply);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      if (apply) {
        setResult(res.report);
        setReport(null);
      } else {
        setReport(res.report);
        setStale(false);
      }
    });
  }

  function choose(key: string, c: CampaignChoice) {
    setChoices((prev) => ({ ...prev, [key]: c }));
    setStale(true);
  }

  if (result) return <Done report={result} />;

  const changes = report ? report.days.new + report.days.revised + report.campaigns_created : 0;
  const sameCurrency = existing.filter((e) => e.currency === currency);

  return (
    <div className="space-y-6">
      <label
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong bg-surface px-6 py-10 text-center transition-colors hover:border-accent",
          parsed && "py-6",
        )}
      >
        <span className="tile tile-violet size-12 rounded-2xl">{parsed ? <FileSpreadsheet size={22} /> : <Upload size={22} />}</span>
        <span className="text-sm font-semibold text-ink">{fileName ?? "Choose the Ads Manager export (CSV)"}</span>
        <span className="max-w-md text-xs text-muted">
          {parsed ? "Choose a different file to start over." : "The file is read in your browser. Only campaign names, IDs, days and the numbers below are sent to PULSE."}
        </span>
        <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} data-testid="meta-file" />
      </label>
      {error && <Notice tone="danger">{error}</Notice>}

      {parsed && (
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
          <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">What&apos;s in the file</h2>
          <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Item label="Days covered" value={`${parsed.dateFrom} → ${parsed.dateTo}`} />
            <Item label="Campaigns" value={parsed.campaigns.toLocaleString()} />
            <Item label="Campaign-days" value={`${parsed.rows.length.toLocaleString()}${parsed.level !== "campaign" ? ` (added up from ${parsed.sourceRows.toLocaleString()} ${parsed.level} rows)` : ""}`} />
            <Item label="Amount spent" value={currency ? fmt(parsed.totalCents / 100, currency) : (parsed.totalCents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} />
          </dl>
          <div className="mt-4 flex flex-wrap gap-1.5 text-xs">
            <Col label="Spend" v={parsed.columns.spend} />
            <Col label="Meta campaign ID" v={parsed.columns.campaignId} missing="Not in file: campaigns are matched by name" />
            <Col label="Impressions" v={parsed.columns.impressions} />
            <Col label="Link clicks" v={parsed.columns.clicks} />
            <Col label="Leads" v={parsed.columns.leads} missing="Not in file: leads stay Unknown" />
          </div>
          {(parsed.ignored.blankName > 0 || parsed.ignored.badDate > 0 || parsed.ignored.badNumber > 0) && (
            <ul className="mt-4 space-y-1 text-xs text-muted">
              {parsed.ignored.blankName > 0 && <li>{count(parsed.ignored.blankName, "row")} without a campaign name left out (Ads Manager&apos;s totals line).</li>}
              {parsed.ignored.badDate > 0 && <li className="text-warn">{count(parsed.ignored.badDate, "row")} with a date we couldn&apos;t read left out (e.g. “{parsed.examples.badDate}”). Ads Manager normally writes 2027-01-05.</li>}
              {parsed.ignored.badNumber > 0 && <li className="text-warn">{count(parsed.ignored.badNumber, "row")} with a number we couldn&apos;t read left out (e.g. {parsed.examples.badNumber}).</li>}
            </ul>
          )}
          <div className="mt-5 flex flex-wrap items-end gap-4">
            <Field label="Ad account currency" htmlFor="meta-cur" hint={parsed.currency ? `Read from “${parsed.currencyFrom === "header" ? parsed.columns.spend : "Currency"}”.` : "The file doesn't say. Pick what Ads Manager shows for this account."}>
              <select
                id="meta-cur"
                value={currency}
                disabled={!!parsed.currency}
                onChange={(e) => {
                  setCurrency(e.target.value as Currency);
                  setReport(null);
                }}
                className={cn(inputClass, "w-44")}
              >
                <option value="">Choose…</option>
                <option value="USD">USD</option>
                <option value="CAD">CAD</option>
              </select>
            </Field>
            <Button variant="primary" disabled={!payload || pending} onClick={() => run(false)}>
              {pending && !report ? "Checking…" : report ? "Check again" : "Check against PULSE"}
            </Button>
          </div>
          <p className="mt-2 text-xs text-faint">Checking changes nothing. You&apos;ll see exactly what the import would do first.</p>
        </section>
      )}

      {report && (
        <section className="rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]" data-testid="meta-preview">
          <div className="p-6 pb-4">
            <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">What the import would do</h2>
            <p className="mt-0.5 text-[13px] text-muted">Nothing has been saved yet.</p>
            <dl className="mt-4 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <Item label="New days" value={report.days.new.toLocaleString()} />
              <Item label="Days Meta revised" value={report.days.revised.toLocaleString()} />
              <Item label="Already in PULSE" value={report.days.unchanged.toLocaleString()} />
              <Item label="Left out" value={report.days.skipped.toLocaleString()} />
              <Item label="New PULSE campaigns" value={report.campaigns_created.toLocaleString()} />
              <Item label="Weeks of spend updated" value={report.weeks_updated.toLocaleString()} />
              <Item label="Spend in the import" value={fmt(report.spend_included, report.currency)} />
            </dl>
            {report.same_file_imported && (
              <div className="mt-4">
                <Notice tone="accent">
                  This exact file was imported {new Date(report.same_file_imported.at).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}
                  {report.same_file_imported.by ? ` by ${report.same_file_imported.by}` : ""}. Importing it again changes nothing that hasn&apos;t changed.
                </Notice>
              </div>
            )}
          </div>

          <div className="overflow-x-auto border-t border-line">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                  <th className="px-6 py-2 font-medium">Campaign in the file</th>
                  <th className="px-3 py-2 text-right font-medium">Days</th>
                  <th className="px-3 py-2 text-right font-medium">Spend</th>
                  <th className="px-3 py-2 text-right font-medium">Leads</th>
                  <th className="px-6 py-2 font-medium">In PULSE</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {report.campaigns.map((c) => (
                  <CampaignRow
                    key={c.key}
                    c={c}
                    currency={report.currency}
                    choice={choices[c.key]}
                    existing={sameCurrency}
                    businesses={businesses}
                    pipelines={pipelines}
                    onChoose={(x) => choose(c.key, x)}
                  />
                ))}
              </tbody>
            </table>
          </div>

          {report.conflicts.length > 0 && (
            <div className="border-t border-line px-6 py-4">
              <h3 className="text-sm font-semibold text-ink">Kept as typed in</h3>
              <ul className="mt-2 space-y-1 text-xs text-muted">
                {report.conflicts.map((x) => (
                  <li key={`${x.campaign}-${x.week}`}><span className="font-semibold text-text">{x.campaign}</span>, week of {x.week}: {x.reason}</li>
                ))}
              </ul>
            </div>
          )}
          {report.errors.length > 0 && (
            <details className="border-t border-line px-6 py-4">
              <summary className="cursor-pointer text-sm font-semibold text-warn">{count(report.errors.length, "row")} left out</summary>
              <ul className="mt-2 max-h-60 space-y-1 overflow-y-auto text-xs text-muted">
                {report.errors.map((x) => (
                  <li key={x.row}>{x.campaign ?? "—"}{x.day ? `, ${x.day}` : ""}: {x.reason}</li>
                ))}
              </ul>
            </details>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-line px-6 py-4">
            {stale ? (
              <>
                <Button variant="primary" disabled={pending} onClick={() => run(false)}>{pending ? "Checking…" : "Check again with your choices"}</Button>
                <span className="text-xs text-muted">You changed a campaign choice, so check again before importing.</span>
              </>
            ) : changes === 0 ? (
              <Notice tone="good">Nothing new in this file. PULSE already has all of it.</Notice>
            ) : (
              <>
                <Button variant="primary" disabled={pending} onClick={() => run(true)} data-testid="meta-apply">
                  {pending ? "Importing…" : `Import ${count(report.days.new + report.days.revised, "day")}`}
                </Button>
                <span className="text-xs text-muted">Read-only: nothing is changed in Meta.</span>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function CampaignRow({
  c, currency, choice, existing, businesses, pipelines, onChoose,
}: {
  c: MetaImportCampaign;
  currency: string;
  choice: CampaignChoice | undefined;
  existing: Existing[];
  businesses: Option[];
  pipelines: Option[];
  onChoose: (c: CampaignChoice) => void;
}) {
  const mode = choice?.action ?? (c.action === "matched" ? "matched" : c.action === "conflict" ? "conflict" : c.action);
  const editable = c.action !== "matched" || choice;
  return (
    <tr className="align-top">
      <td className="px-6 py-3">
        <div className="font-semibold text-text">{c.name}</div>
        <div className="text-xs text-faint">{c.meta_id ? `Meta ID ${c.meta_id}` : "No Meta ID in the file"}</div>
      </td>
      <td className="tabular px-3 py-3 text-right">{c.days}</td>
      <td className="tabular px-3 py-3 text-right">{fmt(c.spend, currency)}</td>
      <td className="tabular px-3 py-3 text-right">{c.leads == null ? <span className="text-faint">Unknown</span> : c.leads.toLocaleString()}</td>
      <td className="px-6 py-3">
        {c.action === "matched" && !choice ? (
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Badge tone="good">Adds to</Badge> <span className="font-medium">{c.campaign_name}</span>
          </span>
        ) : c.action === "conflict" && !choice ? (
          <div className="space-y-1.5">
            <Badge tone="danger">Not imported</Badge>
            <p className="text-xs text-danger">{c.message}</p>
            <Chooser c={c} mode="skip" existing={existing} businesses={businesses} pipelines={pipelines} onChoose={onChoose} />
          </div>
        ) : (
          editable && <Chooser c={c} mode={mode} choice={choice} existing={existing} businesses={businesses} pipelines={pipelines} onChoose={onChoose} />
        )}
        {c.action === "conflict" && choice && c.message && <p className="mt-1 text-xs text-danger">{c.message}</p>}
      </td>
    </tr>
  );
}

function Chooser({
  c, mode, choice, existing, businesses, pipelines, onChoose,
}: {
  c: MetaImportCampaign;
  mode: string;
  choice?: CampaignChoice;
  existing: Existing[];
  businesses: Option[];
  pipelines: Option[];
  onChoose: (c: CampaignChoice) => void;
}) {
  const bus = choice?.action === "create" ? choice.business_id ?? c.business_id ?? "TLD" : c.business_id ?? "TLD";
  const pipe = choice?.action === "create" ? choice.pipeline ?? c.pipeline ?? "acquisition" : c.pipeline ?? "acquisition";
  const current = mode === "conflict" ? "skip" : mode;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={`What to do with ${c.name}`}
        value={current === "matched" ? "matched" : current}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "create") onChoose({ action: "create", business_id: bus, pipeline: pipe });
          else if (v === "skip") onChoose({ action: "skip" });
          else if (v === "link" && existing[0]) onChoose({ action: "link", campaign_id: existing[0].id });
        }}
        className={cn(inputClass, "h-8 w-auto py-0 text-xs")}
      >
        {c.action === "matched" && <option value="matched" disabled>Add to {c.campaign_name}</option>}
        <option value="create">New PULSE campaign</option>
        {existing.length > 0 && <option value="link">Add to an existing campaign…</option>}
        <option value="skip">Leave out</option>
      </select>
      {current === "create" && (
        <>
          <select aria-label="Business" value={bus} onChange={(e) => onChoose({ action: "create", business_id: e.target.value, pipeline: pipe })} className={cn(inputClass, "h-8 w-auto py-0 text-xs")}>
            {businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <select aria-label="Funnel" value={pipe} onChange={(e) => onChoose({ action: "create", business_id: bus, pipeline: e.target.value })} className={cn(inputClass, "h-8 w-auto py-0 text-xs")}>
            {pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </>
      )}
      {current === "link" && choice?.action === "link" && (
        <select aria-label="PULSE campaign" value={choice.campaign_id} onChange={(e) => onChoose({ action: "link", campaign_id: e.target.value })} className={cn(inputClass, "h-8 w-auto py-0 text-xs")}>
          {existing.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      )}
      {current === "create" && <span className="w-full text-[11px] text-faint">Starts as Draft in PULSE. Set its budget and status afterwards.</span>}
    </div>
  );
}

function Done({ report }: { report: MetaImportReport }) {
  return (
    <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-card)]" data-testid="meta-done">
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 text-good" size={22} />
        <div>
          <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">Imported</h2>
          <p className="mt-1 text-sm text-muted">
            {count(report.days.new, "new day")}, {count(report.days.revised, "revised day")}, {count(report.weeks_updated, "week")} of spend updated
            {report.campaigns_created > 0 ? `, ${count(report.campaigns_created, "new campaign")}` : ""} · {report.date_from} → {report.date_to} · {fmt(report.spend_included, report.currency)}.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={`/marketing/ads?month=${report.date_to.slice(0, 7)}`} className="text-sm font-semibold text-accent hover:underline">See Meta Ads results →</Link>
          </div>
        </div>
      </div>
    </section>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="tabular font-semibold text-ink">{value}</dd>
    </div>
  );
}

function Col({ label, v, missing }: { label: string; v: string | null; missing?: string }) {
  return v ? (
    <Badge tone="good" title={`Column “${v}”`}>{label} ✓</Badge>
  ) : (
    <Badge tone="muted" title={missing}>{missing ?? `${label}: not in file`}</Badge>
  );
}
