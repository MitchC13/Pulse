import type { Metadata } from "next";
import Link from "next/link";
import { FileSignature, Handshake, Plus, Sparkles, UsersRound } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getPeople } from "@/lib/data";
import { getAttributionCounts, getPartners } from "@/lib/ops";
import { AGREEMENT_STATUS, PARTNER_FLOW, PARTNER_KINDS, PARTNER_STATUS, fitScore } from "@/lib/ops-labels";
import { shortDate } from "@/lib/format";
import { Avatar, Card, CardHeader, Empty, Field, FounderOnlyBadge, Notice, PageHeader, Segmented, Stat, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PersonOptions } from "@/components/crm-bits";
import { DealCount, LabelBadge, Options, n } from "@/components/ops-bits";
import { createPartner } from "../ops-actions";

export const metadata: Metadata = { title: "Partners" };

export default async function PartnersPage({ searchParams }: PageProps<"/partners">) {
  const me = await requireMember();
  const sp = await searchParams;
  const status = typeof sp.status === "string" && sp.status in PARTNER_STATUS ? sp.status : "";
  const [partners, people, counts] = await Promise.all([getPartners(), getPeople(), getAttributionCounts()]);
  const canAdd = me.is_founder || me.role === "sales" || me.role === "technology";
  const list = status ? partners.filter((p) => p.status === status) : partners.filter((p) => p.status !== "ended");
  const inPilot = partners.filter((p) => p.status === "pilot");
  const pendingTerms = partners.filter((p) => p.agreement_status === "pending");
  const credited = partners.reduce((a, p) => a + (counts.partner[p.id]?.deals ?? 0), 0);
  const wonCredited = partners.reduce((a, p) => a + (counts.partner[p.id]?.won ?? 0), 0);
  const verifiedAgents = partners.filter((p) => p.agents_verified && p.agents_reported != null);
  const who = (id: string | null) => people.find((p) => p.id === id)?.name ?? "—";

  return (
    <>
      <PageHeader
        icon={<Handshake />}
        title="Partners"
        subtitle="Brokerages and teams we pilot with: how well they fit, the terms a founder approved, and the deals they bring. No agreement counts as signed until its terms are approved here."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Partners" value={partners.filter((p) => p.status !== "ended").length} icon={<Handshake size={17} />} tile="violet" sub={`${partners.filter((p) => ["prospect", "discovery", "negotiating"].includes(p.status)).length} still in conversation`} />
        <Stat label="Pilots running" value={inPilot.length} icon={<Sparkles size={17} />} tile="pink" sub={inPilot[0] ? `${inPilot[0].name}${inPilot[0].pilot_end ? ` until ${shortDate(inPilot[0].pilot_end)}` : ""}` : "None yet"} href="/partners?status=pilot" />
        <Stat label="Terms waiting" value={pendingTerms.length} icon={<FileSignature size={17} />} tile="orange" sub="Approved in Approvals by a founder" href={me.is_founder ? "/approvals" : undefined} />
        <Stat label="Deals from partners" value={credited} icon={<UsersRound size={17} />} tile="green" sub={`${wonCredited} won · ${verifiedAgents.reduce((a, p) => a + (p.agents_reported ?? 0), 0)} verified agents in partner networks`} />
      </div>

      <div className="mb-5">
        <Segmented
          label="Partner status"
          items={[
            { label: "Current", href: "/partners", active: !status },
            ...PARTNER_FLOW.map((s) => ({ label: PARTNER_STATUS[s].label, href: `/partners?status=${s}`, active: status === s, count: partners.filter((p) => p.status === s).length })),
          ]}
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardHeader title={status ? PARTNER_STATUS[status].label : "Current partners"} subtitle="Fit is scored against the 8 criteria in the operating manual. Unassessed criteria aren't counted as no." />
          {list.length === 0 ? (
            <Empty title="No partners here">{canAdd ? "Add the brokerages you're talking to." : undefined}</Empty>
          ) : (
            <div className="overflow-x-auto border-t border-line">
              <table className="w-full min-w-[680px] text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                    <th className="px-6 py-2 font-medium">Partner</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Fit</th>
                    <th className="px-3 py-2 font-medium">Terms</th>
                    <th className="px-3 py-2 text-right font-medium">Agents</th>
                    <th className="px-3 py-2 font-medium">Deals</th>
                    <th className="px-6 py-2 font-medium">Owner</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {list.map((p) => {
                    const f = fitScore(p.fit);
                    const cnt = counts.partner[p.id];
                    return (
                      <tr key={p.id}>
                        <td className="px-6 py-3">
                          <Link href={`/partners/${p.id}`} className="font-semibold text-text hover:text-accent">{p.name}</Link>
                          {p.restricted && <span className="ml-2 align-middle"><FounderOnlyBadge /></span>}
                          <div className="text-xs text-muted">{PARTNER_KINDS[p.kind as keyof typeof PARTNER_KINDS] ?? p.kind}{p.pilot_start ? ` · pilot ${shortDate(p.pilot_start)}–${shortDate(p.pilot_end)}` : ""}</div>
                        </td>
                        <td className="px-3 py-3"><LabelBadge map={PARTNER_STATUS} value={p.status} /></td>
                        <td className="tabular px-3 py-3 text-xs">{f.assessed === 0 ? <span className="text-faint">Not assessed</span> : <><span className="font-semibold text-ink">{f.yes}/{f.total}</span>{f.assessed < f.total && <span className="text-faint"> ({f.total - f.assessed} unknown)</span>}</>}</td>
                        <td className="px-3 py-3"><LabelBadge map={AGREEMENT_STATUS} value={p.agreement_status} /></td>
                        <td className="tabular px-3 py-3 text-right text-xs">{n(p.agents_reported)}{p.agents_reported != null && !p.agents_verified && <span className="text-faint"> (their count)</span>}</td>
                        <td className="px-3 py-3 text-xs text-muted"><DealCount n={cnt?.deals ?? 0} won={cnt?.won ?? 0} href={`/sales?partner=${p.id}`} /></td>
                        <td className="px-6 py-3"><span className="inline-flex items-center gap-1.5 text-xs"><Avatar name={who(p.owner_person_id)} size={18} />{who(p.owner_person_id)}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <div className="space-y-6">
          {canAdd ? (
            <Card>
              <CardHeader title="Add a partner" icon={<Plus size={16} />} tile="violet" />
              <ActionForm action={createPartner} className="space-y-3 border-t border-line px-6 py-4">
                <Field label="Name" htmlFor="p-name"><input id="p-name" name="name" required maxLength={200} className={inputClass} placeholder="e.g. Northshore Mortgage Group" /></Field>
                <Field label="Type" htmlFor="p-kind"><select id="p-kind" name="kind" className={inputClass}><Options map={PARTNER_KINDS} /></select></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Contact" htmlFor="p-cn"><input id="p-cn" name="contact_name" maxLength={200} className={inputClass} /></Field>
                  <Field label="Email" htmlFor="p-ce"><input id="p-ce" name="contact_email" type="email" className={inputClass} /></Field>
                </div>
                <Field label="Agents they say they have" htmlFor="p-ag" hint="Blank if unknown."><input id="p-ag" name="agents_reported" inputMode="numeric" className={inputClass} /></Field>
                {me.is_founder && (
                  <Field label="Owner" htmlFor="p-owner"><select id="p-owner" name="owner_person_id" defaultValue={me.person_id} className={inputClass}><PersonOptions people={people} /></select></Field>
                )}
                <SubmitButton>Add partner</SubmitButton>
              </ActionForm>
            </Card>
          ) : (
            <Notice tone="accent" title="View only">Founders, sales and technology add partners.</Notice>
          )}
          <Notice tone="plan" title="How a pilot starts">
            Score the fit, then a founder drafts terms (model, commission or bulk price, effective date). A founder (normally Olivia) approves them in Approvals with two-factor sign-in. Only then can the partner move to Pilot. Commission owed is visible to founders only.
          </Notice>
        </div>
      </div>
    </>
  );
}
