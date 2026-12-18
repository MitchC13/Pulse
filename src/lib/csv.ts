// Small, dependency-free CSV reader for customer imports (quotes, escaped quotes, CRLF, BOM).

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  // Excel in some locales saves with semicolons; pick the delimiter the header line uses most.
  const head = src.slice(0, src.search(/\r?\n/) === -1 ? src.length : src.search(/\r?\n/));
  const delim = (head.match(/;/g)?.length ?? 0) > (head.match(/,/g)?.length ?? 0) ? ";" : head.includes("\t") && !head.includes(",") ? "\t" : ",";
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export type ImportField = "full_name" | "first_name" | "last_name" | "email" | "phone" | "organization" | "role_title" | "region" | "country" | "notes" | "external_id";

export const IMPORT_FIELDS: { id: ImportField; label: string; guesses: string[] }[] = [
  { id: "full_name", label: "Full name", guesses: ["full name", "name", "contact name", "contact"] },
  { id: "first_name", label: "First name", guesses: ["first name", "firstname", "first", "given name"] },
  { id: "last_name", label: "Last name", guesses: ["last name", "lastname", "last", "surname", "family name"] },
  { id: "email", label: "Email", guesses: ["email", "email address", "e-mail"] },
  { id: "phone", label: "Phone", guesses: ["phone", "phone number", "mobile", "cell"] },
  { id: "organization", label: "Team / brokerage", guesses: ["business name", "company", "company name", "organization", "organisation", "brokerage", "team"] },
  { id: "role_title", label: "Role", guesses: ["title", "job title", "role", "position"] },
  { id: "region", label: "Province / state", guesses: ["state", "province", "region"] },
  { id: "country", label: "Country", guesses: ["country", "country code"] },
  { id: "notes", label: "Notes", guesses: ["notes", "note"] },
  { id: "external_id", label: "ID in the old system", guesses: ["contact id", "id", "external id", "record id"] },
];

const norm = (s: string) => s.toLowerCase().replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim();

/** Best-guess column for each field (by header name); -1 when nothing matches. */
export function guessMapping(headers: string[]): Record<ImportField, number> {
  const h = headers.map(norm);
  const out = {} as Record<ImportField, number>;
  const used = new Set<number>();
  for (const f of IMPORT_FIELDS) {
    let idx = -1;
    for (const g of f.guesses) {
      idx = h.findIndex((x, i) => x === g && !used.has(i));
      if (idx !== -1) break;
    }
    out[f.id] = idx;
    if (idx !== -1) used.add(idx);
  }
  return out;
}

export interface ImportRow {
  full_name?: string;
  email?: string;
  phone?: string;
  organization?: string;
  role_title?: string;
  region?: string;
  country?: string;
  notes?: string;
  external_id?: string;
  status?: string;
  owner_person_id?: string;
}

/** Turn spreadsheet rows into import rows using the chosen mapping. Empty values are left out (unknown stays unknown). */
export function toImportRows(data: string[][], map: Record<ImportField, number>, status: string): ImportRow[] {
  const get = (r: string[], f: ImportField) => (map[f] >= 0 ? (r[map[f]] ?? "").trim() : "");
  return data.map((r) => {
    const full = get(r, "full_name") || [get(r, "first_name"), get(r, "last_name")].filter(Boolean).join(" ");
    const row: ImportRow = { status };
    const set = (k: keyof ImportRow, v: string, max: number) => {
      if (v) row[k] = v.slice(0, max);
    };
    set("full_name", full, 200);
    set("email", get(r, "email"), 320);
    set("phone", get(r, "phone"), 50);
    set("organization", get(r, "organization"), 200);
    set("role_title", get(r, "role_title"), 120);
    set("region", get(r, "region"), 100);
    set("country", get(r, "country"), 60);
    set("notes", get(r, "notes"), 4000);
    set("external_id", get(r, "external_id"), 200);
    return row;
  });
}
