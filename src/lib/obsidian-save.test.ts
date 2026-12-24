import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nameKey, nameProblem, readNote, readNoteFile, reviewSelection, sha256Hex, uploadPayload, type ParsedNote } from "./obsidian-notes";
import {
  OBSIDIAN_AUDIENCE,
  OBSIDIAN_DESTINATION,
  OBSIDIAN_SAVED_NOTES_ENABLED,
  OBSIDIAN_SAVING_ENABLED,
  authorizeSave,
  planSave,
  savingState,
  validateUpload,
  type CheckedNote,
} from "./obsidian-save";

// Synthetic notes only. Nothing reads a real vault, signs in, or touches a database.
const src = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const MIGRATION = src("../../supabase/migrations/20261221000100_pulse_obsidian_notes.sql");
const ACTIONS = src("../app/(app)/tech/obsidian/actions.ts");
const SAVED_PAGE = src("../app/(app)/tech/obsidian/saved/page.tsx");
const WIZARD = src("../components/obsidian-notes-wizard.tsx");

const COMPOSED = "Caf\u00e9 plan.md"; // é as one character
const DECOMPOSED = "Cafe\u0301 plan.md"; // e + combining accent

async function picked(files: [string, string][]): Promise<ParsedNote[]> {
  return Promise.all(files.map(async ([name, text], i) => ({ ...(await readNoteFile(name, text)), fileId: `1:${i}` })));
}
async function confirmedUpload(files: [string, string][]) {
  const review = reviewSelection(await picked(files));
  return { payload: uploadPayload(review), fingerprint: review.fingerprint, review };
}

describe("switched off by default", () => {
  it("keeps saving and the saved-notes page off", () => {
    expect(OBSIDIAN_SAVING_ENABLED).toBe(false);
    expect(OBSIDIAN_SAVED_NOTES_ENABLED).toBe(false);
    expect(savingState().available).toBe(false);
  });
  it("refuses in the server action before signing in or reaching the database", () => {
    const save = ACTIONS.slice(ACTIONS.indexOf("export async function saveObsidianNotes"));
    expect(save.indexOf("if (!OBSIDIAN_SAVING_ENABLED) return")).toBeGreaterThan(-1);
    expect(save.indexOf("if (!OBSIDIAN_SAVING_ENABLED) return")).toBeLessThanOrEqual(save.indexOf("requireMember("));
    expect(save.indexOf("requireMember(")).toBeLessThanOrEqual(save.indexOf("supabaseServer("));
    const remove = ACTIONS.slice(ACTIONS.indexOf("export async function removeObsidianNote"));
    expect(remove.indexOf("if (!OBSIDIAN_SAVED_NOTES_ENABLED) return")).toBeLessThanOrEqual(remove.indexOf("requireMember("));
    expect(SAVED_PAGE.indexOf("if (!OBSIDIAN_SAVED_NOTES_ENABLED)")).toBeLessThanOrEqual(SAVED_PAGE.indexOf("supabaseServer()"));
  });
  it("never logs, and never renders note text as HTML", () => {
    for (const f of [ACTIONS, SAVED_PAGE, WIZARD, src("./obsidian-save.ts"), src("./obsidian-notes.ts")]) {
      expect(/console\.|dangerouslySetInnerHTML|<iframe|<img/.test(f)).toBe(false);
    }
    expect(SAVED_PAGE).toContain("<pre");
  });
  it("states the exact destination and audience at the confirmation", () => {
    expect(OBSIDIAN_DESTINATION).toContain("PULSE's own database");
    expect(OBSIDIAN_AUDIENCE).toContain("Founders only");
    expect(OBSIDIAN_AUDIENCE).toContain("two-factor");
    expect(WIZARD).toContain('data-testid="obsidian-destination"');
  });
});

describe("one canonical name key", () => {
  it("treats composed and decomposed accents, and letter case, as the same name", () => {
    expect(nameKey(COMPOSED)).toBe(nameKey(DECOMPOSED));
    expect(nameKey("Plan.md")).toBe(nameKey("PLAN.MD"));
    expect(nameKey("Plan.md")).not.toBe(nameKey("Plan 2.md"));
  });
  it("blocks every note in a composed/decomposed pair, in either order", async () => {
    for (const files of [
      [[COMPOSED, "# A\none"], [DECOMPOSED, "# B\ntwo"]],
      [[DECOMPOSED, "# B\ntwo"], [COMPOSED, "# A\none"]],
    ] as [string, string][][]) {
      const r = reviewSelection(await picked(files));
      expect(r.ready).toEqual([]);
      expect(r.items.every((i) => i.blocks.some((b) => b.code === "duplicate_name"))).toBe(true);
    }
  });
  it("blocks a case-only pair", async () => {
    const r = reviewSelection(await picked([["Plan.md", "# A\none"], ["PLAN.md", "# B\ntwo"]]));
    expect(r.ready).toEqual([]);
  });
  it("refuses hidden, direction-changing, control and path characters in names", () => {
    for (const bad of ["a\u202Egpj.md", "zero\u200Bwidth.md", "tab\tname.md", "x\u0000.md", "folder/note.md", "..\\note.md", " lead.md", "pua\uE000.md", "a".repeat(201) + ".md"]) {
      expect(nameProblem(bad)).not.toBeNull();
      expect(readNote(bad, "# x\ny", "s").blocks[0]?.code === "bad_name" || !/\.md$/.test(bad)).toBe(true);
    }
    expect(nameProblem(COMPOSED)).toBeNull();
    expect(nameProblem(DECOMPOSED)).toBeNull();
  });
  it("uses the same rule in the database: key column, check and unique index", () => {
    expect(MIGRATION).toContain("check (name_key = lower(normalize(name, NFKC)))");
    expect(MIGRATION).toContain("v_key := lower(normalize(v_name, NFKC));");
    expect(MIGRATION).toMatch(/create unique index[^;]*\(name_key\) where removed_at is null/);
  });
});

describe("server re-check (validateUpload)", () => {
  it("accepts exactly the confirmed set, re-hashing every note", async () => {
    const { payload, fingerprint } = await confirmedUpload([["a.md", "# A\none"], ["b.md", "# B\ntwo"]]);
    const v = await validateUpload(payload, fingerprint);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.notes.map((n) => n.nameKey)).toEqual(["a.md", "b.md"]);
  });
  it("hashes the normalized text, so CRLF and BOM files still check out on the server", async () => {
    const { payload, fingerprint } = await confirmedUpload([["w.md", "\uFEFF# W\r\nline\r\n"]]);
    expect(payload.notes[0].markdown).toBe("# W\nline\n");
    expect(payload.notes[0].sha256).toBe(await sha256Hex("# W\nline\n"));
    expect((await validateUpload(payload, fingerprint)).ok).toBe(true);
  });
  it("refuses changed text, a wrong hash, a different set, or a missing confirmation", async () => {
    const { payload, fingerprint } = await confirmedUpload([["a.md", "# A\none"]]);
    const edited = { notes: [{ ...payload.notes[0], markdown: "# A\nchanged" }] };
    expect(await validateUpload(edited, fingerprint)).toMatchObject({ ok: false });
    const rehashed = { notes: [{ ...edited.notes[0], sha256: await sha256Hex("# A\nchanged") }] };
    expect(await validateUpload(rehashed, fingerprint)).toEqual({ ok: false, message: "These aren't the notes you confirmed. Review them and confirm again." });
    expect(await validateUpload(payload, null)).toMatchObject({ ok: false });
    expect(await validateUpload(payload, "")).toMatchObject({ ok: false });
    const retitled = { notes: [{ ...payload.notes[0], title: "Other" }] };
    expect(await validateUpload(retitled, fingerprint)).toMatchObject({ ok: false });
  });
  it("refuses a composed/decomposed pair sent straight to the server, without picking one", async () => {
    const notes = [];
    for (const [name, md] of [[COMPOSED, "# A\none"], [DECOMPOSED, "# B\ntwo"]]) notes.push({ name, title: md.slice(2, 3), markdown: md, sha256: await sha256Hex(md) });
    const v = await validateUpload({ notes }, "anything");
    expect(v.ok).toBe(false);
  });
  it("refuses sensitive text, malformed input and oversize payloads without quoting the note", async () => {
    const secret = "# K\npassword: hunter2hunter2";
    const v = await validateUpload({ notes: [{ name: "k.md", title: "K", markdown: secret, sha256: await sha256Hex(secret) }] }, "x");
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.message.includes("hunter2")).toBe(false);
    for (const bad of [null, {}, { notes: "x" }, { notes: [null] }, { notes: [{ name: 1 }] }, { notes: [] }]) {
      expect((await validateUpload(bad, "x")).ok).toBe(false);
    }
    const big = "# B\n" + "x".repeat(256_001);
    expect(await validateUpload({ notes: [{ name: "b.md", title: "B", markdown: big, sha256: "0" }] }, "x")).toEqual({ ok: false, message: "The upload is over the size limit." });
    expect((await validateUpload({ notes: Array.from({ length: 26 }, (_, i) => ({ name: `n${i}.md` })) }, "x")).ok).toBe(false);
  });
  it("keeps hostile Markdown as inert text: stored exactly as written, nothing fetched or run", async () => {
    const hostile = '# T\n<script>alert(1)</script>\n<img src="https://example.invalid/x.png" onerror="alert(2)">\n[click](javascript:alert(3))\n![[secret.png]]';
    const { payload, fingerprint } = await confirmedUpload([["h.md", hostile]]);
    const v = await validateUpload(payload, fingerprint);
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.notes[0].markdown).toBe(hostile);
    // Pages show it in <pre> as text (React escapes it); the static scan above checks no HTML rendering.
  });
});

describe("who may save", () => {
  it("allows founders signed in with two-factor only", () => {
    expect(authorizeSave(null).ok).toBe(false);
    expect(authorizeSave({ is_founder: false, aal: "aal2" }).ok).toBe(false);
    expect(authorizeSave({ is_founder: true, aal: "aal1" }).ok).toBe(false);
    expect(authorizeSave({ is_founder: true, aal: "aal2" }).ok).toBe(true);
  });
  it("is enforced again by the database: RLS forced, founders-with-2FA read only, no direct writes", () => {
    expect(MIGRATION).toContain("alter table public.pulse_obsidian_notes enable row level security;");
    expect(MIGRATION).toContain("alter table public.pulse_obsidian_notes force row level security;");
    expect(MIGRATION).toContain("revoke all on public.pulse_obsidian_notes from public, anon, authenticated;");
    expect(MIGRATION).toContain("grant select on public.pulse_obsidian_notes to authenticated;");
    expect(/grant (insert|update|delete|all)[^;]*pulse_obsidian_notes/i.test(MIGRATION)).toBe(false);
    expect(/create policy[^;]*for (insert|update|delete|all)/i.test(MIGRATION)).toBe(false);
    expect(MIGRATION).toContain("using (pulse_private.is_founder_mfa());");
    expect((MIGRATION.match(/not pulse_private\.is_founder_mfa\(\)/g) ?? []).length).toBe(2); // save and remove
    expect(MIGRATION).toContain("revoke execute on function public.pulse_obsidian_save(jsonb, boolean) from public, anon;");
    expect(MIGRATION).toContain("revoke execute on function public.pulse_obsidian_remove(uuid, text) from public, anon;");
  });
  it("never overwrites in the database: no ON CONFLICT, hash recomputed, removal wipes text", () => {
    expect(/on conflict\s*(\(|do|on)/i.test(MIGRATION)).toBe(false); // the comment mentions it; no SQL uses it
    expect(MIGRATION).toContain("encode(sha256(convert_to(v_md, 'UTF8')), 'hex')");
    expect(MIGRATION).toContain("set removed_at = now(), removed_by = v_me, markdown = '', title = ''");
    expect(/raise[^;]*v_md/.test(MIGRATION)).toBe(false); // errors never include note text
  });
});

describe("duplicates against saved notes (planSave mirrors the database rule)", () => {
  const n = async (name: string, md: string): Promise<CheckedNote> => ({ name, nameKey: nameKey(name), sha256: await sha256Hex(md), title: "t", markdown: md, bytes: md.length });
  it("same name, same text: already saved, nothing written", async () => {
    const a = await n("Plan.md", "# P\none");
    expect(planSave([a], [{ nameKey: "plan.md", sha256: a.sha256 }])).toEqual({ ok: true, add: [], alreadySaved: [a] });
  });
  it("same name (any case or accent form), different text: the whole upload is refused", async () => {
    const a = await n("PLAN.md", "# P\nnew");
    const b = await n("other.md", "# O\nfine");
    const r = planSave([b, a], [{ nameKey: "plan.md", sha256: "0".repeat(64) }]);
    expect(r.ok).toBe(false);
    const c = await n(DECOMPOSED, "# C\nnew");
    expect(planSave([c], [{ nameKey: nameKey(COMPOSED), sha256: "0".repeat(64) }]).ok).toBe(false);
  });
  it("two saves at the same time: the second is refused whole, the first is kept", async () => {
    // A model of the database: one transaction per save, a unique key on live names, no ON CONFLICT.
    const table = new Map<string, string>();
    const commit = (notes: CheckedNote[]) => {
      const staged = new Map(table);
      for (const x of notes) {
        if (staged.has(x.nameKey)) throw new Error("unique_violation");
        staged.set(x.nameKey, x.sha256);
      }
      for (const [k, v] of staged) table.set(k, v);
    };
    const first = [await n(COMPOSED, "# A\none"), await n("x.md", "# X\nx")];
    const second = [await n("y.md", "# Y\ny"), await n(DECOMPOSED, "# B\ntwo")];
    // Both planned against the same empty table, as two racing requests would be.
    expect(planSave(first, []).ok).toBe(true);
    expect(planSave(second, []).ok).toBe(true);
    commit(first);
    let refused = false;
    try {
      commit(second);
    } catch {
      refused = true;
    }
    expect(refused).toBe(true);
    expect([...table.keys()].sort()).toEqual([nameKey(COMPOSED), "x.md"]); // y.md wasn't half-saved
  });
});
