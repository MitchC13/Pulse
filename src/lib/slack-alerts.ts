// Slack alerts: opt-in configuration and an offline preview. Not connected, and sending is off.
//
// Nothing here talks to Slack. There is no token, no default channel, and no send function: the
// most this file does is say what an alert *would* say and why it can't be sent. Alerts carry safe
// data only (the brief: "no sensitive financial payload"): the kind of event, the business, and a link
// back into PULSE. Never amounts, emails, phone numbers, notes, customer or task names, or free text.
//
// Planned access (not granted), per Slack's chat.postMessage reference
// (docs.slack.dev/reference/methods/chat.postMessage/):
// - Scope chat:write only. Not chat:write.public: the app posts only in a channel it has been added to.
// - One channel a founder chooses and adds the app to (a private channel needs the app as a member).
// - About one message per second per channel, plus workspace-wide limits: alerts are paced and, when
//   many arrive at once, grouped into one digest.
// - A founder's standing approval to send, recorded before anything goes out, bound to the exact
//   channel, event list and payload policy; any change, or a revocation, voids it.
// - Links only to PULSE's own verified web address (PULSE_ORIGIN), never to one a caller passes in.

export const SLACK_PROPOSED_SCOPES = ["chat:write"] as const;
export const SLACK_REFUSED_SCOPES = ["chat:write.public", "chat:write.customize", "channels:join", "users:read.email"] as const;
/** Off in code. Turning it on needs the prerequisites below and a code change that's reviewed. */
export const SLACK_SENDING_ENABLED = false;
export const SLACK_MESSAGES_PER_SECOND = 1;

/** The events an alert can be about: a targeted subset of PULSE's in-app notifications. */
export const SLACK_EVENTS = {
  task_blocked: { label: "A task is blocked", record: "task" },
  approval_requested: { label: "An approval is waiting", record: "approval" },
  payment_to_confirm: { label: "A payment is waiting for a founder to confirm", record: "payment" },
  deal_won: { label: "A deal was won", record: "deal" },
  onboarding_started: { label: "A client's onboarding started", record: "client" },
} as const;
export type SlackEvent = keyof typeof SLACK_EVENTS;

export type SlackConfig = {
  /** Off until a founder turns it on (and sending is enabled in code). */
  enabled: boolean;
  /** Slack channel id (C… or G…). No default: null until a founder picks one. */
  channelId: string | null;
  /** Which events to alert on. None by default. */
  events: SlackEvent[];
  /** A founder confirmed the app has been added to that channel. */
  appInChannel: boolean;
  /** A founder's standing approval to send, for exactly this channel, these events and this payload policy. */
  standingApproval: StandingApproval | null;
};

/**
 * A HYPOTHETICAL approval, for the local preview only. An object like this proves nothing about who
 * approved: anyone can construct one. Before any sender exists, a real approval must be recorded on the
 * server by a signed-in founder with the right access, bound to this scope, revocable, and read back
 * from trusted storage at the moment of sending. Nothing a browser or caller supplies can enable sending.
 *
 * What a standing approval covers. It counts only while the channel (and so the audience), the event
 * list and the payload policy are exactly what was approved, and it hasn't been revoked. Any change
 * needs a new approval.
 */
export type StandingApproval = { by: string; at: string; channelId: string; events: SlackEvent[]; payloadPolicy: string; revokedAt: string | null };

/** Bump when what an alert may contain changes; earlier approvals then stop counting. */
export const SLACK_PAYLOAD_POLICY = "kind+business+pulse-link/v1";

/**
 * Where alert links point. Null until PULSE's real web address is verified: links stay relative and
 * nothing can be sent. Never taken from a caller, so an alert can't point somewhere else.
 */
export const PULSE_ORIGIN: string | null = null;

/** Whether a (hypothetical, preview-only) approval matches the configuration. Never an authorization check. */
export function approvalCovers(c: SlackConfig): { ok: boolean; reason: string | null } {
  const a = c.standingApproval;
  if (!a) return { ok: false, reason: "No founder has given standing approval to send." };
  if (a.revokedAt) return { ok: false, reason: "The standing approval was revoked." };
  if (a.channelId !== c.channelId) return { ok: false, reason: "The channel changed since the approval; approve again." };
  const want = [...new Set(c.events)].sort().join(",");
  if ([...new Set(a.events)].sort().join(",") !== want) return { ok: false, reason: "The events changed since the approval; approve again." };
  if (a.payloadPolicy !== SLACK_PAYLOAD_POLICY) return { ok: false, reason: "What alerts contain changed since the approval; approve again." };
  return { ok: true, reason: null };
}

export const DEFAULT_SLACK_CONFIG: Readonly<SlackConfig> = Object.freeze({ enabled: false, channelId: null, events: [], appInChannel: false, standingApproval: null });

export type ConfigProblem = { field: keyof SlackConfig; message: string };

const CHANNEL_ID = /^[CG][A-Z0-9]{8,12}$/;

/** What's wrong with a configuration. Names like "#general" are refused: only an explicit channel id. */
export function checkConfig(c: SlackConfig): ConfigProblem[] {
  const out: ConfigProblem[] = [];
  if (c.channelId !== null && !CHANNEL_ID.test(c.channelId)) out.push({ field: "channelId", message: "Use the channel's id (starts with C or G), not its name." });
  const unknown = c.events.filter((e) => !Object.prototype.hasOwnProperty.call(SLACK_EVENTS, e));
  if (unknown.length) out.push({ field: "events", message: `Unknown events: ${unknown.join(", ")}.` });
  if (new Set(c.events).size !== c.events.length) out.push({ field: "events", message: "An event is listed twice." });
  return out;
}

/** Why an alert can't be sent right now. Always at least one reason while sending is off in code. */
export function sendBlockers(c: SlackConfig): string[] {
  const out: string[] = [];
  if (!SLACK_SENDING_ENABLED) out.push("Sending to Slack is switched off in PULSE.");
  out.push("No approval is recorded on PULSE's server; an approval shown in a preview proves nothing.");
  out.push("No Slack app or token has been set up for PULSE.");
  if (!c.enabled) out.push("Alerts aren't turned on.");
  if (!c.channelId) out.push("No channel has been chosen.");
  if (c.channelId && !c.appInChannel) out.push("The app hasn't been confirmed as added to that channel.");
  if (c.events.length === 0) out.push("No events are chosen.");
  const approval = approvalCovers(c);
  if (!approval.ok) out.push(approval.reason!);
  if (!PULSE_ORIGIN) out.push("PULSE's web address isn't verified, so alert links can't be made.");
  for (const p of checkConfig(c)) out.push(p.message);
  return out;
}

/** The only parts of an event an alert may use. Anything else passed in is ignored. */
export type AlertInput = { kind: SlackEvent; business: string | null; recordId: string; [other: string]: unknown };

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_BUSINESS = /^[A-Z]{2,8}$/;

/**
 * What an alert would say. Built only from the event kind, a business code and a PULSE link; every
 * other field on the input (amounts, names, emails, notes) is dropped. Returns null for an event the
 * configuration doesn't include.
 */
export function previewAlert(c: SlackConfig, e: AlertInput): { text: string; link: string } | null {
  if (!c.events.includes(e.kind) || !Object.prototype.hasOwnProperty.call(SLACK_EVENTS, e.kind)) return null;
  const meta = SLACK_EVENTS[e.kind];
  const id = SAFE_ID.test(e.recordId) ? e.recordId : "unknown";
  const link = `${PULSE_ORIGIN ?? ""}/go/${meta.record}/${id}`;
  const business = e.business && SAFE_BUSINESS.test(e.business) ? ` (${e.business})` : "";
  return { text: `${meta.label}${business}. Open PULSE to see it: ${link}`, link };
}

/**
 * How alerts would be paced: at most one message per second in the channel; when more than `burst`
 * arrive together, one digest message replaces them.
 */
export function pacePlan(count: number, burst = 5): { messages: number; seconds: number; digest: boolean } {
  const n = Math.max(0, Math.floor(count));
  if (n > burst) return { messages: 1, seconds: 1, digest: true };
  return { messages: n, seconds: Math.ceil(n / SLACK_MESSAGES_PER_SECOND), digest: false };
}
