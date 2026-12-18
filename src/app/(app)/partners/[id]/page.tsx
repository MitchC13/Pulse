import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Coins, FileSignature, Handshake, Lock, Target } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getCrm } from "@/lib/crm";
import { getPeople, getWorkGraph } from "@/lib/data";
import { getWorkshops, type Agreement, type Partner } from "@/lib/ops";
import { AGREEMENT_MODEL, AGREEMENT_STATUS, FIT_CRITERIA, PARTNER_KINDS, PARTNER_STATUS, SETTLEMENT, fitScore, keys } from "@/lib/ops-labels";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime, shortDate, todayISO } from "@/lib/format";
import { Badge, Card, CardHeader, Empty, Field, FounderOnlyBadge, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { KeyValue, PersonOptions, money } from "@/components/crm-bits";
import { CreditedDeals, LabelBadge, LinkedTasks, Options, hidden, n } from "@/components/ops-bits";
import { proposeAgreement, updatePartner, updatePartnerFit } from "../../ops-actions";

export const metadata: Metadata = { title: "Partner" };

type CommissionRow = { id: string; received_on: string; amount: number; currency: string; deal_key: string; opportunity_id: string; customer: string; terms_version: number | null; settlement: string | null; commission_rate: number | null; commission: number | null };
type Commission = { rows: CommissionRow[]; totals: Record<string, { collected: number; commission: number | null }> };

export default async function PartnerPage({ params }: PageProps<"/partners/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const me = await requireMember();
  const supabase = await supabaseServer();
  const { data } = await supabase.from("pulse_partners").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const p = data as Partner;
  const founderMfa = me.is_founder && me.aal === "aal2";
  const [people, graph, crm, workshops, agreementsRes, commissionRes] = await Promise.all([
    getPeople(), getWorkGraph(), getCrm(), getWorkshops(),
    supabase.from("pulse_partner_agreements").select("*").eq("partner_id", id).order("version", { ascending: false }),
    founderMfa ? supabase.rpc("pulse_partner_commissions", { p_partner: id }) : Promise.resolve({ data: null, error: null }),
  ]);
  const agreements = (agreementsRes.data ?? []) as Agreement[];
  const commission = commissionRes.data as Commission | null;
  const canEdit = me.is_founder || p.owner_person_id === me.person_id;
  const f = fitScore(p.fit);
  const deals = crm.opportunities.filter((o) => o.partner_id === id);
  const tasks = graph.tasks.filter((t) => t.partner_id === id);
  const hosted = workshops.filter((w) => w.partner_id === id);
  const today = todayISO();
  const inForce = agreements.find((a) => (a.status === "approved" || a.status === "superseded") && a.effective_date <= today && (!a.end_date || a.end_date >= today));
  const pending = agreements.find((a) => a.status === "pending");
  const who = (pid: string | null) => people.find((x) => x.id === pid)?.name ?? "—";
  const account = p.account_id ? crm.accounts.find((a) => a.id === p.account_id) : null;
  const terms = (a: Agreement) =>
    a.settlement === "co_sell" ? `${Math.round((a.commission_rate ?? 0) * 1000) / 10}% of collected revenue` : a.settlement === "bulk" ? `${money(a.bulk_price, a.currency)} per implementation` : "No commission or bulk price";

  return (
    <>
      <Link href="/partners" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-accent"><ArrowLeft size={14} /> Partners</Link>
      <PageHeader
        icon={<Handshake />}
        title={p.name}
        subtitle={`${PARTNER_KINDS[p.kind as keyof typeof PARTNER_KINDS] ?? p.kind} · owned by ${who(p.owner_person_id)}${p.contact_name ? ` · contact ${p.contact_name}` : ""}`}
        actions={<span className="flex items-center gap-2">{p.restricted && <FounderOnlyBadge />}<LabelBadge map={PARTNER_STATUS} value={p.status} /><LabelBadge map={AGREEMENT_STATUS} value={p.agreement_status} /></span>}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-6">
          <Card>
            <CardHeader title="Fit" icon={<Target size={16} />} tile="pink" subtitle={f.assessed === 0 ? "Not assessed yet." : `${f.yes} of ${f.total} criteria met${f.assessed < f.total ? `, ${f.total - f.assessed} still unknown` : ""}.`} />
            <ActionForm action={updatePartnerFit} className="space-y-0 border-t border-line">
              {hidden("id", id)}
              <ul className="divide-y divide-line">
                {keys(FIT_CRITERIA).map((k) => {
                  const v = p.fit[k];
                  const cur = v === true ? "yes" : v === false ? "no" : "unknown";
                  return (
                    <li key={k} className="flex flex-wrap items-center justify-between gap-2 px-6 py-2.5 text-sm">
                      <span className="text-text">{FIT_CRITERIA[k]}</span>
                      <fieldset className="flex gap-1" disabled={!canEdit}>
                        <legend className="sr-only">{FIT_CRITERIA[k]}</legend>
                        {(["yes", "no", "unknown"] as const).map((o) => (
                          <label key={o} className="cursor-pointer">
                            <input type="radio" name={`fit_${k}`} value={o} defaultChecked={cur === o} className="peer sr-only" />
                            <span className="inline-block rounded-full border border-line px-2.5 py-0.5 text-xs text-muted peer-checked:border-accent peer-checked:bg-accent peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-accent/40">
                              {o === "unknown" ? "Unknown" : o === "yes" ? "Yes" : "No"}
                            </span>
                          </label>
                        ))}
                      </fieldset>
                    </li>
                  );
                })}
              </ul>
              {canEdit && <div className="px-6 py-3"><SubmitButton size="sm">Save fit</SubmitButton></div>}
            </ActionForm>
          </Card>

          <Card>
            <CardHeader title="Terms" icon={<FileSignature size={16} />} tile="orange" subtitle="Every version with its effective date. New terms replace old ones from their effective date; history is kept." />
            {!me.is_founder ? (
              <div className="border-t border-line px-6 py-4 text-sm text-muted">
                {inForce ? <>Approved terms in effect since {shortDate(inForce.effective_date)}{inForce.end_date ? ` until ${shortDate(inForce.end_date)}` : ""}. </> : "No approved terms yet. "}
                <span className="inline-flex items-center gap-1"><Lock size={12} /> The commercial details are visible to founders.</span>
              </div>
            ) : agreements.length === 0 ? (
              <Empty title="No terms drafted" />
            ) : (
              <ul className="divide-y divide-line border-t border-line">
                {agreements.map((a) => (
                  <li key={a.id} className="px-6 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">Version {a.version}</span>
                      <LabelBadge map={AGREEMENT_STATUS} value={a.status} />
                      {a === inForce && <Badge tone="good">In effect</Badge>}
                      <span className="ml-auto text-xs text-muted">From {shortDate(a.effective_date)}{a.end_date ? ` to ${shortDate(a.end_date)}` : ""}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted">{AGREEMENT_MODEL[a.model as keyof typeof AGREEMENT_MODEL] ?? a.model} · {terms(a)}</div>
                    <p className="mt-1 whitespace-pre-wrap text-[13px] text-text">{a.terms_summary}</p>
                    <div className="mt-1 text-xs text-faint">
                      Drafted by {who(a.requested_by)}{a.approved_by ? ` · approved by ${who(a.approved_by)} ${dateTime(a.approved_at)}` : ""}
                      {a.document_url && <> · <a href={a.document_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">Document</a></>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {me.is_founder && !pending && (
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">+ Draft {agreements.length ? "new" : ""} terms</summary>
                {me.aal !== "aal2" && <div className="mt-3"><Notice tone="warn">Drafting terms needs two-factor sign-in. Verify in Settings first.</Notice></div>}
                <ActionForm action={proposeAgreement} resetOnSuccess className="mt-3 space-y-3">
                  {hidden("partner_id", id)}
                  <Field label="Model" htmlFor="ag-model"><select id="ag-model" name="model" className={inputClass}><Options map={AGREEMENT_MODEL} /></select></Field>
                  <Field label="How money flows" htmlFor="ag-set"><select id="ag-set" name="settlement" className={inputClass}><Options map={SETTLEMENT} /></select></Field>
                  <div className="grid grid-cols-3 gap-3">
                    <Field label="Commission %" htmlFor="ag-pct" hint="Co-sell only."><input id="ag-pct" name="commission_pct" inputMode="decimal" defaultValue="20" className={inputClass} /></Field>
                    <Field label="Bulk price" htmlFor="ag-bulk" hint="Bulk only."><input id="ag-bulk" name="bulk_price" inputMode="decimal" className={inputClass} /></Field>
                    <Field label="Currency" htmlFor="ag-cur"><select id="ag-cur" name="currency" className={inputClass}><option>USD</option><option>CAD</option></select></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Takes effect" htmlFor="ag-eff"><input id="ag-eff" name="effective_date" type="date" required defaultValue={today} className={inputClass} /></Field>
                    <Field label="Ends" htmlFor="ag-end" hint="Blank = open-ended."><input id="ag-end" name="end_date" type="date" className={inputClass} /></Field>
                  </div>
                  <Field label="Terms in plain words" htmlFor="ag-terms"><textarea id="ag-terms" name="terms_summary" rows={4} required maxLength={4000} className={inputClass} placeholder="What each side does, what's paid, when, and how either side ends it." /></Field>
                  <Field label="Link to the document" htmlFor="ag-doc" hint="Optional. Signing happens outside PULSE."><input id="ag-doc" name="document_url" className={inputClass} placeholder="https://" /></Field>
                  <SubmitButton size="sm">Send for approval</SubmitButton>
                </ActionForm>
              </details>
            )}
            {pending && me.is_founder && (
              <div className="border-t border-line px-6 py-3 text-sm">
                Version {pending.version} is waiting. <Link href="/approvals" className="font-semibold text-accent hover:underline">Open Approvals</Link>
              </div>
            )}
          </Card>

          {me.is_founder && (
            <Card>
              <CardHeader title="Commission owed" icon={<Coins size={16} />} tile="green" subtitle="Confirmed payments on deals credited to this partner, at the co-sell rate in effect on the day each was received. Founders only." />
              {!founderMfa ? (
                <div className="border-t border-line px-6 py-4"><Notice tone="warn">Verify with two-factor sign-in to see commission.</Notice></div>
              ) : !commission || commission.rows.length === 0 ? (
                <Empty title="Nothing collected yet">Payments appear here once they&apos;re confirmed on a deal credited to this partner.</Empty>
              ) : (
                <>
                  <div className="flex flex-wrap gap-6 border-t border-line px-6 py-4">
                    {Object.entries(commission.totals).map(([c, t]) => (
                      <div key={c}>
                        <div className="text-xs text-muted">Owed ({c})</div>
                        <div className="tabular text-2xl font-extrabold text-ink">{t.commission == null ? "—" : money(t.commission, c)}</div>
                        <div className="text-xs text-muted">on {money(t.collected, c)} collected</div>
                      </div>
                    ))}
                  </div>
                  <div className="overflow-x-auto border-t border-line">
                    <table className="w-full min-w-[520px] text-sm">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                          <th className="px-6 py-2 font-medium">Received</th>
                          <th className="px-3 py-2 font-medium">Deal</th>
                          <th className="px-3 py-2 text-right font-medium">Collected</th>
                          <th className="px-3 py-2 font-medium">Terms</th>
                          <th className="px-6 py-2 text-right font-medium">Commission</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {commission.rows.map((r) => (
                          <tr key={r.id}>
                            <td className="tabular px-6 py-2">{shortDate(r.received_on)}</td>
                            <td className="px-3 py-2"><Link href={`/sales/${r.opportunity_id}`} className="hover:text-accent">{r.deal_key} · {r.customer}</Link></td>
                            <td className="tabular px-3 py-2 text-right">{money(r.amount, r.currency)}</td>
                            <td className="px-3 py-2 text-xs text-muted">{r.terms_version ? `v${r.terms_version} · ${r.settlement === "co_sell" ? `${Math.round((r.commission_rate ?? 0) * 1000) / 10}%` : SETTLEMENT[r.settlement as keyof typeof SETTLEMENT]}` : "No terms in effect"}</td>
                            <td className="tabular px-6 py-2 text-right">{r.commission == null ? "—" : money(r.commission, r.currency)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="border-t border-line px-6 py-3 text-xs text-faint">A calculation, not a payout. Paying a partner happens outside PULSE.</p>
                </>
              )}
            </Card>
          )}

          <CreditedDeals deals={deals} href={`/sales?partner=${id}`} what="partner" />
          <LinkedTasks tasks={tasks} linkType="partner" linkId={id} people={people} canAssign={me.is_founder} meId={me.person_id} businessId={p.business_id} />
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Details" />
            <div className="border-t border-line px-6 py-4">
              <KeyValue
                items={[
                  { label: "Pilot", value: p.pilot_start ? `${shortDate(p.pilot_start)} – ${p.pilot_end ? shortDate(p.pilot_end) : "open"}` : "Not started" },
                  { label: "Agents", value: p.agents_reported == null ? "Unknown" : `${n(p.agents_reported)} ${p.agents_verified ? "(verified)" : "(their count, not verified)"}` },
                  { label: "Contact", value: [p.contact_name, p.contact_email, p.contact_phone].filter(Boolean).join(" · ") || "—" },
                  { label: "Customer record", value: account ? <Link href={`/customers/${account.id}`} className="text-accent hover:underline">{account.name}</Link> : "—" },
                  { label: "Workshops hosted", value: hosted.length ? `${hosted.length} · last ${shortDate(hosted[0].starts_at.slice(0, 10))}` : "None" },
                ]}
              />
              {p.notes && <p className="mt-3 whitespace-pre-wrap text-sm text-muted">{p.notes}</p>}
            </div>
            {canEdit && (
              <details className="border-t border-line px-6 py-4">
                <summary className="cursor-pointer text-sm font-semibold text-accent">Edit partner</summary>
                <ActionForm action={updatePartner} className="mt-3 space-y-3">
                  {hidden("id", id)}
                  <Field label="Name" htmlFor="ep-name"><input id="ep-name" name="name" defaultValue={p.name} required maxLength={200} className={inputClass} /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Type" htmlFor="ep-kind"><select id="ep-kind" name="kind" defaultValue={p.kind} className={inputClass}><Options map={PARTNER_KINDS} /></select></Field>
                    <Field label="Status" htmlFor="ep-status" hint="Pilot and Active need approved terms."><select id="ep-status" name="status" defaultValue={p.status} className={inputClass}><Options map={PARTNER_STATUS} /></select></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Pilot starts" htmlFor="ep-ps"><input id="ep-ps" name="pilot_start" type="date" defaultValue={p.pilot_start ?? ""} className={inputClass} /></Field>
                    <Field label="Pilot ends" htmlFor="ep-pe"><input id="ep-pe" name="pilot_end" type="date" defaultValue={p.pilot_end ?? ""} className={inputClass} /></Field>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Agents in their network" htmlFor="ep-ag"><input id="ep-ag" name="agents_reported" inputMode="numeric" defaultValue={p.agents_reported ?? ""} className={inputClass} /></Field>
                    <label className="flex items-end gap-2 pb-2 text-sm text-text"><input type="checkbox" name="agents_verified" defaultChecked={p.agents_verified} /> We verified it</label>
                  </div>
                  <Field label="Contact name" htmlFor="ep-cn"><input id="ep-cn" name="contact_name" defaultValue={p.contact_name ?? ""} maxLength={200} className={inputClass} /></Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Email" htmlFor="ep-ce"><input id="ep-ce" name="contact_email" type="email" defaultValue={p.contact_email ?? ""} className={inputClass} /></Field>
                    <Field label="Phone" htmlFor="ep-cp"><input id="ep-cp" name="contact_phone" defaultValue={p.contact_phone ?? ""} maxLength={50} className={inputClass} /></Field>
                  </div>
                  <Field label="Customer record" htmlFor="ep-acc" hint="If they're also a customer.">
                    <select id="ep-acc" name="account_id" defaultValue={p.account_id ?? ""} className={inputClass}>
                      <option value="">None</option>
                      {crm.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </Field>
                  {me.is_founder && (
                    <Field label="Owner" htmlFor="ep-owner"><select id="ep-owner" name="owner_person_id" defaultValue={p.owner_person_id ?? ""} className={inputClass}><PersonOptions people={people} /></select></Field>
                  )}
                  <Field label="Notes" htmlFor="ep-notes"><textarea id="ep-notes" name="notes" rows={3} defaultValue={p.notes ?? ""} className={inputClass} /></Field>
                  <SubmitButton size="sm">Save</SubmitButton>
                </ActionForm>
              </details>
            )}
          </Card>
          {p.agreement_status !== "approved" && (
            <Notice tone="plan" title="Not live yet">
              This partner can&apos;t move to Pilot or Active until a founder approves terms with an effective date. Nothing here signs, sends or pays anything.
            </Notice>
          )}
        </div>
      </div>
    </>
  );
}
