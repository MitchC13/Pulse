import type { Metadata } from "next";
import { getAttributionOptions } from "@/lib/ops";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BriefcaseBusiness, CalendarClock, Check, HandCoins, Trophy, X } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getOpportunityDetail } from "@/lib/crm";
import { getWorkGraph } from "@/lib/data";
import { PAYMENT_METHODS, PIPELINES, SOURCES, STAGE, STAGES, keysOf } from "@/lib/crm-labels";
import { dateTime, shortDate, todayISO, utcToZonedInput } from "@/lib/format";
import { Badge, ButtonLink, Card, CardHeader, Empty, Field, Notice, PageHeader, cn, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DealFields } from "@/components/deal-fields";
import { EngagementBadge, PaymentBadge, StageBadge, money } from "@/components/crm-bits";
import { ProgressBar, TaskList, byUrgency } from "@/components/task-bits";
import { markWon, moveDealStage, recordPayment, updateOpportunity } from "../../crm-actions";

export const metadata: Metadata = { title: "Deal" };

const FLOW = STAGES.filter((s) => s.id !== "lost");

export default async function DealPage({ params, searchParams }: PageProps<"/sales/[id]">) {
  const me = await requireMember();
  const { id } = await params;
  const justWon = (await searchParams).won === "1";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [d, graph, attribution] = await Promise.all([getOpportunityDetail(id), getWorkGraph(), getAttributionOptions()]);
  if (!d) notFound();
  const o = d.opportunity;
  const canEdit = me.is_founder || o.owner_person_id === me.person_id;
  const open = o.stage !== "won" && o.stage !== "lost";
  const offer = d.offerById.get(o.offer_id);
  const catalog = offer?.current?.price_usd ?? offer?.latest?.price_usd ?? null;
  const tasks = d.engagement ? graph.tasks.filter((t) => t.engagement_id === d.engagement!.id).sort(byUrgency) : [];
  const req = tasks.filter((t) => t.required && t.state !== "cancelled");
  const reqDone = req.filter((t) => t.state === "done").length;
  const stageIndex = FLOW.findIndex((s) => s.id === o.stage);
  const hidden = (name: string, value: string | number) => <input type="hidden" name={name} value={value} />;
  const base = (
    <>
      {hidden("id", o.id)}
      {hidden("version", o.version)}
    </>
  );

  return (
    <>
      <div className="mb-3 text-xs text-faint">
        <Link href="/sales" className="hover:text-accent">Sales</Link> /{" "}
        {d.account ? <Link href={`/customers/${d.account.id}`} className="hover:text-accent">{d.account.name}</Link> : "Customer"} / {o.key}
      </div>
      <PageHeader
        icon={<BriefcaseBusiness />}
        eyebrow={`${o.key} · ${PIPELINES[o.pipeline]}`}
        title={d.account?.name ?? "Deal"}
        period={false}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StageBadge stage={o.stage} />
            <span className="text-[13px]">{o.offerName}</span>
            <span className="text-[13px] text-faint">·</span>
            <span className="text-[13px]">Owner: {o.owner?.name ?? "Unassigned"}</span>
            {o.no_shows > 0 && <Badge tone="warn">{o.no_shows} no-show{o.no_shows > 1 ? "s" : ""}</Badge>}
          </span>
        }
      />

      {justWon && o.stage === "won" && (
        <div className="mb-4">
          <Notice tone="good" title="Won. Nice work.">
            {d.account?.name ?? "The customer"} is now a customer and {tasks.length} onboarding task{tasks.length === 1 ? " was" : "s were"} created and assigned. Record the payment below when it arrives; a founder confirms it.
          </Notice>
        </div>
      )}

      {/* Stage track */}
      <Card className="mb-6 p-5">
        <ol className="grid grid-cols-5 gap-2" aria-label="Deal stages">
          {FLOW.map((s, i) => {
            const reached = o.stage !== "lost" && i <= stageIndex;
            const current = s.id === o.stage;
            return (
              <li key={s.id} className="min-w-0">
                <div className={cn("h-1.5 rounded-full", reached ? "bg-brand" : "bg-[#ebe8f7]")} />
                <div className={cn("mt-2 truncate text-xs font-semibold", current ? "text-ink" : reached ? "text-muted" : "text-faint")} aria-current={current ? "step" : undefined}>
                  {s.label}
                </div>
              </li>
            );
          })}
        </ol>
        {o.stage === "lost" && (
          <Notice tone="danger" title={`Lost${o.closed_at ? ` · ${shortDate(o.closed_at)}` : ""}`}>{o.lost_reason ?? "No reason recorded."}</Notice>
        )}
        {o.callMissing && (
          <div className="mt-4">
            <Notice tone="danger" title="Call outcome missing">The call was booked for {dateTime(o.call_at)}. Record whether it was held or a no-show.</Notice>
          </div>
        )}
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1fr_400px]">
        <div className="space-y-6">
          {open && canEdit && (
            <Card>
              <CardHeader title="Move this deal" subtitle={STAGE[o.stage].hint} />
              <div className="grid gap-4 border-t border-line p-6 md:grid-cols-2">
                {(o.stage === "new" || o.stage === "workshop") && (
                  <>
                    {o.stage === "new" && (
                      <ActionForm action={moveDealStage} className="rounded-2xl border border-line p-4">
                        {base}
                        {hidden("to", "workshop")}
                        <div className="text-sm font-bold text-ink">Joined a workshop</div>
                        <p className="text-xs text-muted">Registered for or attended a workshop.</p>
                        <SubmitButton size="sm" variant="secondary">Move to Workshop</SubmitButton>
                      </ActionForm>
                    )}
                    <ActionForm action={moveDealStage} className="rounded-2xl border border-line p-4">
                      {base}
                      {hidden("to", "booked")}
                      <div className="text-sm font-bold text-ink">Book a call</div>
                      <Field label="Call date and time (Toronto)" htmlFor="call_at">
                        <input id="call_at" name="call_at" type="datetime-local" required className={inputClass} />
                      </Field>
                      <SubmitButton size="sm">
                        <CalendarClock size={14} /> Book call
                      </SubmitButton>
                    </ActionForm>
                  </>
                )}
                {o.stage === "booked" && (
                  <>
                    <ActionForm action={moveDealStage} className="rounded-2xl border border-line p-4">
                      {base}
                      {hidden("to", "held")}
                      <div className="text-sm font-bold text-ink">The call happened</div>
                      <p className="text-xs text-muted">Booked for {dateTime(o.call_at)}.</p>
                      <SubmitButton size="sm" variant="good">
                        <Check size={14} /> Mark call held
                      </SubmitButton>
                    </ActionForm>
                    <ActionForm action={moveDealStage} className="rounded-2xl border border-line p-4">
                      {base}
                      {hidden("to", "no_show")}
                      {hidden("no_shows", o.no_shows)}
                      <div className="text-sm font-bold text-ink">They didn&apos;t show</div>
                      <Field label="Rebooked for (optional)" htmlFor="rebook">
                        <input id="rebook" name="call_at" type="datetime-local" className={inputClass} />
                      </Field>
                      <SubmitButton size="sm" variant="secondary">Record no-show</SubmitButton>
                    </ActionForm>
                    <ActionForm action={moveDealStage} className="rounded-2xl border border-line p-4 md:col-span-2">
                      {base}
                      {hidden("to", "booked")}
                      <div className="flex flex-wrap items-end gap-3">
                        <div className="min-w-56 flex-1">
                          <Field label="Reschedule the call (Toronto time)" htmlFor="resched">
                            <input id="resched" name="call_at" type="datetime-local" required defaultValue={utcToZonedInput(o.call_at)} className={inputClass} />
                          </Field>
                        </div>
                        <SubmitButton size="sm" variant="secondary">Reschedule</SubmitButton>
                      </div>
                    </ActionForm>
                  </>
                )}
                <ActionForm action={markWon} className={cn("rounded-2xl border p-4", o.stage === "held" ? "border-good/30 bg-good-soft/40 md:col-span-2" : "border-line")}>
                  {hidden("id", o.id)}
                  <div className="flex items-center gap-2 text-sm font-bold text-ink">
                    <Trophy size={15} className="text-good" /> Mark won
                  </div>
                  <p className="text-xs text-muted">Records the sale at this price, makes them a customer and creates their onboarding tasks.</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Sold for (USD)" htmlFor="won_amount" hint={catalog !== null ? `Catalog: ${money(catalog)}` : "Catalog price unknown"}>
                      <input id="won_amount" name="amount" inputMode="decimal" required defaultValue={o.quoted_amount ?? catalog ?? ""} className={inputClass} />
                    </Field>
                    <Field label="Start date" htmlFor="won_start">
                      <input id="won_start" name="start_date" type="date" required defaultValue={todayISO()} className={inputClass} />
                    </Field>
                  </div>
                  <SubmitButton size="sm" variant="good" pendingLabel="Recording sale…">Mark won</SubmitButton>
                </ActionForm>
                <ActionForm action={moveDealStage} className="rounded-2xl border border-line p-4">
                  {base}
                  {hidden("to", "lost")}
                  <div className="flex items-center gap-2 text-sm font-bold text-ink">
                    <X size={15} className="text-danger" /> Mark lost
                  </div>
                  <Field label="Why?" htmlFor="lost_reason">
                    <input id="lost_reason" name="lost_reason" required maxLength={500} className={inputClass} placeholder="e.g. Price, timing, went with a competitor" />
                  </Field>
                  <SubmitButton size="sm" variant="danger">Close as lost</SubmitButton>
                </ActionForm>
              </div>
            </Card>
          )}

          {o.stage === "lost" && canEdit && (
            <Card className="p-6">
              <ActionForm action={moveDealStage} className="flex flex-wrap items-center justify-between gap-3">
                {base}
                {hidden("to", "new")}
                <p className="text-sm text-muted">Back in conversation? Reopen the deal; its history is kept.</p>
                <SubmitButton size="sm" variant="secondary">Reopen deal</SubmitButton>
              </ActionForm>
            </Card>
          )}

          {o.stage === "won" && d.engagement && (
            <Card>
              <CardHeader
                title="Sale and onboarding"
                subtitle={`Started ${shortDate(d.engagement.start_date)} · sold price is locked`}
                action={<EngagementBadge status={d.engagement.status} />}
              />
              <div className="grid gap-4 border-t border-line p-6 sm:grid-cols-3">
                <Figure label="Sold for" value={money(d.engagement.sold_amount, d.engagement.currency)} />
                <Figure
                  label="Catalog at sale"
                  value={d.engagement.catalog_price_at_sale === null ? "Unknown" : money(d.engagement.catalog_price_at_sale)}
                  note={d.engagement.catalog_status_at_sale && d.engagement.catalog_status_at_sale !== "approved" ? `${d.engagement.catalog_status_at_sale} price, not approved` : undefined}
                />
                <div>
                  <div className="text-xs font-semibold text-faint">Onboarding</div>
                  <div className="mt-1 flex items-center gap-2">
                    <ProgressBar value={req.length ? reqDone / req.length : 0} className="flex-1" tone={req.length && reqDone === req.length ? "good" : "accent"} />
                    <span className="tabular text-sm font-semibold text-ink">{reqDone}/{req.length}</span>
                  </div>
                </div>
              </div>
              <div className="border-t border-line">
                <TaskList tasks={tasks} compact empty={<Empty title="No onboarding tasks" />} />
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title="Details" subtitle={canEdit ? undefined : "Only the deal owner or a founder can edit."} />
            <div className="border-t border-line p-6">
              {canEdit && open ? (
                <ActionForm action={updateOpportunity} className="space-y-5">
                  {base}
                  <DealFields o={o} offers={d.offers} people={d.people} isFounder={me.is_founder} meId={me.person_id} contacts={d.contacts} attribution={attribution} />
                  <div className="flex justify-end">
                    <SubmitButton>Save</SubmitButton>
                  </div>
                </ActionForm>
              ) : (
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  <Figure label="Offer" value={o.offerName} small />
                  <Figure label="Quoted" value={o.quoted_amount === null ? "Not quoted" : money(o.quoted_amount, o.currency)} small />
                  <Figure label="Lead source" value={`${SOURCES[o.source]}${o.source_detail ? ` · ${o.source_detail}` : ""}`} small />
                  <Figure label="Contact" value={d.contacts.find((c) => c.id === o.contact_id)?.full_name ?? "—"} small />
                  {(() => {
                    const credits = [
                      o.campaign_id && { href: `/marketing/campaigns/${o.campaign_id}`, label: attribution.campaigns.find((x) => x.id === o.campaign_id)?.label ?? "Campaign" },
                      o.workshop_id && { href: `/marketing?tab=workshops`, label: attribution.workshops.find((x) => x.id === o.workshop_id)?.label ?? "Workshop" },
                      o.partner_id && { href: `/partners/${o.partner_id}`, label: attribution.partners.find((x) => x.id === o.partner_id)?.label ?? "Partner" },
                      o.event_id && { href: `/events/${o.event_id}`, label: attribution.events.find((x) => x.id === o.event_id)?.label ?? "Event" },
                    ].filter((x): x is { href: string; label: string } => !!x);
                    return credits.length ? (
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-faint">Came from</div>
                        <div className="mt-0.5 text-sm text-ink">
                          {credits.map((c, i) => (
                            <span key={c.href}>{i > 0 && " · "}<Link href={c.href} className="hover:text-accent hover:underline">{c.label}</Link></span>
                          ))}
                        </div>
                      </div>
                    ) : null;
                  })()}
                  {o.next_step && <Figure label="Next step" value={`${o.next_step}${o.next_step_due ? ` · by ${shortDate(o.next_step_due)}` : ""}`} small />}
                </dl>
              )}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Payments" icon={<HandCoins size={17} />} tile="orange" subtitle="Recorded by sales, confirmed by a founder." />
            {d.collections.length === 0 ? (
              <Empty title="No payments yet" />
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {d.collections.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-6 py-3">
                    <div>
                      <div className="tabular font-semibold text-ink">{money(c.amount, c.currency)}</div>
                      <div className="text-xs text-muted">
                        {shortDate(c.received_on)} · {c.method ? PAYMENT_METHODS[c.method] : "—"}
                      </div>
                    </div>
                    <PaymentBadge status={c.status} />
                  </li>
                ))}
              </ul>
            )}
            {o.stage === "won" && canEdit && d.account && (
              <details className="border-t border-line px-6 py-4" open={d.collections.length === 0}>
                <summary className="cursor-pointer text-sm font-semibold text-accent">+ Record a payment</summary>
                <ActionForm action={recordPayment} resetOnSuccess className="mt-3 space-y-3">
                  {hidden("account_id", d.account.id)}
                  {hidden("opportunity_id", o.id)}
                  {d.engagement && hidden("engagement_id", d.engagement.id)}
                  <div className="grid grid-cols-[1fr_90px] gap-3">
                    <Field label="Amount" htmlFor="p-amount">
                      <input id="p-amount" name="amount" inputMode="decimal" required defaultValue={d.engagement?.sold_amount ?? ""} className={inputClass} />
                    </Field>
                    <Field label="Currency" htmlFor="p-cur">
                      <select id="p-cur" name="currency" defaultValue={d.engagement?.currency ?? "USD"} className={inputClass}>
                        <option>USD</option>
                        <option>CAD</option>
                      </select>
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Received on" htmlFor="p-date">
                      <input id="p-date" name="received_on" type="date" required defaultValue={todayISO()} className={inputClass} />
                    </Field>
                    <Field label="Method" htmlFor="p-method">
                      <select id="p-method" name="method" defaultValue="card" className={inputClass}>
                        {keysOf(PAYMENT_METHODS).map((m) => (
                          <option key={m} value={m}>{PAYMENT_METHODS[m]}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <Field label="Reference" htmlFor="p-ref" hint="Invoice or processor reference. Never a card or account number.">
                    <input id="p-ref" name="reference" maxLength={200} className={inputClass} />
                  </Field>
                  <SubmitButton size="sm" className="w-full">Record payment</SubmitButton>
                </ActionForm>
              </details>
            )}
            {open && <p className="border-t border-line px-6 py-3 text-xs text-faint">Payments can be recorded once the deal is won.</p>}
          </Card>

          <Card>
            <CardHeader title="History" subtitle="Recorded automatically; can't be edited." />
            <ol className="divide-y divide-line border-t border-line">
              {d.events.map((e) => (
                <li key={e.id} className="px-6 py-3 text-sm">
                  <div className="text-text">
                    {e.kind === "created" && <>Deal opened as {e.to_stage ? STAGE[e.to_stage].label : "—"}</>}
                    {e.kind === "no_show" && <>Prospect missed the call</>}
                    {(e.kind === "stage" || e.kind === "reopened") && (
                      <>
                        {e.kind === "reopened" ? "Reopened: " : ""}
                        {e.from_stage ? STAGE[e.from_stage].label : "—"} → <strong>{e.to_stage ? STAGE[e.to_stage].label : "—"}</strong>
                        {e.note && <span className="text-muted"> · “{e.note}”</span>}
                      </>
                    )}
                  </div>
                  <div className="text-xs text-faint">
                    {dateTime(e.created_at)}
                    {e.actor_person_id ? ` · ${d.personById.get(e.actor_person_id)?.name ?? ""}` : ""}
                  </div>
                </li>
              ))}
            </ol>
          </Card>

          {d.account && (
            <ButtonLink href={`/customers/${d.account.id}`} className="w-full">
              Open customer
            </ButtonLink>
          )}
        </div>
      </div>
      {!canEdit && (
        <p className="mt-4 text-xs text-faint">
          You can see this deal because you work with this customer. Only {o.owner?.name ?? "its owner"} or a founder can change it.
        </p>
      )}
    </>
  );
}

function Figure({ label, value, note, small }: { label: string; value: string; note?: string; small?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="text-xs font-semibold text-faint">{label}</div>
      <div className={cn("mt-0.5 truncate text-ink", small ? "text-sm" : "tabular text-xl font-extrabold")}>{value}</div>
      {note && <div className="text-[11px] text-warn">{note}</div>}
    </div>
  );
}
