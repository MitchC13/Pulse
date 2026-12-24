import { describe, expect, it } from "vitest";
import { safeNextPath } from "./safe-next";

describe("safeNextPath", () => {
  it("keeps paths on this site", () => {
    expect(safeNextPath("/dashboard")).toBe("/dashboard");
    expect(safeNextPath("/work?scope=all&state=blocked")).toBe("/work?scope=all&state=blocked");
    expect(safeNextPath("/customers#top")).toBe("/customers#top");
  });

  it("refuses anything that leads to another site", () => {
    for (const bad of [
      "//evil.com", "/\\evil.com", "/\\/evil.com", "\\\\evil.com", "/\t/evil.com", "/\n/evil.com",
      "https://evil.com", "http:/evil.com", "evil.com", "javascript:alert(1)", " /home", "/%0a",
    ]) {
      const out = safeNextPath(bad);
      expect(out.startsWith("/") && !out.startsWith("//")).toBe(true);
      expect(new URL(out, "https://pulse.example").origin).toBe("https://pulse.example");
    }
    expect(safeNextPath("/\\evil.com")).toBe("/home");
    expect(safeNextPath("/\t/evil.com")).toBe("/home");
  });

  it("falls back for missing or odd values", () => {
    expect(safeNextPath(undefined)).toBe("/home");
    expect(safeNextPath(["/a"])).toBe("/home");
    expect(safeNextPath("", "/login")).toBe("/login");
    expect(safeNextPath("/" + "a".repeat(3000))).toBe("/home");
  });
});
