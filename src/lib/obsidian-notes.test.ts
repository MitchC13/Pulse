import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  OBSIDIAN_LIMITS,
  confirmGate,
  findSensitive,
  oversizedNote,
  readNote,
  readNoteFile,
  noteKey,
  reviewSelection,
  sha256Hex,
  uploadPayload,
  type ParsedNote,
} from "./obsidian-notes";

// Synthetic notes only (see __fixtures__/obsidian/README.md). Nothing reads a real vault.
const fixture = (name: string) => readFileSync(new URL(`./__fixtures__/obsidian/${name}`, import.meta.url), "utf8");
const note = (name: string, text: string) => readNote(name, text, `sha-${name}-${text.length}`);
const OFF = { available: false as const, reason: "Saving isn't set up yet." };
const ON = { available: true as const };

describe("readNote", () => {
  it("reads title, tags, links and embeds from a note with front matter", async () => {
    const n = await readNoteFile("weekly-review.md", fixture("weekly-review.md"));
    expect(n.blocks).toEqual([]);
    expect(n.title).toBe("Synthetic weekly review");
    expect(n.frontmatterKeys).toEqual(["title", "tags", "status"]);
    expect(n.tags).toEqual(["followup", "q1", "review"]);
    expect(n.links).toEqual(["Offer ladder", "Roadmap"]);
    expect(n.embeds).toEqual(["attachments/flow.svg", "whiteboard.png"]);
    expect(n.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("ignores tags and links inside code", () => {
    const n = note("weekly-review.md", fixture("weekly-review.md"));
    expect(n.tags).not.toContain("not-a-tag");
    expect(n.tags).not.toContain("inline-code-not-a-tag");
    expect(n.links).not.toContain("Not a link");
  });

  it("falls back to the first heading, then the file name", () => {
    const n = note("partner-ideas.md", fixture("partner-ideas.md"));
    expect(n.title).toBe("Synthetic partner ideas");
    expect(n.tags).toEqual(["ideas/pilot", "partners"]);
    expect(note("Plain.md", "Just text").title).toBe("Plain");
  });

  it("doesn't mistake an ordinary phone number for a SIN", () => {
    expect(note("partner-ideas.md", fixture("partner-ideas.md")).blocks).toEqual([]);
  });

  it("blocks files that aren't usable Markdown notes", () => {
    expect(note("notes.txt", fixture("notes.txt")).blocks[0].code).toBe("not_markdown");
    expect(note("empty.md", " \n\n").blocks[0].code).toBe("empty");
    expect(note("bin.md", "abc\u0000def").blocks[0].code).toBe("not_text");
    const big = note("big.md", "x".repeat(OBSIDIAN_LIMITS.maxNoteBytes + 1));
    expect(big.blocks[0].code).toBe("too_large");
    expect(big.markdown).toBe("");
  });

  it("blocks an oversized file without reading it", () => {
    const n = oversizedNote("huge.md", 9_000_000);
    expect(n.bytes).toBe(9_000_000);
    expect(n.blocks.map((b) => b.code)).toEqual(["too_large"]);
    expect(reviewSelection([n]).ready).toHaveLength(0);
    expect(oversizedNote("huge.pdf", 9_000_000).blocks[0].code).toBe("not_markdown");
  });

  it("normalizes line endings and a byte-order mark", () => {
    const n = note("win.md", "\uFEFF# Title\r\nline\r\n");
    expect(n.markdown).toBe("# Title\nline\n");
    expect(n.title).toBe("Title");
  });
});

describe("sensitive content", () => {
  it("blocks notes with a password or a card number, and never echoes the value", () => {
    const pw = note("contains-password.md", fixture("contains-password.md"));
    expect(pw.blocks).toHaveLength(1);
    expect(pw.blocks[0].code).toBe("sensitive");
    expect(pw.blocks[0].message).toContain("Line 4");
    expect(pw.blocks[0].message).not.toContain("not-a-real-password");

    const card = note("contains-card.md", fixture("contains-card.md"));
    expect(card.blocks[0].message).toContain("a card number");
    expect(card.blocks[0].message).not.toContain("4242");
  });

  it("recognizes common key formats and ID numbers", () => {
    const whats = (s: string) => findSensitive(s).map((f) => f.what);
    expect(whats("-----BEGIN RSA PRIVATE KEY-----")).toEqual(["a private key"]);
    expect(whats("key sk_live_" + "a".repeat(24))).toEqual(["a Stripe key"]);
    expect(whats("ssn 123-45-6789")).toEqual(["a US Social Security number"]);
    expect(whats("SIN: 046 454 286")).toEqual(["a Social Insurance Number"]);
    expect(whats("account number 12345678")).toEqual(["a bank account number"]);
    expect(whats("order 1234567890123 shipped")).toEqual([]); // not a valid card checksum
    expect(whats("Revenue was 4,200 in Q1 and 3,900 in Q2")).toEqual([]);
  });
});

describe("reviewSelection", () => {
  const a = note("a.md", "# A");
  const b = note("b.md", "# B");
  const pw = note("contains-password.md", fixture("contains-password.md"));

  it("marks each note ready, excluded or blocked, in name order", () => {
    const r = reviewSelection([pw, b, a], new Set([noteKey(b)]));
    expect(r.items.map((i) => [i.note.name, i.status])).toEqual([
      ["a.md", "ready"],
      ["b.md", "excluded"],
      ["contains-password.md", "blocked"],
    ]);
    expect(r.ready.map((n) => n.name)).toEqual(["a.md"]);
  });

  it("blocks every file sharing a name with different text, letter case ignored: no winner", () => {
    const again = readNote("A.md", "# other", "sha-other");
    for (const order of [[a, again], [again, a]]) {
      const r = reviewSelection(order);
      expect(r.ready).toHaveLength(0);
      expect(r.items.map((i) => [i.status, i.blocks[0]?.code])).toEqual([["blocked", "duplicate_name"], ["blocked", "duplicate_name"]]);
    }
  });
  it("blocks the same note chosen twice too, until the extra copy is left out", () => {
    const one = { ...a, fileId: "1:0" };
    const two = { ...a, fileId: "1:1" };
    expect(reviewSelection([one, two]).ready).toHaveLength(0);
    const fixed = reviewSelection([one, two], new Set([noteKey(two)]));
    expect(fixed.ready).toEqual([one]);
    expect(fixed.items.map((i) => i.status).sort()).toEqual(["excluded", "ready"]);
  });
  it("resolves a collision only by leaving out one exact file, never every file with that name", () => {
    const x = { ...a, fileId: "1:0" };
    const y = { ...readNote("a.md", "# different", "sha-y"), fileId: "1:1" };
    const keepY = reviewSelection([x, y], new Set([noteKey(x)]));
    expect(keepY.ready.map((n) => n.sha256)).toEqual(["sha-y"]);
    const keepX = reviewSelection([y, x], new Set([noteKey(y)]));
    expect(keepX.ready.map((n) => noteKey(n))).toEqual(["1:0"]);
    // Leaving out by bare name does nothing: the key is per file.
    expect(reviewSelection([x, y], new Set(["a.md"])).ready).toHaveLength(0);
  });

  it("caps the number of notes per upload", () => {
    const many: ParsedNote[] = Array.from({ length: OBSIDIAN_LIMITS.maxNotes + 2 }, (_, i) => note(`n${String(i).padStart(2, "0")}.md`, `# ${i}`));
    const r = reviewSelection(many);
    expect(r.ready).toHaveLength(OBSIDIAN_LIMITS.maxNotes);
    expect(r.items.filter((i) => i.blocks[0]?.code === "over_count")).toHaveLength(2);
  });

  it("caps the total size per upload", () => {
    const chunk = "y".repeat(OBSIDIAN_LIMITS.maxNoteBytes - 10);
    const notes = Array.from({ length: 9 }, (_, i) => note(`big${i}.md`, chunk));
    const r = reviewSelection(notes);
    expect(r.readyBytes).toBeLessThanOrEqual(OBSIDIAN_LIMITS.maxTotalBytes);
    expect(r.items.some((i) => i.blocks[0]?.code === "over_total")).toBe(true);
  });
});

describe("confirmGate", () => {
  const a = note("a.md", "# A");
  const b = note("b.md", "# B");

  it("needs at least one note and a confirmation of this exact set", () => {
    expect(confirmGate(reviewSelection([]), null, ON).allowed).toBe(false);
    const r = reviewSelection([a, b]);
    expect(confirmGate(r, null, ON)).toEqual({ allowed: false, reason: "Review the notes above, then confirm." });
    expect(confirmGate(r, r.fingerprint, ON)).toEqual({ allowed: true, reason: "" });
  });

  it("clears the confirmation when the selection or a note's content changes", () => {
    const r = reviewSelection([a, b]);
    expect(confirmGate(reviewSelection([a, b], new Set([noteKey(b)])), r.fingerprint, ON).allowed).toBe(false);
    const edited = readNote("b.md", "# B edited", "sha-edited");
    expect(confirmGate(reviewSelection([a, edited]), r.fingerprint, ON).allowed).toBe(false);
  });

  it("stays closed while the chosen files are still being read", () => {
    const r = reviewSelection([a]);
    expect(confirmGate(r, r.fingerprint, ON, true)).toEqual({ allowed: false, reason: "Still reading the chosen files." });
  });

  it("stays closed, with the reason, while saving isn't set up", () => {
    const r = reviewSelection([a]);
    expect(confirmGate(r, r.fingerprint, OFF)).toEqual({ allowed: false, reason: "Saving isn't set up yet." });
  });
});

describe("uploadPayload", () => {
  it("contains only the ready notes and their Markdown, nothing else", async () => {
    const good = await readNoteFile("weekly-review.md", fixture("weekly-review.md"));
    const blocked = note("contains-card.md", fixture("contains-card.md"));
    const left = note("b.md", "# B");
    const p = uploadPayload(reviewSelection([good, blocked, left], new Set([noteKey(left)])));
    expect(p.notes.map((n) => n.name)).toEqual(["weekly-review.md"]);
    expect(Object.keys(p.notes[0]).sort()).toEqual(["markdown", "name", "sha256", "title"]);
    expect(p.notes[0].sha256).toBe(await sha256Hex(fixture("weekly-review.md")));
  });
});
