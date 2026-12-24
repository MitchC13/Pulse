import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Circle, Lock, NotebookPen } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { OBSIDIAN_LIMITS } from "@/lib/obsidian-notes";
import { OBSIDIAN_AUDIENCE, OBSIDIAN_DESTINATION, savingState } from "@/lib/obsidian-save";
import { Badge, Card, CardHeader, Notice, PageHeader } from "@/components/ui";
import { ObsidianNotesWizard } from "@/components/obsidian-notes-wizard";

export const metadata: Metadata = { title: "Obsidian notes" };

// Saving is written but switched off (src/lib/obsidian-save.ts): the migration isn't applied and the
// founders haven't approved where notes live and who reads them. The upload step stays disabled and says so.
const SAVING = savingState();

export default async function ObsidianNotesPage() {
  const me = await requireMember();
  const back = (
    <Link href="/tech?tab=integrations" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent">
      <ArrowLeft size={14} /> Integrations
    </Link>
  );
  const header = (
    <PageHeader
      icon={<NotebookPen />}
      title="Obsidian notes"
      subtitle="Choose individual Markdown notes, check exactly what would be uploaded, then confirm. One-way and by hand: PULSE never opens your vault and never syncs in the background."
      actions={<Badge tone="muted"><Circle size={8} className="fill-current" /> Not connected</Badge>}
    />
  );
  // Notes can hold anything, so this starts with the narrowest existing access: founders, two-factor verified.
  if (!me.is_founder) {
    return (
      <>
        {back}
        {header}
        <div className="max-w-3xl">
          <Notice tone="accent" title="Founders only"><span className="inline-flex items-center gap-1.5"><Lock size={13} /> Notes can hold anything, so only founders can bring them in for now.</span></Notice>
        </div>
      </>
    );
  }
  return (
    <>
      {back}
      {header}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          {me.aal !== "aal2" ? (
            <Notice tone="warn" title="Two-factor sign-in needed">Sign out and back in with your authenticator code to bring in notes.</Notice>
          ) : (
            <ObsidianNotesWizard saving={SAVING} destination={OBSIDIAN_DESTINATION} audience={OBSIDIAN_AUDIENCE} />
          )}
        </div>
        <div className="space-y-6">
          <Notice tone="plan" title="Preview only for now">
            You can choose notes and review them. Uploading stays switched off until the founders approve where notes are kept and who can read them. <Link href="/tech/obsidian/saved" className="font-semibold text-accent">Saved notes</Link> (none while off).
          </Notice>
          <Card className="h-fit">
            <CardHeader title="How it works" />
            <ol className="list-decimal space-y-2 border-t border-line px-6 py-4 pl-10 text-sm text-text">
              <li>In Obsidian, find the notes in your vault folder (right-click a note, <b>Reveal in Finder</b>).</li>
              <li>Choose up to {OBSIDIAN_LIMITS.maxNotes} <b>.md</b> notes here. Folders and whole vaults can&apos;t be chosen.</li>
              <li>Check each note. Leave out any you don&apos;t want to send.</li>
              <li>Tick the confirmation for exactly that set, then upload.</li>
            </ol>
            <p className="border-t border-line px-6 py-3 text-xs text-muted">
              Notes that look like they contain passwords, keys, card or bank numbers, or SIN/SSN numbers are blocked. Remove that text in Obsidian and choose the note again. This check is a safety net, not a guarantee.
            </p>
          </Card>
        </div>
      </div>
    </>
  );
}
