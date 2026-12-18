"use client";
import { useMemo, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { ActionForm, SubmitButton } from "./action-form";
import { Field, Notice, cn, inputClass } from "./ui";
import { IMPORT_FIELDS, guessMapping, parseCsv, toImportRows, type ImportField } from "@/lib/csv";
import type { FormAction } from "./action-form";

const MAX_ROWS = 5000;

export function ImportWizard({ action, owners }: { action: FormAction; owners?: { id: string; name: string }[] }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [grid, setGrid] = useState<string[][] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [map, setMap] = useState<Record<ImportField, number> | null>(null);
  const [status, setStatus] = useState("customer");
  const [source, setSource] = useState("csv");
  const [owner, setOwner] = useState("");

  async function onFile(f: File | undefined) {
    setError(null);
    setGrid(null);
    setMap(null);
    if (!f) return;
    if (!/\.(csv|txt|tsv)$/i.test(f.name)) {
      setError("Save the spreadsheet as CSV first (in Excel or Google Sheets: File → Download / Save as → CSV).");
      return;
    }
    if (f.size > 3_000_000) {
      setError("That file is over 3 MB. Split it into smaller files.");
      return;
    }
    const rows = parseCsv(await f.text());
    if (rows.length < 2) {
      setError("The file needs a header row and at least one customer.");
      return;
    }
    if (rows.length - 1 > MAX_ROWS) {
      setError(`That file has ${rows.length - 1} rows. Import up to ${MAX_ROWS.toLocaleString()} at a time.`);
      return;
    }
    setFileName(f.name);
    setGrid(rows);
    setMap(guessMapping(rows[0]));
    if (rows[0].some((h) => /contact id/i.test(h))) setSource("highlevel");
  }

  const headers = grid?.[0] ?? [];
  const data = useMemo(() => grid?.slice(1) ?? [], [grid]);
  const rows = useMemo(
    () => (map ? toImportRows(data, map, status).map((r) => (owner ? { ...r, owner_person_id: owner } : r)) : []),
    [data, map, status, owner],
  );
  const missingName = rows.filter((r) => !r.full_name).length;
  const withEmail = rows.filter((r) => r.email).length;
  const hasName = map && (map.full_name >= 0 || map.first_name >= 0 || map.last_name >= 0);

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
          {grid ? `${data.length} rows found. Choose a different file to start over.` : "Export from HighLevel, Excel or Google Sheets as CSV. The file is read in your browser; only the columns you map below are sent."}
        </span>
        <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {error && <Notice tone="danger">{error}</Notice>}

      {grid && map && (
        <>
          <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
            <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">Match the columns</h2>
            <p className="mt-0.5 text-[13px] text-muted">We guessed from the headers. Fix anything that&apos;s wrong; leave a field as “Don&apos;t import” if the file doesn&apos;t have it.</p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {IMPORT_FIELDS.map((f) => (
                <Field key={f.id} label={f.label} htmlFor={`map-${f.id}`}>
                  <select
                    id={`map-${f.id}`}
                    value={map[f.id]}
                    onChange={(e) => setMap({ ...map, [f.id]: Number(e.target.value) })}
                    className={inputClass}
                  >
                    <option value={-1}>Don&apos;t import</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Column ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            <div className={cn("mt-5 grid gap-4 border-t border-line pt-5", owners ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
              {owners && (
                <Field label="Assign to" htmlFor="import-owner" hint="Sales owner for everyone in this file.">
                  <select id="import-owner" value={owner} onChange={(e) => setOwner(e.target.value)} className={inputClass}>
                    <option value="">Leave unassigned</option>
                    {owners.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Import everyone as" htmlFor="import-status" hint="Existing paying clients → Customer. Leads → Prospect.">
                <select id="import-status" value={status} onChange={(e) => setStatus(e.target.value)} className={inputClass}>
                  <option value="customer">Customer</option>
                  <option value="prospect">Prospect</option>
                  <option value="former">Former customer</option>
                </select>
              </Field>
              <Field label="Where is this file from?" htmlFor="import-source" hint="Used to skip people you've already imported from the same place.">
                <select id="import-source" value={source} onChange={(e) => setSource(e.target.value)} className={inputClass}>
                  <option value="highlevel">HighLevel export</option>
                  <option value="csv">Other spreadsheet</option>
                </select>
              </Field>
            </div>
          </section>

          <section className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]">
            <div className="px-6 pb-3 pt-5">
              <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">Preview</h2>
              <p className="mt-0.5 text-[13px] text-muted">
                First {Math.min(5, rows.length)} of {rows.length} · {withEmail} with an email · {missingName > 0 ? <span className="font-semibold text-danger">{missingName} without a name (will be skipped)</span> : "all have a name"}
              </p>
            </div>
            <div className="overflow-x-auto border-t border-line">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-faint">
                    {["Name", "Team / brokerage", "Email", "Phone", "Region", "Old ID"].map((h) => (
                      <th key={h} className="px-4 py-2.5 font-semibold first:pl-6">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.slice(0, 5).map((r, i) => (
                    <tr key={i}>
                      <td className="px-4 py-2.5 pl-6 font-semibold text-ink">{r.full_name ?? <span className="text-danger">missing</span>}</td>
                      <td className="px-4 py-2.5">{r.organization ?? "—"}</td>
                      <td className="px-4 py-2.5">{r.email ?? "—"}</td>
                      <td className="px-4 py-2.5">{r.phone ?? "—"}</td>
                      <td className="px-4 py-2.5">{[r.region, r.country].filter(Boolean).join(", ") || "—"}</td>
                      <td className="px-4 py-2.5 text-xs text-faint">{r.external_id ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <ActionForm action={action} className="space-y-3">
            <input type="hidden" name="rows" value={JSON.stringify(rows)} />
            <input type="hidden" name="source" value={source} />
            <Notice tone="accent" title="Safe to run more than once">
              People already in PULSE (same email, or same ID from the same source) are skipped, never duplicated or overwritten. Marketing consent is set to Unknown for everyone imported; record it per contact when you have it.
            </Notice>
            <div className="flex justify-end">
              <SubmitButton disabled={!hasName || rows.length === 0} pendingLabel="Importing…" title={!hasName ? "Match a name column first" : undefined}>
                Import {rows.length - missingName} {status === "prospect" ? "prospects" : "customers"}
              </SubmitButton>
            </div>
          </ActionForm>
        </>
      )}
    </div>
  );
}
