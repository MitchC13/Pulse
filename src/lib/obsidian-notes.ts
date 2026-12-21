// Obsidian notes: manual, one-way, explicitly chosen notes only.
//
// A founder picks individual .md files in the browser's file picker. They are read in the browser,
// checked here, and shown as a preview. Nothing is sent anywhere until the founder confirms exactly
// the set they reviewed, and only if saving is set up. There is no vault access, no folder picking,
// no background or scheduled sync and no connection to Obsidian: PULSE only sees the files chosen.
//
// This file has no imports on purpose: the same code runs in the browser preview, in a future server
// action that re-checks the upload, and in the tests.

export const OBSIDIAN_LIMITS = {
  maxNotes: 25,
  maxNoteBytes: 256_000,
  maxTotalBytes: 2_000_000,
} as const;

export type NoteBlockCode =
  | "not_markdown"
  | "empty"
  | "not_text"
  | "too_large"
  | "sensitive"
  | "duplicate_name"
  | "bad_name"
  | "over_count"
  | "over_total";

export type NoteBlock = { code: NoteBlockCode; message: string };

export type ParsedNote = {
  name: string;
  bytes: number;
  sha256: string;
  title: string;
  words: number;
  frontmatterKeys: string[];
  tags: string[];
  links: string[];
  /** Pictures and embedded files. Never uploaded; listed so nobody expects them. */
  embeds: string[];
  headings: number;
  markdown: string;
  blocks: NoteBlock[];
  /** Which chosen file this is (set by the picker). Lets a person leave out one exact file. */
  fileId?: string;
};

// ---------------------------------------------------------------- note names

/**
 * The one rule for "same note name", used by the preview, the server check and the database's unique
 * index alike: Unicode NFKC normalization, then lower case (JS `name.normalize("NFKC").toLowerCase()`,
 * SQL `lower(normalize(name, NFKC))`). So "Café.md" typed with é and with e + accent, or "Plan.md" and
 * "PLAN.md", are the same name. The database computes its own key and is the final word: if its
 * lower() ever disagrees with the browser's, it refuses the whole save rather than pick a winner.
 */
export const nameKey = (name: string) => name.normalize("NFKC").toLowerCase();

/** Invisible, direction-changing, control and private-use characters: never allowed in a note name. */
const HIDDEN_CHARS = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}]/u;
export const MAX_NAME_CHARS = 200;

/** Why a name can't be used, or null. Names are just file names: no folders, no hidden characters. */
export function nameProblem(name: string): string | null {
  if (name.length === 0 || name.length > MAX_NAME_CHARS) return `File names must be 1 to ${MAX_NAME_CHARS} characters.`;
  if (/[\/\\]/.test(name)) return "Choose the note itself, not a path.";
  if (HIDDEN_CHARS.test(name)) return "The file name has hidden or direction-changing characters. Rename the note in Obsidian and choose it again.";
  if (name !== name.trim()) return "The file name starts or ends with a space. Rename the note and choose it again.";
  // Lower-casing must not undo normalization, or the browser and database could disagree on the key.
  const k = nameKey(name);
  if (k !== k.normalize("NFKC")) return "The file name uses characters PULSE can't compare reliably. Rename the note and choose it again.";
  return null;
}

/** The exact text that is checked, hashed and stored: no byte-order mark, \n line endings. */
export const normalizeNoteText = (text: string) => text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

/** The key a "leave out" applies to: one exact file, never every file with that name. */
export const noteKey = (n: ParsedNote) => n.fileId ?? `${n.name}\u0000${n.sha256}`;

export type ReviewStatus = "ready" | "excluded" | "blocked";
export type ReviewItem = { note: ParsedNote; status: ReviewStatus; blocks: NoteBlock[] };

export type Review = {
  items: ReviewItem[];
  ready: ParsedNote[];
  readyBytes: number;
  /** Identifies exactly which notes, with exactly which content, would be uploaded. */
  fingerprint: string;
};

export type SavingState = { available: true } | { available: false; reason: string };
export type Gate = { allowed: boolean; reason: string };

export type UploadPayload = { notes: { name: string; sha256: string; title: string; markdown: string }[] };

// ---------------------------------------------------------------- reading one note

const byteLength = (s: string) => new TextEncoder().encode(s).length;

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Read a chosen file. `sha256` is passed in so the checks themselves stay synchronous. */
export function readNote(name: string, text: string, sha256: string): ParsedNote {
  const bytes = byteLength(text);
  const base: ParsedNote = {
    name,
    bytes,
    sha256,
    title: name.replace(/\.md$/i, ""),
    words: 0,
    frontmatterKeys: [],
    tags: [],
    links: [],
    embeds: [],
    headings: 0,
    markdown: "",
    blocks: [],
  };
  if (!/\.md$/i.test(name)) return { ...base, blocks: [{ code: "not_markdown", message: "Only Markdown notes (.md) can be chosen." }] };
  const badName = nameProblem(name);
  if (badName) return { ...base, blocks: [{ code: "bad_name", message: badName }] };
  if (bytes > OBSIDIAN_LIMITS.maxNoteBytes) {
    return { ...base, blocks: [{ code: "too_large", message: `Over ${Math.round(OBSIDIAN_LIMITS.maxNoteBytes / 1000)} KB. Split the note or leave it out.` }] };
  }
  if (text.includes("\u0000")) return { ...base, blocks: [{ code: "not_text", message: "This isn't a plain-text note." }] };
  const normalized = normalizeNoteText(text);
  if (normalized.trim() === "") return { ...base, blocks: [{ code: "empty", message: "The note is empty." }] };

  const { keys, fields, body } = splitFrontmatter(normalized);
  const prose = withoutCode(body);
  const heading = /^#\s+(.+?)\s*#*\s*$/m.exec(prose)?.[1];
  const fmTitle = typeof fields.title === "string" && fields.title.trim() ? fields.title.trim() : undefined;

  const tags = new Set<string>();
  for (const t of fields.tags ?? []) tags.add(t.replace(/^#/, ""));
  for (const m of prose.matchAll(/(^|[\s(])#([A-Za-z][\w/-]*)/g)) tags.add(m[2]);

  const links = new Set<string>();
  const embeds = new Set<string>();
  for (const m of prose.matchAll(/(!?)\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    (m[1] ? embeds : links).add(m[2].trim());
  }
  for (const m of prose.matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)) embeds.add(m[1]);

  const sensitive = findSensitive(normalized);
  return {
    ...base,
    title: (fmTitle ?? heading ?? base.title).slice(0, 200),
    words: (prose.match(/\S+/g) ?? []).length,
    frontmatterKeys: keys,
    tags: [...tags].sort(),
    links: [...links].sort(),
    embeds: [...embeds].sort(),
    headings: (prose.match(/^#{1,6}\s+\S/gm) ?? []).length,
    markdown: normalized,
    blocks: sensitive.map((s) => ({
      code: "sensitive" as const,
      message: `Line ${s.line} looks like ${s.what}. Remove it from the note and choose the file again.`,
    })),
  };
}

/** A chosen file that is too big to read at all: shown as blocked without opening it. */
export function oversizedNote(name: string, bytes: number): ParsedNote {
  const n = readNote(name, "", "");
  return {
    ...n,
    bytes,
    blocks: [
      /\.md$/i.test(name)
        ? { code: "too_large", message: `Over ${Math.round(OBSIDIAN_LIMITS.maxNoteBytes / 1000)} KB. Split the note or leave it out.` }
        : { code: "not_markdown", message: "Only Markdown notes (.md) can be chosen." },
    ],
  };
}

/** The hash is of the normalized text: exactly what would be stored, so the server can check it. */
export async function readNoteFile(name: string, text: string): Promise<ParsedNote> {
  return readNote(name, text, await sha256Hex(normalizeNoteText(text)));
}

// Front matter: only `key: value` lines and a `tags` list are read; anything else is left in the note
// as written. It's shown in the preview, never interpreted as settings.
function splitFrontmatter(text: string): { keys: string[]; fields: { title?: string; tags?: string[] }; body: string } {
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!m) return { keys: [], fields: {}, body: text };
  const keys: string[] = [];
  const fields: { title?: string; tags?: string[] } = {};
  const lines = m[1].split("\n");
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z_][\w -]*?):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    const key = kv[1].trim();
    const value = kv[2].trim();
    keys.push(key);
    if (key === "title") fields.title = value.replace(/^["']|["']$/g, "");
    if (key === "tags" || key === "tag") {
      const list: string[] = [];
      if (value.startsWith("[")) {
        for (const t of value.replace(/^\[|\]$/g, "").split(",")) if (t.trim()) list.push(t.trim().replace(/^["']|["']$/g, ""));
      } else if (value) {
        for (const t of value.split(/[,\s]+/)) if (t) list.push(t);
      } else {
        while (i + 1 < lines.length && /^\s*-\s+/.test(lines[i + 1])) list.push(lines[++i].replace(/^\s*-\s+/, "").trim().replace(/^["']|["']$/g, ""));
      }
      fields.tags = list.filter(Boolean);
    }
  }
  return { keys, fields, body: text.slice(m[0].length) };
}

const withoutCode = (s: string) => s.replace(/^(```|~~~)[\s\S]*?^\1[ \t]*$/gm, "").replace(/`[^`\n]*`/g, "");

// ---------------------------------------------------------------- sensitive content

// PULSE never takes SIN/SSN, card or bank numbers, passwords or keys. A note that seems to contain one is
// blocked, not cleaned: the founder edits it in Obsidian and chooses it again. The matched text is never
// shown back, only the line number. This is a safety net, not a guarantee.
const SECRET_PATTERNS: { re: RegExp; what: string }[] = [
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, what: "a private key" },
  { re: /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}/, what: "a Stripe key" },
  { re: /\bsk-[A-Za-z0-9_-]{20,}/, what: "an API key" },
  { re: /\bgh[pousr]_[A-Za-z0-9]{20,}/, what: "a GitHub token" },
  { re: /\bAKIA[0-9A-Z]{16}\b/, what: "an AWS key" },
  { re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/, what: "a Slack token" },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, what: "a sign-in token" },
  { re: /\b(?:password|passwd|pwd|passcode|api[ _-]?key|secret|access[ _-]?token|auth[ _-]?token)\b\s*[:=]\s*\S{4,}/i, what: "a password or key" },
  { re: /\b\d{3}-\d{2}-\d{4}\b/, what: "a US Social Security number" },
  { re: /\b(?:SIN|S\.I\.N\.|social insurance)\b[^\n]{0,20}?\d{3}[ -]?\d{3}[ -]?\d{3}\b/i, what: "a Social Insurance Number" },
  { re: /\b\d{3}[ -]\d{3}[ -]\d{3}\b(?![ -]?\d)/, what: "a Social Insurance Number" },
  { re: /\b(?:account|acct|transit|routing|IBAN)\b[^\n]{0,20}?\d{5,}/i, what: "a bank account number" },
];

export function findSensitive(text: string): { line: number; what: string }[] {
  const found: { line: number; what: string }[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const hit = SECRET_PATTERNS.find((p) => p.re.test(line));
    if (hit) {
      found.push({ line: i + 1, what: hit.what });
      continue;
    }
    for (const m of line.matchAll(/\b\d(?:[ -]?\d){12,18}\b/g)) {
      if (luhn(m[0].replace(/\D/g, ""))) {
        found.push({ line: i + 1, what: "a card number" });
        break;
      }
    }
  }
  return found.slice(0, 20);
}

function luhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

// ---------------------------------------------------------------- reviewing the selection

/** Decide what would be uploaded. Order is by name so the preview and the payload always agree. */
export function reviewSelection(notes: readonly ParsedNote[], excluded: ReadonlySet<string> = new Set()): Review {
  const sorted = [...notes].sort((a, b) => a.name.localeCompare(b.name) || a.sha256.localeCompare(b.sha256) || noteKey(a).localeCompare(noteKey(b)));
  // Names that more than one *included* file shares, by nameKey (letter case and Unicode form ignored).
  // Every file in such a group is blocked: there's no "first" winner. Leaving out the extra files (or
  // choosing again) resolves it.
  const groups = new Map<string, ParsedNote[]>();
  for (const n of sorted) {
    if (excluded.has(noteKey(n))) continue;
    const k = nameKey(n.name);
    groups.set(k, [...(groups.get(k) ?? []), n]);
  }
  const items: ReviewItem[] = [];
  const ready: ParsedNote[] = [];
  let readyBytes = 0;

  for (const note of sorted) {
    if (excluded.has(noteKey(note))) {
      items.push({ note, status: "excluded", blocks: [...note.blocks] });
      continue;
    }
    const blocks: NoteBlock[] = [...note.blocks];
    const group = groups.get(nameKey(note.name)) ?? [];
    if (group.length > 1) {
      const same = group.every((g) => g.sha256 === note.sha256);
      blocks.push({
        code: "duplicate_name",
        message: same
          ? `This note was chosen ${group.length} times. Leave out the extra copies, or choose again.`
          : `${group.length} chosen files have the name "${note.name}" (letter case and accent encoding ignored) with different text. None is uploaded until you leave out all but one, or choose again.`,
      });
    }
    if (blocks.length) {
      items.push({ note, status: "blocked", blocks });
      continue;
    }
    if (ready.length >= OBSIDIAN_LIMITS.maxNotes) {
      items.push({ note, status: "blocked", blocks: [{ code: "over_count", message: `Up to ${OBSIDIAN_LIMITS.maxNotes} notes at a time. Leave some out.` }] });
      continue;
    }
    if (readyBytes + note.bytes > OBSIDIAN_LIMITS.maxTotalBytes) {
      items.push({ note, status: "blocked", blocks: [{ code: "over_total", message: `Up to ${OBSIDIAN_LIMITS.maxTotalBytes / 1_000_000} MB at a time. Leave some out.` }] });
      continue;
    }
    ready.push(note);
    readyBytes += note.bytes;
    items.push({ note, status: "ready", blocks });
  }

  return { items, ready, readyBytes, fingerprint: ready.map((n) => `${n.name}\u0000${n.sha256}`).join("\n") };
}

/**
 * The upload is allowed only when the founder has confirmed this exact set (same notes, same content),
 * there is at least one note to send, and saving is set up. Any change to the selection clears it.
 */
export function confirmGate(review: Review, confirmedFingerprint: string | null, saving: SavingState, reading = false): Gate {
  if (reading) return { allowed: false, reason: "Still reading the chosen files." };
  if (review.ready.length === 0) return { allowed: false, reason: "Choose at least one note that can be uploaded." };
  if (confirmedFingerprint === null) return { allowed: false, reason: "Review the notes above, then confirm." };
  if (confirmedFingerprint !== review.fingerprint) return { allowed: false, reason: "The selection changed since you confirmed. Review it and confirm again." };
  if (!saving.available) return { allowed: false, reason: saving.reason };
  return { allowed: true, reason: "" };
}

/** Exactly what would be sent: the notes marked ready, nothing else (no attachments, no other files). */
export function uploadPayload(review: Review): UploadPayload {
  return { notes: review.ready.map((n) => ({ name: n.name, sha256: n.sha256, title: n.title, markdown: n.markdown })) };
}
