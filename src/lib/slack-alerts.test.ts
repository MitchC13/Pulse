import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SLACK_CONFIG,
  PULSE_ORIGIN,
  SLACK_PAYLOAD_POLICY,
  approvalCovers,
  SLACK_PROPOSED_SCOPES,
  SLACK_REFUSED_SCOPES,
  SLACK_SENDING_ENABLED,
  checkConfig,
  pacePlan,
  previewAlert,
  sendBlockers,
  type SlackConfig,
} from "./slack-alerts";

// Synthetic events only; nothing here can reach Slack.
const APPROVAL = { by: "founder-synthetic", at: "2027-03-15T12:00:00Z", channelId: "C0SYNTHETIC1", events: ["task_blocked", "payment_to_confirm"] as SlackConfig["events"], payloadPolicy: SLACK_PAYLOAD_POLICY, revokedAt: null };
const ON: SlackConfig = { enabled: true, channelId: "C0SYNTHETIC1", events: ["payment_to_confirm", "task_blocked"], appInChannel: true, standingApproval: APPROVAL };

describe("defaults and access", () => {
  it("starts off, with no channel and no events", () => {
    expect(DEFAULT_SLACK_CONFIG).toEqual({ enabled: false, channelId: null, events: [], appInChannel: false, standingApproval: null });
  });
  it("proposes chat:write only, never chat:write.public", () => {
    expect([...SLACK_PROPOSED_SCOPES]).toEqual(["chat:write"]);
    expect((SLACK_REFUSED_SCOPES as readonly string[]).includes("chat:write.public")).toBe(true);
  });
  it("can't send: off in code, and every missing prerequisite is listed", () => {
    expect(SLACK_SENDING_ENABLED).toBe(false);
    const d = sendBlockers({ ...DEFAULT_SLACK_CONFIG, events: [] });
    for (const s of ["switched off", "token", "aren't turned on", "No channel", "No events", "standing approval"]) expect(d.some((x) => x.includes(s))).toBe(true);
    // Even fully configured, sending stays blocked.
    expect(sendBlockers(ON).length > 0).toBe(true);
    expect(sendBlockers({ ...ON, appInChannel: false }).some((x) => x.includes("added to that channel"))).toBe(true);
  });
  it("refuses channel names, unknown or repeated events", () => {
    expect(checkConfig({ ...ON, channelId: "#general" })[0].field).toBe("channelId");
    expect(checkConfig({ ...ON, channelId: "general" })).toHaveLength(1);
    expect(checkConfig({ ...ON, events: ["task_blocked", "task_blocked"] })).toHaveLength(1);
    expect(checkConfig({ ...ON, events: ["everything" as never] })).toHaveLength(1);
    expect(checkConfig(ON)).toEqual([]);
  });
});

describe("a standing approval covers exactly what was approved", () => {
  it("covers the approved channel, events (in any order) and payload policy", () => {
    expect(approvalCovers(ON)).toEqual({ ok: true, reason: null });
  });
  it("stops counting when the channel, the events or the payload policy change, or it's revoked", () => {
    expect(approvalCovers({ ...ON, channelId: "C0SYNTHETIC2" }).reason).toContain("channel changed");
    expect(approvalCovers({ ...ON, events: [...ON.events, "deal_won"] }).reason).toContain("events changed");
    expect(approvalCovers({ ...ON, events: ["task_blocked"] }).reason).toContain("events changed");
    expect(approvalCovers({ ...ON, standingApproval: { ...APPROVAL, payloadPolicy: "older-policy" } }).reason).toContain("contain changed");
    expect(approvalCovers({ ...ON, standingApproval: { ...APPROVAL, revokedAt: "2027-03-16T00:00:00Z" } }).reason).toContain("revoked");
    expect(sendBlockers({ ...ON, channelId: "C0SYNTHETIC2" }).some((x) => x.includes("approve again"))).toBe(true);
  });
  it("still can't send with a valid approval: off in code, no token, no verified PULSE address", () => {
    const b = sendBlockers(ON);
    for (const s of ["switched off", "token", "web address", "No approval is recorded on PULSE's server"]) expect(b.some((x) => x.includes(s))).toBe(true);
  });
  it("takes no link address from callers", () => {
    expect(previewAlert.length).toBe(2);
    const p = previewAlert(ON, { kind: "task_blocked", business: "DEMO", recordId: "t1", baseUrl: "https://evil.example.invalid" })!;
    expect(p.link.includes("evil")).toBe(false);
  });
});

describe("previews carry safe data only", () => {
  const evil = {
    kind: "payment_to_confirm" as const,
    business: "DEMO",
    recordId: "col_SYN_1",
    amount: 4200.5,
    currency: "USD",
    email: "ava@example.test",
    phone: "+1 555 0100",
    customer: "Ava Example",
    note: "card 4242 4242 4242 4242",
  };
  it("builds the text from the event kind, business code and a PULSE link, nothing else", () => {
    const p = previewAlert(ON, evil)!;
    expect(PULSE_ORIGIN).toBe(null);
    expect(p.text).toBe("A payment is waiting for a founder to confirm (DEMO). Open PULSE to see it: /go/payment/col_SYN_1");
    for (const leak of ["4200", "USD", "ava@", "555", "Ava", "4242"]) expect(p.text.includes(leak)).toBe(false);
  });
  it("drops unsafe ids and business values instead of echoing them", () => {
    const p = previewAlert(ON, { ...evil, recordId: "<script>alert(1)</script>", business: "<b>x</b>" })!;
    expect(p.text.includes("<")).toBe(false);
    expect(p.link.endsWith("/go/payment/unknown")).toBe(true);
  });
  it("gives nothing for events the configuration doesn't include", () => {
    expect(previewAlert(ON, { kind: "deal_won", business: "DEMO", recordId: "d1" })).toBe(null);
    expect(previewAlert(DEFAULT_SLACK_CONFIG, evil)).toBe(null);
  });
  it("paces at one message a second, and groups bursts into one digest", () => {
    expect(pacePlan(3)).toEqual({ messages: 3, seconds: 3, digest: false });
    expect(pacePlan(40)).toEqual({ messages: 1, seconds: 1, digest: true });
  });
  it("has no send path and no network call", () => {
    const src = readFileSync(new URL("./slack-alerts.ts", import.meta.url), "utf8");
    for (const api of ["fetch(", "XMLHttpRequest", "WebSocket", "import(", "chat.postMessage(", "token:"]) expect(src.includes(api)).toBe(false);
  });
});
