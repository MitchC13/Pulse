import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ChevronLeft } from "lucide-react";
import { requireMember } from "@/lib/auth";
import { getOffers, getPeople, getWorkGraph } from "@/lib/data";
import { dateTime, shortDate, todayISO } from "@/lib/format";
import { Badge, BusinessBadge, ButtonLink, Card, CardHeader, Field, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { TaskList } from "@/components/task-bits";
import { BILLING_LABEL, VersionStatus, priceText } from "@/components/offer-bits";
import { proposeOfferVersion, submitOfferVersion } from "../../actions";

export async function generateMetadata({ params }: PageProps<"/offers/[id]">): Promise<Metadata> {
  const { id } = await params;
  const { offers } = await getOffers();
  return { title: offers.find((o) => o.id === id)?.name ?? "Offer" };
}

const ROUTE_LABEL: Record<string, string> = { ascension: "Ascends to", upsell: "Upsell", credit: "Credit toward", feeds: "Feeds", tooling: "Tooling" };

export default async function OfferPage({ params }: PageProps<"/offers/[id]">) {
  const me = await requireMember();
  const { id } = await params;
  const [{ offers, routes }, people, { tasks }] = await Promise.all([getOffers(), getPeople(), getWorkGraph()]);
  const o = offers.find((x) => x.id === id);
  if (!o) notFound();
  const name = (oid: string) => offers.find((x) => x.id === oid)?.name ?? oid;
  const out = routes.filter((r) => r.from_offer_id === o.id);
  const inc = routes.filter((r) => r.to_offer_id === o.id);
  const linked = tasks.filter((t) => t.offer_id === o.id);
  const canPropose = ["founder", "marketing", "sales"].includes(me.role);
  const person = (pid: string | null) => people.find((p) => p.id === pid)?.name ?? "—";
  const hasPending = o.versions.some((v) => v.approval_status === "pending");

  return (
    <>
      <Link href="/offers" className="mb-4 inline-flex items-center gap-1 text-xs text-muted hover:text-text">
        <ChevronLeft size={14} /> Offers
      </Link>
      <PageHeader
        eyebrow={<span className="inline-flex items-center gap-2"><span className="font-mono">{o.id}</span><BusinessBadge id={o.business_id} /></span>}
        title={o.name}
        subtitle={o.icp ?? undefined}
        actions={<ButtonLink href={`/work/new?offer=${o.id}`} size="sm">New linked task</ButtonLink>}
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Price history" subtitle="Versions are immutable once submitted. A new price is a new version with an effective date." />
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] uppercase tracking-wide text-faint">
                    <th className="px-6 py-2 font-medium">Version</th>
                    <th className="px-3 py-2 font-medium">Price</th>
                    <th className="px-3 py-2 font-medium">Effective</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-6 py-2 font-medium"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {o.versions.map((v) => (
                    <tr key={v.id} className={v.id === o.current?.id ? "bg-good-soft/30" : undefined}>
                      <td className="px-6 py-3 align-top">
                        <div className="font-medium">v{v.version}</div>
                        {v.id === o.current?.id && <div className="text-[11px] text-good">In effect</div>}
                      </td>
                      <td className="px-3 py-3 align-top tabular">{priceText(v)}</td>
                      <td className="px-3 py-3 align-top">{shortDate(v.effective_date)}</td>
                      <td className="px-3 py-3 align-top">
                        <VersionStatus status={v.approval_status} />
                        {v.approved_at && <div className="mt-1 text-[11px] text-faint">{dateTime(v.approved_at)}</div>}
                        {v.note && <div className="mt-1 max-w-xs text-[11px] text-muted">{v.note}</div>}
                      </td>
                      <td className="px-6 py-3 text-right align-top">
                        {v.approval_status === "draft" && canPropose && (
                          <ActionForm action={submitOfferVersion} className="space-y-1">
                            <input type="hidden" name="version_id" value={v.id} />
                            <SubmitButton size="sm" variant="secondary" pendingLabel="…">Submit for approval</SubmitButton>
                          </ActionForm>
                        )}
                        {v.approval_status === "pending" && (
                          me.is_founder ? <Link href="/approvals" className="text-xs font-medium text-accent hover:underline">Review</Link> : <span className="text-xs text-faint">With founders</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card>
            <CardHeader title="Propose a price change" subtitle="Creates a new dated version and sends it to the founders. Nothing changes until it's approved." />
            <div className="p-5">
              {!canPropose ? (
                <Notice tone="accent">Founders, marketing and sales can propose price changes.</Notice>
              ) : (
                <ActionForm action={proposeOfferVersion} resetOnSuccess className="space-y-4">
                  {hasPending && <Notice tone="warn">A version is already awaiting approval. You can still propose another; founders see both.</Notice>}
                  <input type="hidden" name="offer_id" value={o.id} />
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="New price (USD)" htmlFor="price" hint="Leave blank if unknown.">
                      <input id="price" name="price" type="number" min={0} step="0.01" className={inputClass} />
                    </Field>
                    <Field label="Billing" htmlFor="billing">
                      <select id="billing" name="billing" defaultValue={o.billing} className={inputClass}>
                        {Object.entries(BILLING_LABEL).map(([k, l]) => (
                          <option key={k} value={k}>{k.replace("_", " ")} ({l})</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Effective from" htmlFor="effective_date">
                      <input id="effective_date" name="effective_date" type="date" min={todayISO()} required className={inputClass} />
                    </Field>
                  </div>
                  <Field label="Reason" htmlFor="note">
                    <textarea id="note" name="note" rows={2} required className={inputClass} placeholder="Why the change, and who it affects." />
                  </Field>
                  <div className="flex justify-end">
                    <SubmitButton pendingLabel="Sending…">Send for approval</SubmitButton>
                  </div>
                </ActionForm>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Linked work" subtitle="Tasks attached to this offer." />
            <TaskList tasks={linked} empty="No tasks linked yet." />
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <dl className="divide-y divide-line border-t border-line text-sm">
              <Row label="Billing">{o.billing.replace("_", " ")}</Row>
              <Row label="Lifecycle">{o.lifecycle}</Row>
              <Row label="Owner">{person(o.owner_person_id)}</Row>
            </dl>
            {o.deliverables && (
              <div className="border-t border-line px-6 py-4">
                <div className="text-[11px] font-medium uppercase tracking-wide text-faint">Deliverables</div>
                <p className="mt-1 whitespace-pre-wrap text-[13px] text-text">{o.deliverables}</p>
              </div>
            )}
          </Card>
          <Card>
            <CardHeader title="Customer journey" subtitle="How this offer connects to others." action={<Link href="/ecosystem" className="text-xs font-medium text-accent hover:underline">Map</Link>} />
            <ul className="divide-y divide-line border-t border-line">
              {inc.map((r) => (
                <li key={r.id} className="px-6 py-2.5 text-[13px]">
                  <Link href={`/offers/${r.from_offer_id}`} className="font-medium hover:underline">{name(r.from_offer_id)}</Link>
                  <span className="mx-1.5 text-faint">→ here</span>
                  <Badge tone="muted">{r.label}</Badge>
                  {r.rule && <div className="mt-1 text-[11px] text-muted">{r.rule}</div>}
                </li>
              ))}
              {out.map((r) => (
                <li key={r.id} className="px-6 py-2.5 text-[13px]">
                  <span className="text-faint">{ROUTE_LABEL[r.kind] ?? r.kind}</span> <ArrowRight size={11} className="inline text-faint" />{" "}
                  <Link href={`/offers/${r.to_offer_id}`} className="font-medium hover:underline">{name(r.to_offer_id)}</Link>
                  <div className="mt-0.5"><Badge tone="muted">{r.label}</Badge></div>
                  {r.rule && <div className="mt-1 text-[11px] text-muted">{r.rule}</div>}
                </li>
              ))}
              {!inc.length && !out.length && <li className="px-6 py-4 text-sm text-muted">No routes defined.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-6 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-right text-[13px] capitalize text-text">{children}</dd>
    </div>
  );
}
