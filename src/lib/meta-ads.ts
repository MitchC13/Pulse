// Reads a Meta Ads Manager export (CSV) into one row per campaign per day.
// Pure and dependency-free so it runs in the browser and in tests. Nothing here talks to Meta.
//
// What Ads Manager gives us varies with the columns and breakdowns the person picked, so headers are
// matched loosely ("Amount spent (USD)", "Campaign name", "Day", "Link clicks", "Leads", "Results"...).
// Ad-set or ad-level exports are added up to the campaign. A value the file doesn't have stays null.

export type Currency = "USD" | "CAD";

export interface MetaDayRow {
  key: string; // "id:<Meta campaign ID>" or "name:<lower-case campaign name>"
  meta_id: string | null;
  name: string;
  day: string; // YYYY-MM-DD
  spend: string; // dollars with 2 decimals, as text
  impressions: string | null;
  clicks: string | null;
  leads: string | null;
}

export interface MetaColumns {
  campaign: string;
  campaignId: string | null;
  day: string;
  spend: string;
  impressions: string | null;
  clicks: string | null;
  leads: string | null;
}

export type MetaParse =
  | {
      ok: true;
      rows: MetaDayRow[];
      currency: Currency | null;
      currencyFrom: "header" | "column" | null;
      level: "campaign" | "ad set" | "ad";
      columns: MetaColumns;
      dateFrom: string;
      dateTo: string;
      campaigns: number;
      totalCents: number;
      sourceRows: number;
      ignored: { blankName: number; badDate: number; badNumber: number };
      examples: { badDate?: string; badNumber?: string };
    }
  | { ok: false; error: string };

const norm = (s: string) => s.replace(/^\uFEFF/, "").toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
const stripCurrency = (h: string) => h.replace(/\s*\([a-z]{3}\)\s*$/i, "").trim();

function findCol(headers: string[], names: string[]): number {
  const h = headers.map((x) => stripCurrency(norm(x)));
  for (const n of names) {
    const i = h.indexOf(n);
    if (i !== -1) return i;
  }
  return -1;
}

/** "1,234.50", "$1,234.50", "US$12", "" → number or null. Returns NaN for something that isn't a number. */
export function readNumber(raw: string | undefined): number | null {
  const v = (raw ?? "").trim();
  if (v === "" || v === "-" || v === "—" || v === "–") return null;
  const cleaned = v.replace(/^(us|ca|c)?\$/i, "").replace(/\$/g, "").replace(/,/g, "").replace(/\s+/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return Number.NaN;
  return Number(cleaned);
}

/** ISO dates only (what Ads Manager writes). Slashes are accepted in year-first order. */
export function readDay(raw: string | undefined): string | null {
  const v = (raw ?? "").trim();
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(v);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${m[1]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function parseMetaExport(grid: string[][]): MetaParse {
  if (grid.length < 2) return { ok: false, error: "The file needs a header row and at least one campaign row." };
  const headers = grid[0];
  const col = {
    campaign: findCol(headers, ["campaign name", "campaign"]),
    campaignId: findCol(headers, ["campaign id"]),
    day: findCol(headers, ["day", "date"]),
    starts: findCol(headers, ["reporting starts", "reporting start", "date start"]),
    ends: findCol(headers, ["reporting ends", "reporting end", "date stop"]),
    spend: findCol(headers, ["amount spent", "spend", "amount spent (usd)", "amount spent (cad)"]),
    currency: findCol(headers, ["currency", "account currency"]),
    impressions: findCol(headers, ["impressions"]),
    clicks: findCol(headers, ["link clicks"]),
    clicksAll: findCol(headers, ["clicks (all)", "clicks"]),
    leads: findCol(headers, ["leads", "meta leads", "on-facebook leads", "all leads"]),
    results: findCol(headers, ["results"]),
    resultType: findCol(headers, ["result indicator", "result type"]),
    adSet: findCol(headers, ["ad set name", "ad set"]),
    ad: findCol(headers, ["ad name"]),
  };
  if (col.campaign === -1) {
    return { ok: false, error: "No “Campaign name” column. Export from the Campaigns tab in Ads Manager (or include Campaign name)." };
  }
  if (col.spend === -1) return { ok: false, error: "No “Amount spent” column. Add Amount spent to the columns before exporting." };
  const dayCol = col.day !== -1 ? col.day : col.starts !== -1 && col.ends !== -1 ? -2 : -1;
  if (dayCol === -1) {
    return { ok: false, error: "The export isn't broken down by day. In Ads Manager pick Breakdown → By time → Day, then export again." };
  }

  // Currency: "Amount spent (USD)" header first, then a Currency column.
  let currency: Currency | null = null;
  let currencyFrom: "header" | "column" | null = null;
  const fromHeader = /\(([a-z]{3})\)\s*$/i.exec(headers[col.spend] ?? "")?.[1]?.toUpperCase();
  if (fromHeader) {
    if (fromHeader !== "USD" && fromHeader !== "CAD") return { ok: false, error: `The ad account reports in ${fromHeader}. PULSE keeps ad spend in USD or CAD.` };
    currency = fromHeader;
    currencyFrom = "header";
  } else if (col.currency !== -1) {
    const seen = new Set(grid.slice(1).map((r) => (r[col.currency] ?? "").trim().toUpperCase()).filter(Boolean));
    if (seen.size > 1) return { ok: false, error: `The file mixes currencies (${[...seen].join(", ")}). Export one ad account at a time.` };
    const only = [...seen][0];
    if (only && only !== "USD" && only !== "CAD") return { ok: false, error: `The ad account reports in ${only}. PULSE keeps ad spend in USD or CAD.` };
    if (only) {
      currency = only as Currency;
      currencyFrom = "column";
    }
  }

  const clicksCol = col.clicks !== -1 ? col.clicks : col.clicksAll;
  const leadsFromResults = col.leads === -1 && col.results !== -1 && col.resultType !== -1;
  const ignored = { blankName: 0, badDate: 0, badNumber: 0 };
  const examples: { badDate?: string; badNumber?: string } = {};

  type Acc = { key: string; meta_id: string | null; name: string; day: string; cents: number; imp: number | null; clk: number | null; leads: number | null };
  const acc = new Map<string, Acc>();
  let sourceRows = 0;

  for (const r of grid.slice(1)) {
    if (r.every((c) => c.trim() === "")) continue;
    sourceRows++;
    const name = (r[col.campaign] ?? "").trim();
    if (!name) {
      ignored.blankName++; // Ads Manager's totals line has no campaign name
      continue;
    }
    let day: string | null;
    if (dayCol === -2) {
      const s = readDay(r[col.starts]);
      const e = readDay(r[col.ends]);
      if (s && e && s !== e) {
        return { ok: false, error: "Rows cover more than one day each. In Ads Manager pick Breakdown → By time → Day, then export again." };
      }
      day = s && e ? s : null;
    } else day = readDay(r[dayCol]);
    if (!day) {
      ignored.badDate++;
      examples.badDate ??= (dayCol === -2 ? r[col.starts] : r[dayCol]) ?? "";
      continue;
    }
    const spend = readNumber(r[col.spend]);
    // Ads Manager leaves a cell blank when nothing happened; a missing column means unknown.
    const imp = col.impressions !== -1 ? (readNumber(r[col.impressions]) ?? 0) : null;
    const clk = clicksCol !== -1 ? (readNumber(r[clicksCol]) ?? 0) : null;
    // Leads: a Leads column (blank = none that day); else Results when the result is a lead; else unknown.
    let leads: number | null = null;
    if (col.leads !== -1) leads = readNumber(r[col.leads]) ?? 0;
    else if (leadsFromResults && /lead/i.test(r[col.resultType] ?? "")) leads = readNumber(r[col.results]) ?? 0;
    const bad = [spend, imp, clk, leads].some((x) => x !== null && (Number.isNaN(x) || x < 0)) ||
      [imp, clk, leads].some((x) => x !== null && !Number.isInteger(x));
    if (bad) {
      ignored.badNumber++;
      examples.badNumber ??= `${name} on ${day}`;
      continue;
    }
    const metaId = col.campaignId !== -1 ? (r[col.campaignId] ?? "").trim().replace(/^'/, "") || null : null;
    const key = metaId ? `id:${metaId}` : `name:${name.toLowerCase()}`;
    const k = `${key}|${day}`;
    const cents = Math.round((spend ?? 0) * 100);
    const cur = acc.get(k);
    if (!cur) {
      acc.set(k, { key, meta_id: metaId, name, day, cents, imp, clk, leads });
    } else {
      // Totals of ad-set or ad rows. Any part unknown makes the total unknown.
      cur.cents += cents;
      cur.imp = cur.imp === null || imp === null ? null : cur.imp + imp;
      cur.clk = cur.clk === null || clk === null ? null : cur.clk + clk;
      cur.leads = cur.leads === null || leads === null ? null : cur.leads + leads;
      cur.name = name;
    }
  }

  const rows: MetaDayRow[] = [...acc.values()]
    .sort((a, b) => a.name.localeCompare(b.name) || a.day.localeCompare(b.day))
    .map((a) => ({
      key: a.key,
      meta_id: a.meta_id,
      name: a.name,
      day: a.day,
      spend: (a.cents / 100).toFixed(2),
      impressions: a.imp === null ? null : String(a.imp),
      clicks: a.clk === null ? null : String(a.clk),
      leads: a.leads === null ? null : String(a.leads),
    }));
  if (rows.length === 0) {
    return { ok: false, error: "None of the rows could be read. Check the export has Campaign name, Day and Amount spent." };
  }
  const days = rows.map((r) => r.day).sort();
  return {
    ok: true,
    rows,
    currency,
    currencyFrom,
    level: col.ad !== -1 ? "ad" : col.adSet !== -1 ? "ad set" : "campaign",
    columns: {
      campaign: headers[col.campaign],
      campaignId: col.campaignId !== -1 ? headers[col.campaignId] : null,
      day: dayCol === -2 ? `${headers[col.starts]} / ${headers[col.ends]}` : headers[dayCol],
      spend: headers[col.spend],
      impressions: col.impressions !== -1 ? headers[col.impressions] : null,
      clicks: clicksCol !== -1 ? headers[clicksCol] : null,
      leads: col.leads !== -1 ? headers[col.leads] : leadsFromResults ? `${headers[col.results]} (lead results only)` : null,
    },
    dateFrom: days[0],
    dateTo: days[days.length - 1],
    campaigns: new Set(rows.map((r) => r.key)).size,
    totalCents: rows.reduce((s, r) => s + Math.round(Number(r.spend) * 100), 0),
    sourceRows,
    ignored,
    examples,
  };
}

/** Hex SHA-256 of the file text, so the same file uploaded twice is recognised. */
export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------- import (shared by the wizard and the server action)

export type CampaignChoice =
  | { action: "create"; business_id?: string; pipeline?: string }
  | { action: "link"; campaign_id: string }
  | { action: "skip" };

export interface MetaImportPayload {
  file_name: string;
  sha256: string | null;
  currency: Currency;
  rows: MetaDayRow[];
  campaigns: Record<string, CampaignChoice>;
}

export interface MetaImportCampaign {
  key: string;
  name: string;
  meta_id: string | null;
  days: number;
  spend: number;
  leads: number | null;
  action: "matched" | "link" | "create" | "skip" | "conflict";
  campaign_id: string | null;
  campaign_name: string | null;
  business_id: string | null;
  pipeline: string | null;
  message: string | null;
}

export interface MetaImportReport {
  mode: "preview" | "apply";
  import_id: string | null;
  file_name: string;
  currency: Currency;
  date_from: string;
  date_to: string;
  rows_in_file: number;
  days: { new: number; revised: number; unchanged: number; skipped: number };
  weeks_updated: number;
  campaigns_created: number;
  spend_included: number;
  campaigns: MetaImportCampaign[];
  conflicts: { campaign: string; week: string; reason: string }[];
  errors: { row: number; campaign: string | null; day: string | null; reason: string }[];
  same_file_imported: { at: string; by: string | null } | null;
}

/** Up to this many campaign-days per upload (keeps a request well under the server's size limit). */
export const MAX_META_ROWS = 15_000;
