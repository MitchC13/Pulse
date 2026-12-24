/**
 * Where to send someone after sign-in. Only a path on this site is allowed: anything that a browser
 * would read as another site (//evil.com, /\evil.com, tabs or newlines that browsers strip) falls back.
 */
export function safeNextPath(next: unknown, fallback = "/home"): string {
  if (typeof next !== "string" || next.length === 0 || next.length > 2000) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  // Backslashes and control or whitespace characters are what let a "path" turn into another host.
  if (/[\\\u0000-\u0020\u007f]/.test(next)) return fallback;
  const base = "https://pulse.invalid";
  let url: URL;
  try {
    url = new URL(next, base);
  } catch {
    return fallback;
  }
  if (url.origin !== base) return fallback;
  return url.pathname + url.search + url.hash;
}
