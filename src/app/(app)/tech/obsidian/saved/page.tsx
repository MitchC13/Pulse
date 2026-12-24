import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, NotebookPen } from "lucide-react";
import { requireFounder } from "@/lib/auth";
import { supabaseServer } from "@/lib/supabase/server";
import { OBSIDIAN_AUDIENCE, OBSIDIAN_DESTINATION, OBSIDIAN_SAVED_NOTES_ENABLED } from "@/lib/obsidian-save";
import { Badge, Button, Card, CardHeader, Notice, PageHeader } from "@/components/ui";
import { removeObsidianNote } from "../actions";

export const metadata: Metadata = { title: "Saved Obsidian notes" };

type Saved = { id: string; name: string; title: string; markdown: string; bytes: number; sha256: string; uploaded_at: string };

// Founders only. Note text is shown as plain text in <pre> (React escapes it): no Markdown rendering,
// no links followed, no pictures or other files loaded.
export default async function SavedObsidianNotesPage() {
  const me = await requireFounder();
  const back = (
    <Link href="/tech/obsidian" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent">
      <ArrowLeft size={14} /> Obsidian notes
    </Link>
  );
  const header = (
    <PageHeader icon={<NotebookPen />} title="Saved Obsidian notes" subtitle="Notes founders chose by hand and saved to PULSE. Review or remove them here." actions={<Badge tone="muted">Founders only</Badge>} />
  );

  // While switched off the table may not exist yet, so nothing is queried.
  if (!OBSIDIAN_SAVED_NOTES_ENABLED) {
    return (
      <>
        {back}
        {header}
        <div className="max-w-3xl">
          <Notice tone="plan" title="Nothing is saved">
            Saving notes is switched off, so there is nothing to review. Once the founders approve it, saved notes will be listed here. Where: {OBSIDIAN_DESTINATION} Who can read them: {OBSIDIAN_AUDIENCE}
          </Notice>
        </div>
      </>
    );
  }
  if (me.aal !== "aal2") {
    return (
      <>
        {back}
        {header}
        <Notice tone="warn" title="Two-factor sign-in needed">Sign out and back in with your authenticator code to see saved notes.</Notice>
      </>
    );
  }

  const supabase = await supabaseServer();
  const { data, error } = await supabase
    .from("pulse_obsidian_notes")
    .select("id, name, title, markdown, bytes, sha256, uploaded_at")
    .is("removed_at", null)
    .order("name_key")
    .limit(500);
  const notes = (data ?? []) as Saved[];

  return (
    <>
      {back}
      {header}
      {error ? (
        <Notice tone="danger" title="Couldn't load saved notes">Try again in a moment.</Notice>
      ) : (
        <Card>
          <CardHeader title={`${notes.length} saved`} />
          {notes.length === 500 && <p className="border-t border-line px-6 py-3 text-xs text-warn">Showing the first 500 by name. There may be more.</p>}
          {notes.length === 0 && <p className="border-t border-line px-6 py-4 text-sm text-muted">No notes saved.</p>}
          <ul className="divide-y divide-line border-t border-line">
            {notes.map((n) => (
              <li key={n.id} className="px-6 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-text">{n.title}</span>
                  <span className="text-xs text-faint">{n.name} · {n.bytes.toLocaleString("en-US")} bytes · saved {n.uploaded_at.slice(0, 10)}</span>
                  <form action={removeObsidianNote} className="ml-auto">
                    <input type="hidden" name="id" value={n.id} />
                    <input type="hidden" name="sha256" value={n.sha256} />
                    <label className="mr-2 inline-flex items-center gap-1 text-xs text-muted">
                      <input type="checkbox" name="confirm" required /> I want this note&apos;s text wiped
                    </label>
                    <Button size="sm" type="submit">Remove</Button>
                  </form>
                </div>
                <details className="mt-1.5">
                  <summary className="cursor-pointer text-xs font-medium text-accent">Show the saved text</summary>
                  <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-canvas p-3 font-mono text-[12px] text-text">{n.markdown}</pre>
                </details>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
