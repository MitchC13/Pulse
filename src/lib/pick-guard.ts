// Guards a "choose files, then read them" step against out-of-order reads. Each new choice gets a
// higher token (from a counter the caller owns, e.g. a React ref). A read that finishes, or fails,
// after a newer choice was made is thrown away, so an older, slower read can never overwrite a newer
// selection, its error, or its "reading" state.
// Plain and import-free so the races can be tested without a browser.

export type Pick<T> =
  | { token: number; status: "idle"; value: null; error: null }
  | { token: number; status: "reading"; value: null; error: null }
  | { token: number; status: "ready"; value: T; error: null }
  | { token: number; status: "error"; value: null; error: string };

export type Outcome<T> = { value: T } | { error: string } | null;

export const emptyPick = <T>(): Pick<T> => ({ token: 0, status: "idle", value: null, error: null });

/** A new choice: drops whatever was shown before (value, error, anything derived from it). */
export const startPick = <T>(token: number): Pick<T> => ({ token, status: "reading", value: null, error: null });

/** Settles the choice with this token; ignored when a newer choice exists. */
export function settlePick<T>(prev: Pick<T>, token: number, outcome: Outcome<T>): Pick<T> {
  if (token !== prev.token) return prev;
  if (outcome === null) return { token, status: "idle", value: null, error: null };
  return "error" in outcome ? { token, status: "error", value: null, error: outcome.error } : { token, status: "ready", value: outcome.value, error: null };
}

/**
 * Runs one choice: start, read, settle. `set` takes an updater (React's functional setState fits).
 * A read that throws becomes an error message; nothing is thrown to the caller.
 */
export async function runPick<T>(token: number, set: (f: (prev: Pick<T>) => Pick<T>) => void, read: () => Promise<Outcome<T>>): Promise<void> {
  set(() => startPick<T>(token));
  let outcome: Outcome<T>;
  try {
    outcome = await read();
  } catch {
    outcome = { error: "The file couldn't be read. Choose it again." };
  }
  set((prev) => settlePick(prev, token, outcome));
}

/** Changes the ready value of the choice with this token (e.g. details typed about the file); ignored otherwise. */
export function updateReady<T>(prev: Pick<T>, token: number, f: (v: T) => T): Pick<T> {
  return prev.status === "ready" && prev.token === token ? { ...prev, value: f(prev.value) } : prev;
}
