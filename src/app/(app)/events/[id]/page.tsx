import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarHeart, CheckCircle2, Circle, ClipboardList, NotebookPen, Store, UsersRound } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getCrm } from "@/lib/crm";
import { getPeople, getWorkGraph } from "@/lib/data";
import { getBudgets, getPartners, type PulseEvent, type Rsvp, type Vendor } from "@/lib/ops";
import { EVENT_FORMATS, EVENT_STATUS, FOLLOWUP_CONSENT, RSVP_STATUS, VENDOR_STATUS, budgetInForce } from "@/lib/ops-labels";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime, todayISO, utcToZonedInput } from "@/lib/format";
import { Card, CardHeader, Empty, Field, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { KeyValue, PersonOptions, money } from "@/components/crm-bits";
import { BudgetPanel, CreditedDeals, LabelBadge, LinkedTasks, Options, hidden, n } from "@/components/ops-bits";
import {
  addRsvp, addVendor, deleteRsvp, deleteVendor, runEventChecklist, runEventFollowups, updateEvent, updateEventNotes, updateRsvp, updateVendor,
} from "../../ops-actions";

export const metadata: Metadata = { title: "Event" };

export default async function EventPage({ params }: PageProps<"/events/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const me = await requireMember();
  const supabase = await supabaseServer();
  const { data } = await supabase.from("pulse_events").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const e = data as PulseEvent;
  const [people, graph, crm, partners, budgets, rsvpRes, vendorRes] = await Promise.all([
    getPeople(), getWorkGraph(), getCrm(), getPartners(), getBudgets("event"),
    supabase.from("pulse_event_rsvps").select("*").eq("event_id", id).order("guest_name"),
    supabase.from("pulse_event_vendors").select("*").eq("event_id", id).order("name"),
  ]);
  const rsvps = (rsvpRes.data ?? []) as Rsvp[];
  const vendors = (vendorRes.data ?? []) as Vendor[];
  const runs = me.is_founder || e.owner_person_id === me.person_id || e.host_person_id === me.person_id;
  const rows = budgets.filter((b) => b.entity_id === id);
  const today = todayISO();
  const budget = budgetInForce(rows, today);
  const tasks = graph.tasks.filter((t) => t.event_id === id);
  const checklistRun = tasks.some((t) => t.step_kind?.startsWith("event:"));
  const deals = crm.opportunities.filter((o) => o.event_id === id);
  const started = !!e.starts_at && e.starts_at <= new Date().toISOString();
  const who = (pid: string | null) => people.find((x) => x.id === pid)?.name ?? "—";
  const local = utcToZonedInput(e.starts_at);
  const localEnd = utcToZonedInput(e.ends_at);
  const yes = rsvps.filter((r) => r.status === "yes" || r.status === "attended");
  const heads = yes.reduce((a, r) => a + 1 + r.plus_ones, 0);
  const attended = rsvps.filter((r) => r.status === "attended");
  const vendorTotal = (c: string) => vendors.filter((v) => v.currency === c && v.quote_amount != null && v.status !== "cancelled").reduce((a, v) => a + (v.quote_amount ?? 0), 0);
  const goChecks = [
    { ok: !!e.starts_at, label: "Date and time set" },
    { ok: !!budget.current || !!budget.upcoming, label: "Budget approved by a founder" },
    { ok: me.is_founder, label: "A founder gives the go" },
  ];

  return (
    <>
      <Link href="/events" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent"><ArrowLeft size={14} /> Events</Link>
      <PageHeader
        icon={<CalendarHeart />}
        title={e.name}
        subtitle={`${EVENT_FORMATS[e.format as keyof typeof EVENT_FORMATS] ?? e.format} · ${e.starts_at ? dateTime(e.starts_at) : "date not set"}${e.city ? ` · ${e.city}` : ""} · owner ${who(e.owner_person_id)}, host ${who(e.host_person_id)}`}
        actions={<LabelBadge map={EVENT_STATUS} value={e.status} />}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Brief" subtitle="Why we're doing it, who it's for, and the logistics." />
            <div className="border-t border-line px-6 py-4">
              <KeyValue
                items={[
                  { label: "Purpose", value: e.purpose ?? "—" },
                  { label: "Audience", value: e.audience ?? "—" },
                  { label: "Where", value: [e.venue, e.city].filter(Boolean).join(", ") || "—" },
                  { label: "When", value: e.starts_at ? `${dateTime(e.starts_at)}${e.ends_at ? ` – ${dateTime(e.ends_at).split(",").pop()}` : ""}` : "Not set" },
                  { label: "Capacity", value: n(e.capacity) },
                  { label: "RSVP target", value: e.rsvp_target == null ? "—" : `${e.rsvp_target} (${heads} confirmed incl. guests)` },
                  { label: "Partner", value: e.partner_id ? <Link href={`/partners/${e.partner_id}`} className="text-accent hover:underline">{partners.find((p) => p.id === e.partner_id)?.name ?? "Partner"}</Link> : "—" },
                  { label: "Go given", value: e.go_decided_at ? `${who(e.go_decided_by)}, ${dateTime(e.go_decided_at)}` : "Not yet" },
                ]}
              />
            </div>
            {runs && (
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">Edit brief and status</summary>
                <ActionForm action={updateEvent} className="mt-3 space-y-3">
                  {hidden("id", id)}
                  <Field label="Name" htmlFor="ev-name"><input id="ev-name" name="name" defaultValue={e.name} required maxLength={200} className={inputClass} /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Format" htmlFor="ev-fmt"><select id="ev-fmt" name="format" defaultValue={e.format} className={inputClass}><Options map={EVENT_FORMATS} /></select></Field>
                    <Field label="Status" htmlFor="ev-status" hint="Go: founders only, with a date and approved budget.">
                      <select id="ev-status" name="status" defaultValue={e.status} className={inputClass}><Options map={EVENT_STATUS} /></select>
                    </Field>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <Field label="Date" htmlFor="ev-date"><input id="ev-date" name="date" type="date" defaultValue={local.slice(0, 10)} className={inputClass} /></Field>
                    <Field label="Starts" htmlFor="ev-time"><input id="ev-time" name="time" type="time" defaultValue={local.slice(11, 16)} className={inputClass} /></Field>
                    <Field label="Ends" htmlFor="ev-end"><input id="ev-end" name="end_time" type="time" defaultValue={localEnd.slice(11, 16)} className={inputClass} /></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Venue" htmlFor="ev-venue"><input id="ev-venue" name="venue" defaultValue={e.venue ?? ""} maxLength={300} className={inputClass} /></Field>
                    <Field label="City" htmlFor="ev-city"><input id="ev-city" name="city" defaultValue={e.city ?? ""} maxLength={120} className={inputClass} /></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Capacity" htmlFor="ev-cap"><input id="ev-cap" name="capacity" inputMode="numeric" defaultValue={e.capacity ?? ""} className={inputClass} /></Field>
                    <Field label="RSVP target" htmlFor="ev-tgt"><input id="ev-tgt" name="rsvp_target" inputMode="numeric" defaultValue={e.rsvp_target ?? ""} className={inputClass} /></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {me.is_founder && <Field label="Owner" htmlFor="ev-owner"><select id="ev-owner" name="owner_person_id" defaultValue={e.owner_person_id ?? ""} className={inputClass}><PersonOptions people={people} /></select></Field>}
                    <Field label="Host" htmlFor="ev-host"><select id="ev-host" name="host_person_id" defaultValue={e.host_person_id ?? ""} className={inputClass}><PersonOptions people={people} /></select></Field>
                  </div>
                  <Field label="Partner" htmlFor="ev-partner"><select id="ev-partner" name="partner_id" defaultValue={e.partner_id ?? ""} className={inputClass}><option value="">None</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
                  <Field label="Purpose" htmlFor="ev-purpose"><textarea id="ev-purpose" name="purpose" rows={2} defaultValue={e.purpose ?? ""} className={inputClass} /></Field>
                  <Field label="Audience" htmlFor="ev-aud"><textarea id="ev-aud" name="audience" rows={2} defaultValue={e.audience ?? ""} className={inputClass} /></Field>
                  <SubmitButton size="sm">Save</SubmitButton>
                </ActionForm>
              </details>
            )}
          </Card>

          {runs ? (
            <Card>
              <CardHeader
                title="Guest list"
                icon={<UsersRound size={16} />}
                tile="blue"
                subtitle={`${rsvps.length} invited · ${yes.length} yes (${heads} with guests) · ${attended.length} attended. Follow-ups only go to guests who said it's OK.`}
              />
              {rsvps.length === 0 ? (
                <Empty title="No guests yet" />
              ) : (
                <ul className="divide-y divide-line border-t border-line">
                  {rsvps.map((r) => (
                    <li key={r.id} className="px-6 py-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1 font-medium text-text">
                          {r.guest_name}{r.plus_ones > 0 && <span className="text-muted"> +{r.plus_ones}</span>}
                          <span className="block text-xs font-normal text-muted">{[r.company, r.guest_email].filter(Boolean).join(" · ") || "No contact details"}{r.contact_id && " · customer"}</span>
                        </span>
                        <LabelBadge map={RSVP_STATUS} value={r.status} />
                        <LabelBadge map={FOLLOWUP_CONSENT} value={r.consent_followup} />
                      </div>
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs font-semibold text-accent">Edit</summary>
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <ActionForm action={updateRsvp} className="flex-1 space-y-3">
                            {hidden("id", r.id)}
                            <div className="grid gap-3 sm:grid-cols-3">
                              <Field label="Name" htmlFor={`r-n-${r.id}`}><input id={`r-n-${r.id}`} name="guest_name" defaultValue={r.guest_name} required className={inputClass} /></Field>
                              <Field label="Email" htmlFor={`r-e-${r.id}`}><input id={`r-e-${r.id}`} name="guest_email" type="email" defaultValue={r.guest_email ?? ""} className={inputClass} /></Field>
                              <Field label="Company" htmlFor={`r-c-${r.id}`}><input id={`r-c-${r.id}`} name="company" defaultValue={r.company ?? ""} className={inputClass} /></Field>
                            </div>
                            <div className="grid gap-3 sm:grid-cols-3">
                              <Field label="RSVP" htmlFor={`r-s-${r.id}`} hint={started ? undefined : "Attended opens once it starts."}><select id={`r-s-${r.id}`} name="status" defaultValue={r.status} className={inputClass}><Options map={RSVP_STATUS} /></select></Field>
                              <Field label="Follow-up consent" htmlFor={`r-f-${r.id}`}><select id={`r-f-${r.id}`} name="consent_followup" defaultValue={r.consent_followup} className={inputClass}><Options map={FOLLOWUP_CONSENT} /></select></Field>
                              <Field label="Plus-ones" htmlFor={`r-p-${r.id}`}><input id={`r-p-${r.id}`} name="plus_ones" inputMode="numeric" defaultValue={r.plus_ones} className={inputClass} /></Field>
                            </div>
                            <Field label="Note" htmlFor={`r-no-${r.id}`}><input id={`r-no-${r.id}`} name="note" defaultValue={r.note ?? ""} maxLength={1000} className={inputClass} /></Field>
                            <SubmitButton size="sm">Save</SubmitButton>
                          </ActionForm>
                          <ActionForm action={deleteRsvp} className="space-y-0">
                            {hidden("id", r.id)}
                            <SubmitButton size="sm" variant="ghost">Remove guest</SubmitButton>
                          </ActionForm>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">+ Add a guest</summary>
                <ActionForm action={addRsvp} resetOnSuccess className="mt-3 space-y-3">
                  {hidden("event_id", id)}
                  <Field label="From customers (optional)" htmlFor="ar-contact" hint="Fills the name and email from the customer record.">
                    <select id="ar-contact" name="contact_id" className={inputClass} defaultValue="">
                      <option value="">Type a new guest below</option>
                      {crm.contacts.map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.email ? ` · ${c.email}` : ""}</option>)}
                    </select>
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Name" htmlFor="ar-name"><input id="ar-name" name="guest_name" maxLength={200} className={inputClass} /></Field>
                    <Field label="Email" htmlFor="ar-email"><input id="ar-email" name="guest_email" type="email" className={inputClass} /></Field>
                    <Field label="Company" htmlFor="ar-co"><input id="ar-co" name="company" maxLength={200} className={inputClass} /></Field>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="RSVP" htmlFor="ar-status"><select id="ar-status" name="status" className={inputClass}><Options map={RSVP_STATUS} /></select></Field>
                    <Field label="OK to follow up?" htmlFor="ar-consent" hint="Ask them. Unknown means no follow-up task."><select id="ar-consent" name="consent_followup" className={inputClass}><Options map={FOLLOWUP_CONSENT} /></select></Field>
                  </div>
                  <SubmitButton size="sm">Add guest</SubmitButton>
                </ActionForm>
              </details>
            </Card>
          ) : (
            <Notice tone="accent" title="Guest list is private">Founders, the event&apos;s owner and its host see the guest list and vendors.</Notice>
          )}

          {runs && (
            <Card>
              <CardHeader
                title="Vendors"
                icon={<Store size={16} />}
                tile="orange"
                subtitle={vendors.length ? `Quotes: ${["USD", "CAD"].filter((c) => vendorTotal(c) > 0).map((c) => money(vendorTotal(c), c)).join(" + ") || "none entered"} (cancelled excluded). Booking and paying happen outside PULSE.` : "Venue, catering, AV, printing. Booking and paying happen outside PULSE."}
              />
              {vendors.length > 0 && (
                <ul className="divide-y divide-line border-t border-line">
                  {vendors.map((v) => (
                    <li key={v.id} className="px-6 py-2.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1 font-medium text-text">{v.name}<span className="block text-xs font-normal text-muted">{[v.service, v.contact].filter(Boolean).join(" · ")}</span></span>
                        <span className="tabular text-sm">{v.quote_amount == null ? <span className="text-faint">No quote</span> : money(v.quote_amount, v.currency)}</span>
                        <LabelBadge map={VENDOR_STATUS} value={v.status} />
                      </div>
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs font-semibold text-accent">Edit</summary>
                        <div className="mt-2 flex flex-wrap items-end gap-2">
                          <ActionForm action={updateVendor} className="flex-1 space-y-3">
                            {hidden("id", v.id)}
                            <VendorFields v={v} />
                            <SubmitButton size="sm">Save</SubmitButton>
                          </ActionForm>
                          <ActionForm action={deleteVendor} className="space-y-0">
                            {hidden("id", v.id)}
                            <SubmitButton size="sm" variant="ghost">Remove</SubmitButton>
                          </ActionForm>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">+ Add a vendor</summary>
                <ActionForm action={addVendor} resetOnSuccess className="mt-3 space-y-3">
                  {hidden("event_id", id)}
                  <VendorFields />
                  <SubmitButton size="sm">Add vendor</SubmitButton>
                </ActionForm>
              </details>
            </Card>
          )}

          <Card>
            <CardHeader title="Notes" icon={<NotebookPen size={16} />} tile="violet" subtitle="Speaker brief before; debrief and guest feedback after." />
            <ActionForm action={updateEventNotes} className="space-y-3 border-t border-line px-6 py-4">
              {hidden("id", id)}
              <Field label="Speaker brief" htmlFor="en-brief"><textarea id="en-brief" name="speaker_brief" rows={3} defaultValue={e.speaker_brief ?? ""} disabled={!runs} className={inputClass} placeholder="Talking points, run of show, who speaks when" /></Field>
              <Field label="Debrief" htmlFor="en-debrief" hint="What worked, what didn't, what we'd change."><textarea id="en-debrief" name="debrief" rows={3} defaultValue={e.debrief ?? ""} disabled={!runs} className={inputClass} /></Field>
              <Field label="Guest feedback" htmlFor="en-fb"><textarea id="en-fb" name="feedback" rows={3} defaultValue={e.feedback ?? ""} disabled={!runs} className={inputClass} /></Field>
              {runs && <SubmitButton size="sm">Save notes</SubmitButton>}
            </ActionForm>
          </Card>

          <CreditedDeals deals={deals} href={`/sales?event=${id}`} what="event" />
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Ready for go?" />
            <ul className="space-y-2 border-t border-line px-6 py-4 text-sm">
              {goChecks.map((c) => (
                <li key={c.label} className="flex items-center gap-2">
                  {c.ok ? <CheckCircle2 size={16} className="text-good" /> : <Circle size={16} className="text-faint" />}
                  <span className={c.ok ? "text-text" : "text-muted"}>{c.label}</span>
                </li>
              ))}
            </ul>
          </Card>
          {runs ? (
            <BudgetPanel entityType="event" entityId={id} rows={rows} currency={(budget.current?.currency as "USD" | "CAD" | undefined) ?? "CAD"} canPropose={runs} periodChoice={false} currencyChoice />
          ) : null}
          <Card>
            <CardHeader title="Checklist and follow-ups" icon={<ClipboardList size={16} />} tile="green" />
            <div className="space-y-3 border-t border-line px-6 py-4 text-sm">
              <p className="text-muted">The planning checklist makes 12 tasks dated back from the event (venue, invites, reminders, debrief). It needs a date and runs once.</p>
              {runs && !checklistRun && (
                <ActionForm action={runEventChecklist} className="space-y-2">
                  {hidden("id", id)}
                  <SubmitButton size="sm" disabled={!e.starts_at} title={e.starts_at ? undefined : "Set the date first"}>Create checklist tasks</SubmitButton>
                </ActionForm>
              )}
              {checklistRun && <p className="text-xs text-good">Checklist created.</p>}
              <p className="text-muted">After the event: one follow-up task per guest who attended and agreed to be contacted.</p>
              {runs && (
                <ActionForm action={runEventFollowups} className="space-y-2">
                  {hidden("id", id)}
                  <SubmitButton size="sm" variant="secondary" disabled={!started} title={started ? undefined : "Available once the event has started"}>Create follow-up tasks</SubmitButton>
                </ActionForm>
              )}
            </div>
          </Card>
          <LinkedTasks tasks={tasks} linkType="event" linkId={id} people={people} canAssign={me.is_founder} meId={me.person_id} businessId={e.business_id} />
        </div>
      </div>
    </>
  );
}

function VendorFields({ v }: { v?: Vendor }) {
  const k = v?.id ?? "new";
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Vendor" htmlFor={`v-n-${k}`}><input id={`v-n-${k}`} name="name" defaultValue={v?.name ?? ""} required maxLength={200} className={inputClass} /></Field>
        <Field label="Service" htmlFor={`v-s-${k}`}><input id={`v-s-${k}`} name="service" defaultValue={v?.service ?? ""} maxLength={200} className={inputClass} placeholder="Venue, catering…" /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Quote" htmlFor={`v-q-${k}`}><input id={`v-q-${k}`} name="quote_amount" inputMode="decimal" defaultValue={v?.quote_amount ?? ""} className={inputClass} /></Field>
        <Field label="Currency" htmlFor={`v-c-${k}`}><select id={`v-c-${k}`} name="currency" defaultValue={v?.currency ?? "CAD"} className={inputClass}><option>CAD</option><option>USD</option></select></Field>
        <Field label="Status" htmlFor={`v-st-${k}`}><select id={`v-st-${k}`} name="status" defaultValue={v?.status ?? "considering"} className={inputClass}><Options map={VENDOR_STATUS} /></select></Field>
      </div>
      <Field label="Contact" htmlFor={`v-ct-${k}`}><input id={`v-ct-${k}`} name="contact" defaultValue={v?.contact ?? ""} maxLength={300} className={inputClass} /></Field>
    </>
  );
}
