"use server";

// Saving and removing Obsidian notes. Both are SWITCHED OFF (src/lib/obsidian-save.ts): while off, each
// action returns before signing anyone in or touching the database. Nothing here logs note text, names
// or file locations.

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { OBSIDIAN_SAVED_NOTES_ENABLED, OBSIDIAN_SAVING_ENABLED, authorizeSave, validateUpload } from "@/lib/obsidian-save";

export type SaveResult =
  | { ok: true; mode: "preview" | "apply"; added: string[]; alreadySaved: string[] }
  | { ok: false; message: string };

const OFF = "Saving notes is switched off. Nothing was sent or saved.";

/** Fixed messages only: database errors aren't passed through, so nothing unexpected reaches the page. */
function dbFailure(code: string | undefined, message: string | undefined): string {
  if (code === "42501") return "Only founders signed in with two-factor can save notes.";
  // Our own refusals (same name, size, changed text) are written to be shown; they name a file at most.
  if (code === "22023" || code === "23505" || code === "P0002") {
    if (message?.includes("duplicate key")) return "Another save with the same note name happened at the same time. Nothing was saved; review and try again.";
    return message ?? "Nothing was saved.";
  }
  return "Nothing was saved. Try again.";
}

/** Check (apply = false) or save the notes the founder confirmed. All or nothing. */
export async function saveObsidianNotes(payload: unknown, fingerprint: unknown, apply: boolean): Promise<SaveResult> {
  if (!OBSIDIAN_SAVING_ENABLED) return { ok: false, message: OFF };
  const me = await requireMember();
  const who = authorizeSave(me);
  if (!who.ok) return who;
  const checked = await validateUpload(payload, fingerprint);
  if (!checked.ok) return checked;
  const supabase = await supabaseServer();
  const { data, error } = await supabase.rpc("pulse_obsidian_save", {
    p_notes: checked.notes.map((n) => ({ name: n.name, sha256: n.sha256, title: n.title, markdown: n.markdown })),
    p_apply: apply === true,
  });
  if (error) return { ok: false, message: dbFailure(error.code, error.message) };
  const r = data as { mode: "preview" | "apply"; added: string[]; already_saved: string[] };
  if (apply) revalidatePath("/tech/obsidian/saved");
  return { ok: true, mode: r.mode, added: r.added, alreadySaved: r.already_saved };
}

/** Remove one saved note: its text is wiped, not just hidden. */
export async function removeObsidianNote(fd: FormData): Promise<void> {
  if (!OBSIDIAN_SAVED_NOTES_ENABLED) return;
  const me = await requireMember();
  if (!authorizeSave(me).ok) return;
  if (fd.get("confirm") !== "on") return;
  const id = fd.get("id");
  const sha = fd.get("sha256");
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id) || typeof sha !== "string" || !/^[0-9a-f]{64}$/.test(sha)) return;
  const supabase = await supabaseServer();
  await supabase.rpc("pulse_obsidian_remove", { p_id: id, p_sha256: sha });
  revalidatePath("/tech/obsidian/saved");
}
