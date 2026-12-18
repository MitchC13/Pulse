import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock, Wallet, Wrench } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getPeople, getWorkGraph } from "@/lib/data";
import { costOn, getTools } from "@/lib/ops";
import { ACCESS_STATUS, DATA_CLASS, ENVIRONMENTS, TOOL_BILLING, TOOL_CATEGORIES, TOOL_STATUS, monthlyCost } from "@/lib/ops-labels";
import { shortDate, todayISO } from "@/lib/format";
import { Card, CardHeader, Empty, Field, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { KeyValue, PersonOptions, money } from "@/components/crm-bits";
import { LabelBadge, LinkedTasks, Options, hidden, n } from "@/components/ops-bits";
import { addToolCost, createRenewalTask, deleteToolCost, updateTool } from "../../ops-actions";

export const metadata: Metadata = { title: "Tool" };

export default async function ToolPage({ params }: PageProps<"/tech/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const me = await requireMember();
  const [{ tools, costs, integrations }, people, graph] = await Promise.all([getTools(), getPeople(), getWorkGraph()]);
  const t = tools.find((x) => x.id === id);
  if (!t) notFound();
  const runsTech = me.is_founder || me.role === "technology";
  const today = todayISO();
  const mine = costs.filter((c) => c.tool_id === id);
  const current = costOn(costs, id, today);
  const upcoming = mine.filter((c) => c.effective_date > today).sort((a, b) => a.effective_date.localeCompare(b.effective_date))[0];
  const tasks = graph.tasks.filter((x) => x.tool_id === id);
  const renewalTask = tasks.some((x) => x.step_kind === `renewal:${t.renewal_date}`);
  const who = (pid: string | null) => people.find((p) => p.id === pid)?.name ?? "—";
  const perMonth = current ? monthlyCost(current) : null;

  return (
    <>
      <Link href="/tech" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent"><ArrowLeft size={14} /> Tech</Link>
      <PageHeader
        icon={<Wrench />}
        title={t.name}
        subtitle={`${TOOL_CATEGORIES[t.category as keyof typeof TOOL_CATEGORIES] ?? t.category}${t.vendor ? ` by ${t.vendor}` : ""} · owned by ${who(t.owner_person_id)}`}
        actions={<span className="flex gap-2"><LabelBadge map={TOOL_STATUS} value={t.status} /><LabelBadge map={ACCESS_STATUS} value={t.access_status} /></span>}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-6">
          {runsTech ? (
            <Card>
              <CardHeader title="Cost" icon={<Wallet size={16} />} tile="green" subtitle="Each price applies from its date, so history is kept when a plan changes. Entered by hand from the invoice; nothing is charged from here." />
              <div className="grid gap-4 border-t border-line px-6 py-4 sm:grid-cols-3">
                <div>
                  <div className="text-xs text-muted">In effect today</div>
                  <div className="tabular text-xl font-extrabold text-ink">
                    {!current ? "Not entered" : current.billing === "free" ? "Free" : current.amount == null ? "Unknown" : money(current.amount, current.currency)}
                  </div>
                  {current && current.billing !== "free" && <div className="text-xs text-muted">{TOOL_BILLING[current.billing as keyof typeof TOOL_BILLING]} since {shortDate(current.effective_date)}</div>}
                </div>
                <div>
                  <div className="text-xs text-muted">Per month</div>
                  <div className="tabular text-xl font-extrabold text-ink">{perMonth == null ? "—" : money(perMonth, current?.currency)}</div>
                  <div className="text-xs text-muted">Annual ÷ 12; usage and one-time not included</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Next change</div>
                  <div className="tabular text-xl font-extrabold text-ink">{upcoming ? (upcoming.amount == null ? "Unknown" : money(upcoming.amount, upcoming.currency)) : "—"}</div>
                  {upcoming && <div className="text-xs text-muted">from {shortDate(upcoming.effective_date)}</div>}
                </div>
              </div>
              {mine.length > 0 && (
                <ul className="divide-y divide-line border-t border-line">
                  {mine.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-3 px-6 py-2.5 text-sm">
                      <span className="tabular w-24 text-xs text-muted">From {shortDate(c.effective_date)}</span>
                      <span className="tabular flex-1">{c.billing === "free" ? "Free" : c.amount == null ? "Amount unknown" : money(c.amount, c.currency)} <span className="text-xs text-muted">{TOOL_BILLING[c.billing as keyof typeof TOOL_BILLING]?.toLowerCase()}</span>{c.note && <span className="text-xs text-muted"> · {c.note}</span>}</span>
                      <ActionForm action={deleteToolCost} className="space-y-0">
                        {hidden("id", c.id)}
                        <SubmitButton size="sm" variant="ghost" pendingLabel="…">Remove</SubmitButton>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              )}
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">+ Record a price</summary>
                <ActionForm action={addToolCost} resetOnSuccess className="mt-3 space-y-3">
                  {hidden("tool_id", id)}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field label="Billed" htmlFor="tc-bill"><select id="tc-bill" name="billing" className={inputClass}><Options map={TOOL_BILLING} /></select></Field>
                    <Field label="Amount" htmlFor="tc-amt" hint="Blank if unknown."><input id="tc-amt" name="amount" inputMode="decimal" className={inputClass} /></Field>
                    <Field label="Currency" htmlFor="tc-cur"><select id="tc-cur" name="currency" className={inputClass}><option>USD</option><option>CAD</option></select></Field>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Applies from" htmlFor="tc-eff"><input id="tc-eff" name="effective_date" type="date" required defaultValue={today} className={inputClass} /></Field>
                    <Field label="Note" htmlFor="tc-note"><input id="tc-note" name="note" maxLength={500} className={inputClass} placeholder="Plan name, seats…" /></Field>
                  </div>
                  <SubmitButton size="sm">Save price</SubmitButton>
                </ActionForm>
              </details>
            </Card>
          ) : (
            <Notice tone="accent" title="Cost is private"><span className="inline-flex items-center gap-1.5"><Lock size={13} /> Tool costs are visible to founders and technology.</span></Notice>
          )}
          <LinkedTasks tasks={tasks} linkType="tool" linkId={id} people={people} canAssign={me.is_founder} meId={me.person_id} businessId={t.business_id} />
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Details" />
            <div className="border-t border-line px-6 py-4">
              <KeyValue
                items={[
                  { label: "Used for", value: t.purpose ?? "—" },
                  { label: "Renews", value: t.renewal_date ? shortDate(t.renewal_date) : "Unknown" },
                  { label: "Seats", value: n(t.seats) },
                  { label: "Environment", value: ENVIRONMENTS[t.environment as keyof typeof ENVIRONMENTS] ?? t.environment },
                  { label: "Data it holds", value: DATA_CLASS[t.data_class as keyof typeof DATA_CLASS] ?? t.data_class },
                  { label: "Risk", value: t.risk ?? "—" },
                  { label: "Integration", value: t.integration_provider ? <Link href="/tech?tab=integrations" className="text-accent hover:underline">{t.integration_provider} (not connected)</Link> : "—" },
                  { label: "Link", value: t.url ? <a href={t.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">Open</a> : "—" },
                ]}
              />
              {t.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{t.notes}</p>}
            </div>
            {t.renewal_date && (
              <div className="border-t border-line px-6 py-3 text-sm">
                {renewalTask ? (
                  <span className="text-xs text-good">A renewal review task exists for this tool.</span>
                ) : (
                  <ActionForm action={createRenewalTask} className="space-y-2">
                    {hidden("id", id)}
                    <p className="text-xs text-muted">Adds a task for {who(t.owner_person_id)} two weeks before it renews: keep, downgrade or cancel.</p>
                    <SubmitButton size="sm" variant="secondary" disabled={!t.owner_person_id} title={t.owner_person_id ? undefined : "Give the tool an owner first"}>Create renewal review task</SubmitButton>
                  </ActionForm>
                )}
              </div>
            )}
            {runsTech && (
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">Edit tool</summary>
                <ActionForm action={updateTool} className="mt-3 space-y-3">
                  {hidden("id", id)}
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Name" htmlFor="et-name"><input id="et-name" name="name" defaultValue={t.name} required maxLength={120} className={inputClass} /></Field>
                    <Field label="Vendor" htmlFor="et-vendor"><input id="et-vendor" name="vendor" defaultValue={t.vendor ?? ""} maxLength={120} className={inputClass} /></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Category" htmlFor="et-cat"><select id="et-cat" name="category" defaultValue={t.category} className={inputClass}><Options map={TOOL_CATEGORIES} /></select></Field>
                    <Field label="Status" htmlFor="et-st"><select id="et-st" name="status" defaultValue={t.status} className={inputClass}><Options map={TOOL_STATUS} /></select></Field>
                  </div>
                  <Field label="Used for" htmlFor="et-pur"><input id="et-pur" name="purpose" defaultValue={t.purpose ?? ""} maxLength={1000} className={inputClass} /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Owner" htmlFor="et-owner"><select id="et-owner" name="owner_person_id" defaultValue={t.owner_person_id ?? ""} className={inputClass}><option value="">No owner yet</option><PersonOptions people={people} /></select></Field>
                    <Field label="Renews" htmlFor="et-ren"><input id="et-ren" name="renewal_date" type="date" defaultValue={t.renewal_date ?? ""} className={inputClass} /></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Seats" htmlFor="et-seats"><input id="et-seats" name="seats" inputMode="numeric" defaultValue={t.seats ?? ""} className={inputClass} /></Field>
                    <Field label="Access" htmlFor="et-acc"><select id="et-acc" name="access_status" defaultValue={t.access_status} className={inputClass}><Options map={ACCESS_STATUS} /></select></Field>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <Field label="Environment" htmlFor="et-env"><select id="et-env" name="environment" defaultValue={t.environment} className={inputClass}><Options map={ENVIRONMENTS} /></select></Field>
                    <Field label="Data" htmlFor="et-data"><select id="et-data" name="data_class" defaultValue={t.data_class} className={inputClass}><Options map={DATA_CLASS} /></select></Field>
                    <Field label="Risk" htmlFor="et-risk"><select id="et-risk" name="risk" defaultValue={t.risk ?? ""} className={inputClass}><option value="">Not rated</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Business" htmlFor="et-biz"><select id="et-biz" name="business_id" defaultValue={t.business_id ?? ""} className={inputClass}><option value="">All / shared</option><option value="TLD">TLD</option><option value="AGENCY">Agency</option><option value="CONQUER">Conquer</option><option value="SHARED">Shared</option></select></Field>
                    <Field label="Integration" htmlFor="et-int"><select id="et-int" name="integration_provider" defaultValue={t.integration_provider ?? ""} className={inputClass}><option value="">None</option>{integrations.map((i) => <option key={i.provider} value={i.provider}>{i.provider}</option>)}</select></Field>
                  </div>
                  <Field label="Link" htmlFor="et-url"><input id="et-url" name="url" defaultValue={t.url ?? ""} className={inputClass} placeholder="https://" /></Field>
                  <Field label="Replacing it with" htmlFor="et-rep"><input id="et-rep" name="replacement" defaultValue={t.replacement ?? ""} maxLength={300} className={inputClass} /></Field>
                  <Field label="Notes" htmlFor="et-notes"><textarea id="et-notes" name="notes" rows={3} defaultValue={t.notes ?? ""} className={inputClass} /></Field>
                  <p className="text-xs text-faint">Never store passwords or API keys here.</p>
                  <SubmitButton size="sm">Save</SubmitButton>
                </ActionForm>
              </details>
            )}
          </Card>
          {mine.length === 0 && runsTech && <Empty title="No price recorded yet" />}
        </div>
      </div>
    </>
  );
}
