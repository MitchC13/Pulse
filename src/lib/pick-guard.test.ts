import { describe, expect, it } from "vitest";
import { emptyPick, runPick, settlePick, startPick, updateReady, type Pick } from "./pick-guard";
import { readChosenExport, type ChosenExport } from "./reconcile-csv";

// Synthetic "files" whose reads finish when the test says so. Reading is switched on here (`true`) only to
// test the race handling; the page leaves it off, so real files are never opened.
function slowFile(name: string, body: string, size = body.length) {
  let finish!: () => void;
  let fail!: () => void;
  const done = new Promise<string>((res, rej) => {
    finish = () => res(body);
    fail = () => rej(new Error("synthetic read failure"));
  });
  return { file: { name, size, text: () => done }, finish, fail };
}
function harness<T>() {
  let state: Pick<T> = emptyPick<T>();
  let seq = 0;
  const set = (f: (p: Pick<T>) => Pick<T>) => void (state = f(state));
  return { get: () => state, set, next: () => ++seq };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("choosing files: stale reads never win", () => {
  it("drops an older, slower read that finishes after a newer choice", async () => {
    const h = harness<ChosenExport>();
    const a = slowFile("a-SYNTHETIC.csv", "old");
    const b = slowFile("b-SYNTHETIC.csv", "new");
    const pa = runPick(h.next(), h.set, () => readChosenExport(a.file, true));
    const pb = runPick(h.next(), h.set, () => readChosenExport(b.file, true));
    b.finish();
    await pb;
    expect(h.get()).toMatchObject({ status: "ready", value: { fileName: "b-SYNTHETIC.csv", text: "new" } });
    a.finish();
    await pa;
    expect(h.get()).toMatchObject({ status: "ready", value: { fileName: "b-SYNTHETIC.csv", text: "new" } });
  });
  it("keeps showing 'reading' for the newer choice when an older one finishes first", async () => {
    const h = harness<ChosenExport>();
    const a = slowFile("a-SYNTHETIC.csv", "old");
    const b = slowFile("b-SYNTHETIC.csv", "new");
    const pa = runPick(h.next(), h.set, () => readChosenExport(a.file, true));
    const pb = runPick(h.next(), h.set, () => readChosenExport(b.file, true));
    a.finish();
    await pa;
    expect(h.get()).toMatchObject({ status: "reading", token: 2, value: null });
    b.finish();
    await pb;
    expect(h.get().status).toBe("ready");
  });
  it("ignores an older read's failure, and shows a newer read's failure clearly with nothing else", async () => {
    const h = harness<ChosenExport>();
    const a = slowFile("a-SYNTHETIC.csv", "old");
    const b = slowFile("b-SYNTHETIC.csv", "new");
    const pa = runPick(h.next(), h.set, () => readChosenExport(a.file, true));
    const pb = runPick(h.next(), h.set, () => readChosenExport(b.file, true));
    a.fail();
    await pa;
    expect(h.get().status).toBe("reading");
    b.fail();
    await pb;
    expect(h.get()).toEqual({ token: 2, status: "error", value: null, error: "The file couldn't be read. Choose it again." });
  });
  it("refuses wrong file types and oversize files without reading them", async () => {
    expect(await readChosenExport({ name: "notes.txt", size: 1, text: () => Promise.reject(new Error("must not read")) }, true)).toEqual({ error: "Choose the export as a .csv file." });
    const big = await readChosenExport({ name: "big.csv", size: 5_000_001, text: () => Promise.reject(new Error("must not read")) }, true);
    expect(big !== null && "error" in big ? big.error : "").toContain("over 5 MB");
    expect(await readChosenExport(undefined)).toBe(null);
  });
  it("starts every new file with blank provenance and business: nothing carries over", async () => {
    const h = harness<ChosenExport>();
    const a = slowFile("a-SYNTHETIC.csv", "x");
    const t1 = h.next();
    const pa = runPick(t1, h.set, () => readChosenExport(a.file, true));
    a.finish();
    await pa;
    h.set((p) => updateReady(p, t1, (v) => ({ ...v, business: "DEMO", provenance: { sourceAccount: "acct_synthetic_main", environment: "live", exportedAt: "2027-03-14T12:00:00Z", coversFrom: "2027-01-01", coversTo: "2027-03-14" } })));
    expect(h.get()).toMatchObject({ value: { business: "DEMO", provenance: { environment: "live" } } });
    const b = slowFile("b-SYNTHETIC.csv", "y");
    const t2 = h.next();
    const pb = runPick(t2, h.set, () => readChosenExport(b.file, true));
    expect(h.get()).toMatchObject({ status: "reading", value: null }); // the old details are gone at once
    // A late edit aimed at the old file is ignored.
    h.set((p) => updateReady(p, t1, (v) => ({ ...v, business: "STALE" })));
    b.finish();
    await pb;
    expect(h.get()).toMatchObject({
      status: "ready",
      value: { fileName: "b-SYNTHETIC.csv", business: "", provenance: { sourceAccount: "", environment: "unknown", exportedAt: null, coversFrom: null, coversTo: null } },
    });
  });
  it("settles only the current token", () => {
    const s = startPick<string>(3);
    expect(settlePick(s, 2, { value: "old" })).toBe(s);
    expect(settlePick(s, 3, { value: "new" })).toEqual({ token: 3, status: "ready", value: "new", error: null });
    expect(settlePick(s, 3, null)).toEqual({ token: 3, status: "idle", value: null, error: null });
  });
  it("lets the event loop interleave without changing the result", async () => {
    const h = harness<ChosenExport>();
    const files = [0, 1, 2, 3].map((i) => slowFile(`f${i}-SYNTHETIC.csv`, `t${i}`));
    const runs = files.map((f) => runPick(h.next(), h.set, () => readChosenExport(f.file, true)));
    for (const i of [2, 0, 3, 1]) {
      files[i].finish();
      await tick();
    }
    await Promise.all(runs);
    expect(h.get()).toMatchObject({ token: 4, status: "ready", value: { text: "t3" } });
  });
});
