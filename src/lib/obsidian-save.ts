// Saving chosen Obsidian notes into PULSE: the checks the server runs before anything is written.
//
// SWITCHED OFF. Both switches below stay false until the founders have approved where notes live and
// who reads them, and the migration supabase/migrations/20261221000100_pulse_obsidian_notes.sql has
// been reviewed and applied. While off, the server action refuses before it signs anyone in or talks
// to the database, and the saved-notes page doesn't query anything.
//
// Imports only the import-free obsidian-notes.ts: the same checks run on the server and in the tests.
// Nothing here logs. Note text, names and file locations are never written to logs or error messages
// beyond the name the founder already sees.

import {
  OBSIDIAN_LIMITS,
  nameKey,
  readNote,
  reviewSelection,
  sha256Hex,
  type ParsedNote,
  type SavingState,
} from "./obsidian-notes";

/** Saving new notes. Off until the migration is applied and the founders approve. */
export const OBSIDIAN_SAVING_ENABLED = false;
/** Reading and removing saved notes. Off until the table exists (the migration has been applied). */
export const OBSIDIAN_SAVED_NOTES_ENABLED = false;

/** Shown at the confirmation step, word for word, so the founder knows exactly where notes go. */
export const OBSIDIAN_DESTINATION =
  "PULSE's own database (the Supabase project PULSE runs on), in a table for Obsidian notes. Not Obsidian, not any other app, and not shared outside PULSE.";
export const OBSIDIAN_AUDIENCE =
  "Founders only, and only while signed in with two-factor. Team members, including other roles in PULSE, can't see them. A founder can remove a saved note at any time.";

/** What the page passes to the wizard. Off: says why. On: says where and who, for the confirmation. */
export function savingState(): SavingState {
  if (!OBSIDIAN_SAVING_ENABLED) {
    return {
      available: false,
      reason: "Uploading is switched off until the founders approve where notes are kept and who can read them. Nothing will be sent.",
    };
  }
  return { available: true };
}

// ---------------------------------------------------------------- who may save

export type Caller = { is_founder: boolean; aal: "aal1" | "aal2" } | null;

/** Founders signed in with two-factor only. The database checks the same thing again. */
export function authorizeSave(me: Caller): { ok: true } | { ok: false; message: string } {
  if (!me) return { ok: false, message: "Sign in first." };
  if (!me.is_founder) return { ok: false, message: "Only founders can save notes." };
  if (me.aal !== "aal2") return { ok: false, message: "Sign in with your authenticator code to save notes." };
  return { ok: true };
}

// ---------------------------------------------------------------- what the server re-checks

export type CheckedNote = { name: string; nameKey: string; sha256: string; title: string; markdown: string; bytes: number };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Re-checks an upload as if the browser had never checked it: every note is read again from its text,
 * hashed again, and must meet every rule; the set must be exactly the one the founder confirmed
 * (`fingerprint`). Anything off refuses the whole upload. Messages never quote note text.
 */
export async function validateUpload(payload: unknown, fingerprint: unknown): Promise<{ ok: true; notes: CheckedNote[] } | { ok: false; message: string }> {
  if (!isRecord(payload) || !Array.isArray(payload.notes)) return { ok: false, message: "The upload couldn't be read." };
  if (typeof fingerprint !== "string" || fingerprint.length === 0) return { ok: false, message: "Confirm the notes before uploading." };
  const raw = payload.notes;
  if (raw.length === 0) return { ok: false, message: "Choose at least one note." };
  if (raw.length > OBSIDIAN_LIMITS.maxNotes) return { ok: false, message: `Up to ${OBSIDIAN_LIMITS.maxNotes} notes at a time.` };

  const reread: ParsedNote[] = [];
  let total = 0;
  for (const [i, n] of raw.entries()) {
    if (!isRecord(n) || typeof n.name !== "string" || typeof n.markdown !== "string" || typeof n.sha256 !== "string" || typeof n.title !== "string") {
      return { ok: false, message: `Note ${i + 1} couldn't be read.` };
    }
    // Checked before hashing, so an oversized payload isn't processed further.
    const bytes = new TextEncoder().encode(n.markdown).length;
    total += bytes;
    if (bytes > OBSIDIAN_LIMITS.maxNoteBytes || total > OBSIDIAN_LIMITS.maxTotalBytes) return { ok: false, message: "The upload is over the size limit." };
    const sha = await sha256Hex(n.markdown);
    if (sha !== n.sha256) return { ok: false, message: `Note ${i + 1} changed after it was checked. Choose the notes again.` };
    const note = readNote(n.name, n.markdown, sha);
    // The stored text is exactly what was shown: already normalized, so re-reading must not change it.
    if (note.markdown !== n.markdown || note.title !== n.title) return { ok: false, message: `Note ${i + 1} doesn't match what was previewed. Choose the notes again.` };
    reread.push(note);
  }

  const review = reviewSelection(reread);
  const blocked = review.items.find((it) => it.status !== "ready");
  if (blocked) return { ok: false, message: `"${blocked.note.name}" can't be uploaded: ${blocked.blocks[0]?.message ?? "it doesn't meet the upload rules."}` };
  if (review.fingerprint !== fingerprint) return { ok: false, message: "These aren't the notes you confirmed. Review them and confirm again." };
  return {
    ok: true,
    notes: review.ready.map((n) => ({ name: n.name, nameKey: nameKey(n.name), sha256: n.sha256, title: n.title, markdown: n.markdown, bytes: n.bytes })),
  };
}

// ---------------------------------------------------------------- what the database decides

export type SavedRef = { nameKey: string; sha256: string };
export type SavePlan =
  | { ok: true; add: CheckedNote[]; alreadySaved: CheckedNote[] }
  | { ok: false; conflicts: { name: string; reason: string }[] };

/**
 * The rule the database function applies, written out so it can be tested: a note whose name (by
 * nameKey) is already saved with the same text is "already saved" and left alone; with different text
 * the whole upload is refused (nothing is overwritten: remove the saved one first). The database runs
 * this inside one transaction and its unique index stops two saves racing past it.
 */
export function planSave(notes: CheckedNote[], saved: SavedRef[]): SavePlan {
  const byKey = new Map(saved.map((s) => [s.nameKey, s.sha256]));
  const conflicts: { name: string; reason: string }[] = [];
  const add: CheckedNote[] = [];
  const alreadySaved: CheckedNote[] = [];
  const seen = new Set<string>();
  for (const n of notes) {
    if (seen.has(n.nameKey)) conflicts.push({ name: n.name, reason: "Another note in this upload has the same name." });
    seen.add(n.nameKey);
    const existing = byKey.get(n.nameKey);
    if (existing === undefined) add.push(n);
    else if (existing === n.sha256) alreadySaved.push(n);
    else conflicts.push({ name: n.name, reason: "A different note with this name is already saved. Remove it first if you want to replace it." });
  }
  return conflicts.length ? { ok: false, conflicts } : { ok: true, add, alreadySaved };
}
