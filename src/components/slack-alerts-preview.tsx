"use client";
import { useState } from "react";
import { Badge, Field, Notice, inputClass } from "./ui";
import { DEFAULT_SLACK_CONFIG, SLACK_EVENTS, checkConfig, previewAlert, sendBlockers, type SlackConfig, type SlackEvent } from "@/lib/slack-alerts";

// A synthetic event for each kind. The extra fields show what an alert leaves out.
const SAMPLE = { business: "DEMO", recordId: "SYN_123", amount: 997, email: "someone@example.test", note: "made-up note text" };

/**
 * Opt-in Slack alert settings, previewed offline. Nothing is saved (this page keeps the choices only
 * while it's open), nothing is sent, and there is no Send button.
 */
export function SlackAlertsPreview() {
  const [c, setC] = useState<SlackConfig>({ ...DEFAULT_SLACK_CONFIG, events: [] });
  const problems = checkConfig(c);
  const blockers = sendBlockers(c);
  const toggle = (e: SlackEvent) => setC((p) => ({ ...p, events: p.events.includes(e) ? p.events.filter((x) => x !== e) : [...p.events, e] }));

  return (
    <div className="space-y-6">
      <Notice tone="plan" title="Preview only: nothing is saved or sent">
        These choices stay on this page and are gone when you leave it. PULSE has no Slack app or token, sends nothing, and has no default channel. Nothing chosen here is an approval to send: a real one would have to be recorded on PULSE&apos;s server by a signed-in founder, for one exact channel and set of events, and could be revoked.
      </Notice>
      <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">Choose what would be sent, and where</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Channel id" htmlFor="sl-ch" hint="The channel's id (starts with C or G), once the app has been added to it. No default.">
            <input id="sl-ch" className={inputClass} maxLength={20} value={c.channelId ?? ""} onChange={(e) => setC((p) => ({ ...p, channelId: e.target.value.trim() || null }))} />
          </Field>
          <fieldset>
            <legend className="text-sm font-semibold text-text">Events (none by default)</legend>
            <div className="mt-2 space-y-1.5">
              {(Object.keys(SLACK_EVENTS) as SlackEvent[]).map((e) => (
                <label key={e} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={c.events.includes(e)} onChange={() => toggle(e)} />
                  {SLACK_EVENTS[e].label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
        {problems.length > 0 && <ul className="mt-3 space-y-0.5 text-xs text-danger">{problems.map((p, i) => <li key={i}>{p.message}</li>)}</ul>}
      </section>

      <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-card)]">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[17px] font-bold tracking-[-0.02em] text-ink">What an alert would say</h2>
          <Badge tone="warn">SYNTHETIC</Badge>
        </div>
        <p className="mt-0.5 text-[13px] text-muted">Only the kind of event, the business and a link into PULSE. Never amounts, names, emails, phone numbers or notes.</p>
        {c.events.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Choose an event to see its preview.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {c.events.map((e) => (
              <li key={e} className="rounded-xl border border-line bg-canvas p-3 font-mono text-[12px] text-text">{previewAlert(c, { kind: e, ...SAMPLE })?.text}</li>
            ))}
          </ul>
        )}
      </section>

      <Notice tone="warn" title="Why nothing can be sent">
        <ul className="list-disc space-y-0.5 pl-4">{blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>
      </Notice>
    </div>
  );
}
