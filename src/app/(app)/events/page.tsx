import type { Metadata } from "next";
import Link from "next/link";
import { CalendarHeart, MapPin, Plus } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getPeople } from "@/lib/data";
import { getAttributionCounts, getEvents, getPartners } from "@/lib/ops";
import { EVENT_FORMATS, EVENT_STATUS } from "@/lib/ops-labels";
import { dateTime } from "@/lib/format";
import { Card, CardHeader, Empty, Field, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PersonOptions } from "@/components/crm-bits";
import { DealCount, LabelBadge, Options } from "@/components/ops-bits";
import { createEvent } from "../ops-actions";

export const metadata: Metadata = { title: "Events" };

const COLUMNS = ["idea", "planning", "go", "done"] as const;

export default async function EventsPage() {
  const me = await requireMember();
  const [events, people, partners, counts] = await Promise.all([getEvents(), getPeople(), getPartners(), getAttributionCounts()]);
  const who = (id: string | null) => people.find((p) => p.id === id)?.name ?? "—";
  const cancelled = events.filter((e) => e.status === "cancelled");

  return (
    <>
      <PageHeader
        icon={<CalendarHeart />}
        title="Events"
        subtitle="Private dinners, masterminds and in-person workshops, from idea to debrief. An event can only get the go once a founder approves its budget and the date is set."
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
          {COLUMNS.map((s) => {
            const list = events.filter((e) => e.status === s).sort((a, b) => (a.starts_at ?? "9").localeCompare(b.starts_at ?? "9"));
            return (
              <section key={s} aria-label={EVENT_STATUS[s].label} className="flex flex-col gap-3">
                <div className="flex items-center justify-between px-1">
                  <span className="text-sm font-bold text-ink">{EVENT_STATUS[s].label}</span>
                  <span className="tabular text-xs text-faint">{list.length}</span>
                </div>
                <p className="px-1 text-xs text-muted">{EVENT_STATUS[s].hint}</p>
                {list.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-xs text-faint">None</div>
                ) : (
                  list.map((e) => {
                    const cnt = counts.event[e.id];
                    return (
                      <Link
                        key={e.id}
                        href={`/events/${e.id}`}
                        className="block rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[var(--shadow-pop)]"
                      >
                        <div className="eyebrow text-faint">{EVENT_FORMATS[e.format as keyof typeof EVENT_FORMATS] ?? e.format}</div>
                        <div className="mt-1 text-[14px] font-bold text-ink">{e.name}</div>
                        <div className="mt-1 text-xs text-muted">{e.starts_at ? dateTime(e.starts_at) : "Date not set"}</div>
                        {(e.venue || e.city) && <div className="mt-0.5 flex items-center gap-1 text-xs text-muted"><MapPin size={11} />{[e.venue, e.city].filter(Boolean).join(", ")}</div>}
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                          <span>Owner {who(e.owner_person_id)}</span>
                          {e.partner_id && <span>with {partners.find((p) => p.id === e.partner_id)?.name}</span>}
                          {(cnt?.deals ?? 0) > 0 && <DealCount n={cnt.deals} won={cnt.won} />}
                        </div>
                      </Link>
                    );
                  })
                )}
              </section>
            );
          })}
        </div>
        <div className="space-y-6">
          {me.is_founder ? (
            <Card>
              <CardHeader title="New event" icon={<Plus size={16} />} tile="pink" subtitle="Starts as an idea. Add the budget and date on its page." />
              <ActionForm action={createEvent} className="space-y-3 border-t border-line px-6 py-4">
                <Field label="Name" htmlFor="e-name"><input id="e-name" name="name" required maxLength={200} className={inputClass} placeholder="e.g. Toronto top-producer dinner" /></Field>
                <Field label="Format" htmlFor="e-fmt"><select id="e-fmt" name="format" className={inputClass}><Options map={EVENT_FORMATS} /></select></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Date" htmlFor="e-date" hint="Optional for now."><input id="e-date" name="date" type="date" className={inputClass} /></Field>
                  <Field label="Time (Toronto)" htmlFor="e-time"><input id="e-time" name="time" type="time" defaultValue="18:30" className={inputClass} /></Field>
                </div>
                <Field label="City" htmlFor="e-city"><input id="e-city" name="city" maxLength={120} className={inputClass} /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Owner" htmlFor="e-owner"><select id="e-owner" name="owner_person_id" defaultValue={me.person_id} className={inputClass}><PersonOptions people={people} /></select></Field>
                  <Field label="Host" htmlFor="e-host"><select id="e-host" name="host_person_id" defaultValue={me.person_id} className={inputClass}><PersonOptions people={people} /></select></Field>
                </div>
                <Field label="Why we're doing it" htmlFor="e-purpose"><textarea id="e-purpose" name="purpose" rows={2} maxLength={8000} className={inputClass} /></Field>
                <SubmitButton>Create event</SubmitButton>
              </ActionForm>
            </Card>
          ) : (
            <Notice tone="accent" title="Founders create events">If you own or host one, you can plan it from its page.</Notice>
          )}
          {cancelled.length > 0 && (
            <Card>
              <CardHeader title="Cancelled" />
              <ul className="divide-y divide-line border-t border-line">
                {cancelled.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 px-6 py-2.5 text-sm">
                    <Link href={`/events/${e.id}`} className="hover:text-accent">{e.name}</Link>
                    <LabelBadge map={EVENT_STATUS} value={e.status} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {events.length === 0 && <Empty title="No events yet" />}
        </div>
      </div>
    </>
  );
}
