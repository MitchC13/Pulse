import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BriefcaseBusiness, HandCoins, Mail, Phone, Plus, UserRound } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getAccountDetail, type Collection } from "@/lib/crm";
import { getWorkGraph } from "@/lib/data";
import { KINDS, PAYMENT_METHODS, STAGE, keysOf, CONSENT } from "@/lib/crm-labels";
import { dateTime, shortDate, todayISO } from "@/lib/format";
import { Badge, ButtonLink, Card, CardHeader, Empty, Field, Notice, PageHeader, Segmented, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { AccountFields } from "@/components/account-fields";
import { AccountStatusBadge, ConsentBadge, DealCard, EngagementBadge, HealthBadge, PaymentBadge, money } from "@/components/crm-bits";
import { ProgressBar, TaskList, byUrgency } from "@/components/task-bits";
import { addContact, deleteContact, recordPayment, updateAccount, updateContact } from "../../crm-actions";

export const metadata: Metadata = { title: "Customer" };

const TABS = ["overview", "deals", "money", "delivery", "activity"] as const;
type Tab = (typeof TABS)[number];

export default async function CustomerPage({ params, searchParams }: PageProps<"/customers/[id]">) {
  const me = await requireMember();
  const { id } = await params;
  const sp = await searchParams;
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : "overview";
  const note = typeof sp.note === "string" ? sp.note : null;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [d, graph] = await Promise.all([getAccountDetail(id), getWorkGraph()]);
  if (!d) notFound();
  const a = d.account;
  const canEdit = me.is_founder || a.owner_person_id === me.person_id || a.success_person_id === me.person_id;
  const canSell = ["founder", "sales", "member_success", "marketing"].includes(me.role);
  const owner = a.owner_person_id ? d.personById.get(a.owner_person_id) : null;
  const success = a.success_person_id ? d.personById.get(a.success_person_id) : null;
  const tasks = graph.tasks.filter((t) => t.account_id === id).sort(byUrgency);
  const openDeals = d.opportunities.filter((o) => o.stage !== "won" && o.stage !== "lost");
  const primary = d.contacts.find((c) => c.is_primary) ?? d.contacts[0];

  const tabHref = (t: Tab) => `/customers/${id}${t === "overview" ? "" : `?tab=${t}`}`;

  return (
    <>
      <div className="mb-3 text-xs text-faint">
        <Link href="/customers" className="hover:text-accent">Customers</Link> / {a.name}
      </div>
      <PageHeader
        icon={<UserRound />}
        title={a.name}
        period={false}
        eyebrow={KINDS[a.kind]}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <AccountStatusBadge status={a.status} />
            {a.status === "customer" && <HealthBadge health={a.health} />}
            <span className="text-[13px]">Owner: {owner?.name ?? "Unassigned"}</span>
            <span className="text-[13px] text-faint">·</span>
            <span className="text-[13px]">Member success: {success?.name ?? "Not assigned"}</span>
          </span>
        }
        actions={
          canSell && canEdit ? (
            <ButtonLink href={`/sales/new?account=${a.id}`} variant="primary">
              <Plus size={15} /> New deal
            </ButtonLink>
          ) : undefined
        }
      />
      {note && (
        <div className="mb-4">
          <Notice tone="warn">{note}</Notice>
        </div>
      )}

      <div className="mb-5">
        <Segmented
          label="Customer sections"
          items={[
            { label: "Overview", href: tabHref("overview"), active: tab === "overview" },
            { label: "Deals", href: tabHref("deals"), active: tab === "deals", count: d.opportunities.length },
            { label: "Sales & payments", href: tabHref("money"), active: tab === "money", count: d.engagements.length },
            { label: "Delivery", href: tabHref("delivery"), active: tab === "delivery", count: tasks.filter((t) => t.state !== "done" && t.state !== "cancelled").length },
            { label: "Activity", href: tabHref("activity"), active: tab === "activity" },
          ]}
        />
      </div>

      {tab === "overview" && (
        <div className="grid gap-6 xl:grid-cols-[1fr_400px]">
          <Card>
            <CardHeader title="Details" subtitle={canEdit ? "Changes are saved to the audit log." : "Only the owner, member success or a founder can edit."} />
            <div className="border-t border-line p-6">
              {canEdit && canSell ? (
                <ActionForm action={updateAccount} className="space-y-5">
                  <input type="hidden" name="id" value={a.id} />
                  <AccountFields a={a} people={d.people} isFounder={me.is_founder} meId={me.person_id} />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-faint">
                      Added {shortDate(a.created_at)}
                      {a.external_source && a.external_source !== "manual" ? ` · imported (${a.external_source.replace("_", " ")})` : ""}
                    </span>
                    <SubmitButton>Save</SubmitButton>
                  </div>
                </ActionForm>
              ) : (
                <dl className="grid gap-4 text-sm sm:grid-cols-2">
                  <Row label="Website" value={a.website} />
                  <Row label="Region" value={[a.region, a.country].filter(Boolean).join(", ") || null} />
                  <Row label="Notes" value={a.notes} />
                </dl>
              )}
            </div>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader title="Contacts" subtitle={`${d.contacts.length} ${d.contacts.length === 1 ? "person" : "people"}`} />
              {d.contacts.length === 0 ? (
                <Empty title="No contacts yet" />
              ) : (
                <ul className="divide-y divide-line border-t border-line">
                  {d.contacts.map((c) => (
                    <li key={c.id} className="px-6 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-semibold text-ink">
                            {c.full_name} {c.is_primary && <Badge tone="accent">Main</Badge>}
                          </div>
                          {c.role_title && <div className="text-xs text-muted">{c.role_title}</div>}
                          <div className="mt-1.5 space-y-0.5 text-xs text-muted">
                            {c.email && (
                              <div className="flex items-center gap-1.5"><Mail size={12} /> {c.email}</div>
                            )}
                            {c.phone && (
                              <div className="flex items-center gap-1.5"><Phone size={12} /> {c.phone}</div>
                            )}
                          </div>
                        </div>
                        <ConsentBadge consent={c.consent_marketing} />
                      </div>
                      {c.consent_marketing !== "unknown" && (
                        <div className="mt-1.5 text-[11px] text-faint">
                          {c.consent_source ? `Source: ${c.consent_source}` : "No source recorded"} · {dateTime(c.consent_at)}
                        </div>
                      )}
                      {canEdit && canSell && (
                        <details className="mt-3">
                          <summary className="cursor-pointer text-xs font-semibold text-accent">Edit</summary>
                          <ActionForm action={updateContact} className="mt-3 space-y-3">
                            <input type="hidden" name="id" value={c.id} />
                            <ContactFields c={c} />
                            <div className="flex justify-end">
                              <SubmitButton size="sm">Save contact</SubmitButton>
                            </div>
                          </ActionForm>
                          <ActionForm action={deleteContact} className="mt-2">
                            <input type="hidden" name="id" value={c.id} />
                            <SubmitButton size="sm" variant="ghost" className="text-danger" pendingLabel="Removing…">Remove contact</SubmitButton>
                          </ActionForm>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {canEdit && canSell && (
                <details className="border-t border-line px-6 py-4">
                  <summary className="cursor-pointer text-sm font-semibold text-accent">+ Add a contact</summary>
                  <ActionForm action={addContact} resetOnSuccess className="mt-3 space-y-3">
                    <input type="hidden" name="account_id" value={a.id} />
                    <ContactFields />
                    <div className="flex justify-end">
                      <SubmitButton size="sm">Add contact</SubmitButton>
                    </div>
                  </ActionForm>
                </details>
              )}
            </Card>

            <Card>
              <CardHeader title="At a glance" />
              <dl className="grid grid-cols-2 gap-4 border-t border-line p-6 text-sm">
                <Row label="Open deals" value={String(openDeals.length)} />
                <Row label="Purchases" value={String(d.engagements.length)} />
                <Row label="Confirmed payments" value={confirmedByCurrency(d.collections)} />
                <Row label="Main contact" value={primary?.full_name ?? null} />
              </dl>
            </Card>
          </div>
        </div>
      )}

      {tab === "deals" && (
        <Card>
          <CardHeader
            title="Deals"
            subtitle="Every sales conversation with this customer, open and closed."
            icon={<BriefcaseBusiness size={17} />}
            action={canSell && canEdit ? <ButtonLink href={`/sales/new?account=${a.id}`} size="sm" variant="primary"><Plus size={14} /> New deal</ButtonLink> : undefined}
          />
          {d.opportunities.length === 0 ? (
            <Empty title="No deals yet">Add one when they book a call or join a workshop.</Empty>
          ) : (
            <div className="grid gap-4 border-t border-line p-6 sm:grid-cols-2 xl:grid-cols-3">
              {d.opportunities.map((o) => (
                <DealCard key={o.id} o={o} showStage />
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === "money" && (
        <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
          <div className="space-y-6">
            <Card>
              <CardHeader title="What they bought" subtitle="Created when a deal is won or a past purchase is imported. The sold price is locked once recorded." />
              {d.engagements.length === 0 ? (
                <Empty title="Nothing sold yet">Mark a deal as won to record a sale.</Empty>
              ) : (
                <ul className="divide-y divide-line border-t border-line">
                  {d.engagements.map((e) => {
                    const offer = d.offerById.get(e.offer_id);
                    const et = graph.tasks.filter((t) => t.engagement_id === e.id && t.required && t.state !== "cancelled");
                    const doneCount = et.filter((t) => t.state === "done").length;
                    const opp = d.opportunities.find((o) => o.id === e.opportunity_id);
                    return (
                      <li key={e.id} className="px-6 py-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="font-semibold text-ink">{offer?.name ?? e.offer_id}</div>
                            <div className="text-xs text-muted">
                              Started {shortDate(e.start_date)} · {e.billing.replace("_", " ")}
                              {opp && (
                                <> · from <Link className="text-accent hover:underline" href={`/sales/${opp.id}`}>{opp.key}</Link></>
                              )}
                              {!opp && e.external_source && <> · imported from {IMPORT_SOURCE[e.external_source] ?? e.external_source}</>}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="tabular text-lg font-extrabold text-ink">{money(e.sold_amount, e.currency)}</div>
                            <div className="text-[11px] text-faint">
                              Catalog then: {e.catalog_price_at_sale === null ? "Unknown" : money(e.catalog_price_at_sale)}
                              {e.catalog_status_at_sale && e.catalog_status_at_sale !== "approved" ? ` (${e.catalog_status_at_sale}, not approved)` : ""}
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center gap-3">
                          <EngagementBadge status={e.status} />
                          {et.length > 0 && (
                            <>
                              <ProgressBar value={doneCount / et.length} className="max-w-48 flex-1" tone={doneCount === et.length ? "good" : "accent"} />
                              <span className="text-xs text-muted">{doneCount}/{et.length} onboarding steps</span>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
            <PaymentsCard collections={d.collections} people={d.personById} isFounder={me.is_founder} />
          </div>

          <Card className="h-fit">
            <CardHeader title="Record a payment" icon={<HandCoins size={17} />} tile="orange" subtitle="Sales records it; a founder confirms it before it counts." />
            <div className="border-t border-line p-6">
              {canSell && canEdit ? (
                <ActionForm action={recordPayment} resetOnSuccess className="space-y-4">
                  <input type="hidden" name="account_id" value={a.id} />
                  <Field label="For" htmlFor="pay-eng">
                    <select id="pay-eng" name="engagement_id" className={inputClass} defaultValue={d.engagements[0]?.id ?? ""}>
                      {d.engagements.map((e) => (
                        <option key={e.id} value={e.id}>
                          {d.offerById.get(e.offer_id)?.name ?? e.offer_id} · {shortDate(e.start_date)}
                        </option>
                      ))}
                      <option value="">Not linked to a sale</option>
                    </select>
                  </Field>
                  <div className="grid grid-cols-[1fr_90px] gap-3">
                    <Field label="Amount" htmlFor="pay-amount">
                      <input id="pay-amount" name="amount" inputMode="decimal" required className={inputClass} placeholder="0.00" />
                    </Field>
                    <Field label="Currency" htmlFor="pay-cur">
                      <select id="pay-cur" name="currency" className={inputClass} defaultValue="USD">
                        <option>USD</option>
                        <option>CAD</option>
                      </select>
                    </Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Received on" htmlFor="pay-date">
                      <input id="pay-date" name="received_on" type="date" required defaultValue={todayISO()} className={inputClass} />
                    </Field>
                    <Field label="Method" htmlFor="pay-method">
                      <select id="pay-method" name="method" className={inputClass} defaultValue="card">
                        {keysOf(PAYMENT_METHODS).map((m) => (
                          <option key={m} value={m}>{PAYMENT_METHODS[m]}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <Field label="Reference" htmlFor="pay-ref" hint="Invoice or processor reference. Never a card or bank account number.">
                    <input id="pay-ref" name="reference" maxLength={200} className={inputClass} />
                  </Field>
                  <Field label="Note" htmlFor="pay-note">
                    <input id="pay-note" name="note" maxLength={1000} className={inputClass} />
                  </Field>
                  <SubmitButton className="w-full">Record payment</SubmitButton>
                </ActionForm>
              ) : (
                <p className="text-sm text-muted">Only the customer&apos;s owner, member success or a founder can record payments.</p>
              )}
            </div>
          </Card>
        </div>
      )}

      {tab === "delivery" && (
        <Card>
          <CardHeader title="Delivery tasks" subtitle="Onboarding steps created when a deal was won, chained in order. They also appear in each owner's My Work." />
          <div className="border-t border-line">
            <TaskList tasks={tasks} compact empty={<Empty title="No delivery tasks">They&apos;re created automatically when a deal is marked won, or when a purchase is imported as still onboarding.</Empty>} />
          </div>
        </Card>
      )}

      {tab === "activity" && (
        <Card>
          <CardHeader title="Activity" subtitle="Deal stage changes and payments, newest first. Recorded automatically and can't be edited." />
          <Timeline d={d} />
        </Card>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-faint">{label}</dt>
      <dd className="mt-0.5 break-words text-text">{value ?? "—"}</dd>
    </div>
  );
}

function ContactFields({ c }: { c?: { id: string; full_name: string; email: string | null; phone: string | null; role_title: string | null; is_primary: boolean; consent_marketing: string; consent_source: string | null } }) {
  const k = (s: string) => `${c?.id ?? "new"}-${s}`;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name" htmlFor={k("n")}>
          <input id={k("n")} name="full_name" required maxLength={200} defaultValue={c?.full_name} className={inputClass} />
        </Field>
        <Field label="Role" htmlFor={k("r")}>
          <input id={k("r")} name="role_title" maxLength={120} defaultValue={c?.role_title ?? ""} className={inputClass} />
        </Field>
        <Field label="Email" htmlFor={k("e")}>
          <input id={k("e")} name="email" type="email" maxLength={320} defaultValue={c?.email ?? ""} className={inputClass} />
        </Field>
        <Field label="Phone" htmlFor={k("p")}>
          <input id={k("p")} name="phone" maxLength={50} defaultValue={c?.phone ?? ""} className={inputClass} />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Marketing consent" htmlFor={k("c")}>
          <select id={k("c")} name="consent_marketing" defaultValue={c?.consent_marketing ?? "unknown"} className={inputClass}>
            {keysOf(CONSENT).map((x) => (
              <option key={x} value={x}>{CONSENT[x].label}</option>
            ))}
          </select>
        </Field>
        <Field label="Consent source" htmlFor={k("s")} hint="Required for Marketing OK.">
          <input id={k("s")} name="consent_source" maxLength={300} defaultValue={c?.consent_source ?? ""} className={inputClass} placeholder="e.g. Workshop form, Jan 12" />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-text">
        <input type="checkbox" name="is_primary" defaultChecked={c?.is_primary} className="size-4 accent-[#5b5bf6]" /> Main contact
      </label>
    </>
  );
}

function PaymentsCard({
  collections, people, isFounder,
}: { collections: Collection[]; people: Map<string, { name: string }>; isFounder: boolean }) {
  return (
    <Card id="payments">
      <CardHeader title="Payments" subtitle={isFounder ? "Confirm or reject in Approvals." : "Payments you can see for this customer."} />
      {collections.length === 0 ? (
        <Empty title="No payments recorded" />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {collections.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5">
              <div>
                <div className="tabular font-semibold text-ink">{money(c.amount, c.currency)}</div>
                <div className="text-xs text-muted">
                  {shortDate(c.received_on)} · {c.method ? PAYMENT_METHODS[c.method] : "—"}
                  {c.reference ? ` · ref ${c.reference}` : ""} · entered by {c.entered_by ? people.get(c.entered_by)?.name ?? "—" : "—"}
                </div>
                {c.decision_note && <div className="mt-0.5 text-xs text-faint">“{c.decision_note}”</div>}
              </div>
              <PaymentBadge status={c.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Timeline({ d }: { d: NonNullable<Awaited<ReturnType<typeof getAccountDetail>>> }) {
  type Item = { at: string; text: React.ReactNode; who: string | null };
  const items: Item[] = [];
  const key = new Map(d.opportunities.map((o) => [o.id, o]));
  for (const e of d.events) {
    const o = key.get(e.opportunity_id);
    const label = <Link href={`/sales/${e.opportunity_id}`} className="font-semibold text-accent hover:underline">{o?.key ?? "Deal"}</Link>;
    const text =
      e.kind === "created" ? <>{label} opened ({o?.offerName})</>
      : e.kind === "no_show" ? <>{label}: prospect missed the call</>
      : e.kind === "reopened" ? <>{label} reopened → {e.to_stage ? STAGE[e.to_stage].label : "—"}</>
      : <>{label}: {e.from_stage ? STAGE[e.from_stage].label : "—"} → {e.to_stage ? STAGE[e.to_stage].label : "—"}{e.note ? ` (“${e.note}”)` : ""}</>;
    items.push({ at: e.created_at, text, who: e.actor_person_id });
  }
  for (const c of d.collections) {
    items.push({ at: c.created_at, text: <>Payment of {money(c.amount, c.currency)} recorded</>, who: c.entered_by });
    if (c.decided_at) items.push({ at: c.decided_at, text: <>Payment of {money(c.amount, c.currency)} {c.status}</>, who: c.decided_by });
  }
  items.push({ at: d.account.created_at, text: <>Customer added{d.account.external_source && d.account.external_source !== "manual" ? " by import" : ""}</>, who: null });
  items.sort((x, y) => y.at.localeCompare(x.at));
  return (
    <ol className="divide-y divide-line border-t border-line">
      {items.map((i, n) => (
        <li key={n} className="flex items-start justify-between gap-4 px-6 py-3 text-sm">
          <span className="text-text">{i.text}</span>
          <span className="shrink-0 text-right text-xs text-faint">
            {dateTime(i.at)}
            {i.who && <div>{d.personById.get(i.who)?.name ?? ""}</div>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Confirmed money per currency, e.g. "$3,500 · CAD 594". Never converted. */
function confirmedByCurrency(collections: { status: string; currency: string; amount: number }[]): string {
  const t = new Map<string, number>();
  for (const c of collections) if (c.status === "confirmed") t.set(c.currency, (t.get(c.currency) ?? 0) + c.amount);
  if (!t.size) return money(0);
  return [...t.entries()].sort().map(([cur, v]) => money(Math.round(v * 100) / 100, cur)).join(" · ");
}

const IMPORT_SOURCE: Record<string, string> = { stripe: "Stripe", quickbooks: "QuickBooks", csv: "a spreadsheet" };
