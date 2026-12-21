"use client";
import { useMemo, useRef, useState, useTransition } from "react";
import { CheckCircle2, Lock, NotebookPen } from "lucide-react";
import { Badge, Button, Notice, cn } from "./ui";
import {
  OBSIDIAN_LIMITS,
  confirmGate,
  noteKey,
  oversizedNote,
  readNoteFile,
  reviewSelection,
  type ParsedNote,
  type ReviewItem,
  type SavingState,
  uploadPayload,
} from "@/lib/obsidian-notes";
import { saveObsidianNotes, type SaveResult } from "@/app/(app)/tech/obsidian/actions";
import { emptyPick, runPick, type Pick } from "@/lib/pick-guard";

// How many files one pick may hold before any are read. Well above the upload cap, so the preview can
// still show what was chosen and why some can't go.
const MAX_PICKED = 100;

const kb = (b: number) => (b < 1000 ? `${b} B` : `${(b / 1000).toFixed(b < 10_000 ? 1 : 0)} KB`);
const count = (v: number, one: string, many = `${one}s`) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;

/**
 * Manual, one-way: pick individual Markdown notes, review them, confirm, upload.
 * The final step only runs when `saving.available` is true; until then it stays disabled and says why.
 */
export function ObsidianNotesWizard({ saving, destination, audience }: { saving: SavingState; destination: string; audience: string }) {
  const [result, setResult] = useState<SaveResult | null>(null);
  const [sending, startSending] = useTransition();
  // Each choice of files gets a token; a slower read of an earlier choice is thrown away when it ends.
  const [pick, setPick] = useState<Pick<ParsedNote[]>>(emptyPick<ParsedNote[]>());
  const seq = useRef(0);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [confirmed, setConfirmed] = useState<string | null>(null);

  const notes = useMemo(() => (pick.status === "ready" ? pick.value : []), [pick]);
  const reading = pick.status === "reading";
  const review = useMemo(() => reviewSelection(notes, excluded), [notes, excluded]);
  const gate = confirmGate(review, confirmed, saving, reading);
  const blocked = review.items.filter((i) => i.status === "blocked").length;

  function onPick(list: File[]) {
    // Any new choice clears what was shown, left out and confirmed, before anything is read.
    setConfirmed(null);
    setExcluded(new Set());
    setResult(null);
    const token = ++seq.current;
    void runPick<ParsedNote[]>(token, setPick, async () => {
      if (list.length === 0) return null;
      if (list.length > MAX_PICKED) {
        return { error: `That's ${list.length} files. Choose up to ${MAX_PICKED} at a time; up to ${OBSIDIAN_LIMITS.maxNotes} can be uploaded at once.` };
      }
      const read: ParsedNote[] = [];
      for (const [i, f] of list.entries()) {
        // Too-big or non-Markdown files are listed but never opened.
        const n = f.size > OBSIDIAN_LIMITS.maxNoteBytes || !/\.md$/i.test(f.name) ? oversizedNote(f.name, f.size) : await readNoteFile(f.name, await f.text());
        read.push({ ...n, fileId: `${token}:${i}` });
      }
      return { value: read };
    });
  }

  function toggle(key: string) {
    if (pick.status !== "ready") return;
    setConfirmed(null);
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className="space-y-6">
      <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[var(--radius-card)] border-2 border-dashed border-line-strong bg-surface px-6 py-10 text-center transition-colors hover:border-accent">
        <span className="tile tile-violet size-12 rounded-2xl">{notes.length ? <CheckCircle2 size={22} /> : <NotebookPen size={22} />}</span>
        <span className="text-sm font-semibold text-ink">
          {reading ? "Reading…" : notes.length ? `${count(notes.length, "file")} chosen` : "Choose notes (.md)"}
        </span>
        <span className="max-w-md text-xs text-muted">
          {notes.length
            ? "Choose again to start over."
            : "Pick individual notes from your vault folder. They're read in your browser; PULSE can't see the rest of your vault, and nothing is sent until you confirm."}
        </span>
        <input
          type="file"
          multiple
          accept=".md,text/markdown"
          className="sr-only"
          onChange={(e) => {
            // Copy the chosen files before clearing the input, so the same files can be chosen again.
            const picked = Array.from(e.target.files ?? []);
            e.target.value = "";
            onPick(picked);
          }}
          data-testid="obsidian-files"
        />
      </label>
      {pick.status === "error" && <Notice tone="danger">{pick.error}</Notice>}

      {notes.length > 0 && (
        <section className="rounded-[var(--radius-card)] border border-line bg-surface shadow-[var(--shadow-card)]" data-testid="obsidian-preview">
          <div className="p-6 pb-4">
            <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">What would be uploaded</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              {count(review.ready.length, "note")} meet the upload rules ({kb(review.readyBytes)})
              {excluded.size > 0 && ` · ${excluded.size} left out by you`}
              {blocked > 0 && ` · ${blocked} can't be uploaded`}. Nothing has been sent.
            </p>
          </div>
          <ul className="divide-y divide-line border-t border-line">
            {review.items.map((it, i) => (
              <NoteRow key={`${i}-${noteKey(it.note)}`} item={it} onToggle={() => toggle(noteKey(it.note))} />
            ))}
          </ul>
          <div className="border-t border-line px-6 py-4 text-xs text-muted">
            Only the Markdown text of each ready note is uploaded. Pictures, attachments and embedded files are never included, and links to other notes stay as plain text.
          </div>

          <div className="space-y-3 border-t border-line px-6 py-4">
            <Notice tone="warn" title="Read every note before you confirm">
              &ldquo;Meets the upload rules&rdquo; only means the file is Markdown, within the size limits and readable. The check for passwords, card numbers and similar is a safety net and can miss things. Open &ldquo;Show the text that would be sent&rdquo; for each note, and check where the notes would go and who could read them there, before you confirm.
            </Notice>
            <div className="rounded-xl border border-line bg-canvas px-4 py-3 text-xs text-text" data-testid="obsidian-destination">
              <div><b>Where they would go:</b> {destination}</div>
              <div className="mt-1"><b>Who could read them:</b> {audience}</div>
              {!saving.available && <div className="mt-1 text-muted">Saving is switched off, so nothing goes anywhere yet.</div>}
            </div>
            <label className={cn("flex items-start gap-2 text-sm", review.ready.length === 0 && "opacity-50")}>
              <input
                type="checkbox"
                className="mt-0.5"
                disabled={review.ready.length === 0 || reading}
                checked={confirmed !== null && confirmed === review.fingerprint}
                onChange={(e) => setConfirmed(e.target.checked ? review.fingerprint : null)}
                data-testid="obsidian-confirm"
              />
              <span>
                I&apos;ve reviewed these {count(review.ready.length, "note")} and want to upload exactly these to PULSE. Nothing else from my vault is included.
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                disabled={!gate.allowed || sending}
                title={gate.allowed ? undefined : gate.reason}
                data-testid="obsidian-upload"
                onClick={() => {
                  // Re-checked at the moment of sending; the server checks everything again.
                  if (!confirmGate(review, confirmed, saving, reading).allowed) return;
                  const payload = uploadPayload(review);
                  const fp = review.fingerprint;
                  const token = seq.current;
                  startSending(async () => {
                    const r = await saveObsidianNotes(payload, fp, true);
                    if (seq.current === token) setResult(r); // a newer choice of files wins
                  });
                }}
              >
                {!saving.available && <Lock size={14} />} Upload {count(review.ready.length, "note")}
              </Button>
              {!gate.allowed && <span className="text-xs text-muted">{gate.reason}</span>}
            </div>
            {result && (
              <Notice tone={result.ok ? "good" : "danger"} title={result.ok ? "Saved" : "Nothing was saved"}>
                {result.ok
                  ? `${count(result.added.length, "note")} saved${result.alreadySaved.length ? `, ${count(result.alreadySaved.length, "note")} already saved and left as is` : ""}.`
                  : result.message}
              </Notice>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function NoteRow({ item, onToggle }: { item: ReviewItem; onToggle: () => void }) {
  const n = item.note;
  // A note blocked only because its name is shared can still be read, so the founder can pick which to keep.
  const readable = item.status !== "blocked" || item.blocks.every((b) => b.code === "duplicate_name");
  return (
    <li className="flex flex-wrap items-start gap-4 px-6 py-3 text-sm">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-text">{n.title}</span>
          {item.status === "ready" && <Badge tone="good">Meets upload rules</Badge>}
          {item.status === "excluded" && <Badge tone="muted">Left out</Badge>}
          {item.status === "blocked" && <Badge tone="danger">Can&apos;t upload</Badge>}
        </div>
        <div className="mt-0.5 text-xs text-faint">
          {n.name} · {kb(n.bytes)}
          {item.status !== "blocked" && ` · ${count(n.words, "word")}`}
          {n.tags.length > 0 && ` · ${n.tags.map((t) => `#${t}`).join(" ")}`}
        </div>
        {item.status !== "blocked" && (n.links.length > 0 || n.embeds.length > 0 || n.frontmatterKeys.length > 0) && (
          <div className="mt-1 text-xs text-muted">
            {n.frontmatterKeys.length > 0 && <span>Properties: {n.frontmatterKeys.join(", ")}. </span>}
            {n.links.length > 0 && <span>Links to {count(n.links.length, "note")} (kept as text). </span>}
            {n.embeds.length > 0 && <span className="text-warn">{count(n.embeds.length, "embedded file")} not included.</span>}
          </div>
        )}
        {item.blocks.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-xs text-danger">
            {item.blocks.map((b, i) => (
              <li key={i}>{b.message}</li>
            ))}
          </ul>
        )}
        {readable && n.markdown && (
          <details className="mt-1.5">
            <summary className="cursor-pointer text-xs font-medium text-accent">Show the text that would be sent</summary>
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-canvas p-3 font-mono text-[12px] text-text">{n.markdown}</pre>
          </details>
        )}
      </div>
      {readable && (
        <Button size="sm" onClick={onToggle}>
          {item.status === "excluded" ? "Include" : "Leave out"}
        </Button>
      )}
    </li>
  );
}
