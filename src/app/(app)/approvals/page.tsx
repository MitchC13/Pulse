import { Stamp } from "lucide-react";
import type { Metadata } from "next";
import { requireMember } from "@/lib/auth";
import { getPeople } from "@/lib/data";
import { supabaseServer } from "@/lib/supabase/server";
import { dateTime, shortDate, usd } from "@/lib/format";
import { Badge, Card, CardHeader, Empty, Field, Notice, PageHeader, inputClass } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { decideApproval } from "../actions";
import { decidePayment } from "../crm-actions";
import { getCrm } from "@/lib/crm";
import { PAYMENT_METHODS } from "@/lib/crm-labels";
import { money } from "@/components/crm-bits";
import Link from "next/link";

export const metadata: Metadata = { title: "Approvals" };

type Approval = {
  id: string; kind: string; title: string; entity_type: string; entity_id: string; payload: Record<string, unknown>; payload_hash: string;
  old_values: Record<string, unknown> | null; impact: string | null; status: string; requested_by: string | null; requested_at: string;
  expires_at: string; decided_by: string | null; decided_at: string | null; decision_note: string | null;
};

const STATUS_TONE: Record<string, "warn" | "good" | "danger" | "muted"> = { pending: "warn", executed: "good", approved: "good", rejected: "danger", expired: "muted", failed: "danger" };

export default async function ApprovalsPage() {
  const me = await requireMember();
  const supabase = await supabaseServer();
  const [{ data }, people] = await Promise.all([
    supabase.from("pulse_approvals").select("*").order("requested_at", { ascending: false }).limit(100),
    getPeople(),
  ]);
  const rows = (data ?? []) as Approval[];
  const pending = rows.filter((r) => r.status === "pending");
  const decided = rows.filter((r) => r.status !== "pending");
  const who = (id: string | null) => people.find((p) => p.id === id)?.name ?? "—";

  return (
    <>
      <PageHeader
        icon={<Stamp />}
        title="Approvals"
        subtitle={
          me.is_founder
            ? "Pricing, budgets, partner terms and other controlled changes. You approve exactly what you see: if the request changes, it must be reviewed again."
            : "Requests you've made. Founders decide; you're notified of the outcome."
        }
      />
      {me.is_founder && <PaymentsToConfirm />}
      <Card className="mb-6">
        <CardHeader title="Waiting for a decision" subtitle={`${pending.length} pending`} />
        {pending.length === 0 ? (
          <Empty title="Nothing waiting">{me.is_founder ? "New price proposals and other requests land here." : "You have no open requests."}</Empty>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {pending.map((a) => (
              <li key={a.id} className="grid gap-5 px-6 py-5 lg:grid-cols-[1fr_340px]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="warn">Pending</Badge>
                    <Badge tone="muted">{a.kind.replaceAll("_", " ")}</Badge>
                    <span className="text-xs text-faint">Requested by {who(a.requested_by)} · {dateTime(a.requested_at)} · expires {shortDate(a.expires_at.slice(0, 10))}</span>
                  </div>
                  <h3 className="mt-2 text-[15px] font-semibold text-text">{a.title}</h3>
                  <Diff kind={a.kind} payload={a.payload} old={a.old_values} extra={a.kind === "partner_agreement" ? <AgreementText id={String(a.payload.agreement_id ?? "")} partnerId={String(a.payload.partner_id ?? "")} /> : a.kind === "budget" ? <BudgetLink type={String(a.payload.entity_type)} id={String(a.payload.entity_id)} /> : null} />
                  {a.impact && <p className="mt-3 text-xs text-muted">{a.impact}</p>}
                </div>
                {me.is_founder ? (
                  <div className="space-y-3 rounded-2xl border border-line bg-[#f8f7fe] p-5">
                    <ActionForm action={decideApproval} className="space-y-3">
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="payload_hash" value={a.payload_hash} />
                      <Field label="Note" htmlFor={`note-${a.id}`} hint="Required when rejecting.">
                        <textarea id={`note-${a.id}`} name="note" rows={2} className={inputClass} />
                      </Field>
                      <div className="flex gap-2">
                        <button name="decision" value="reject" className="h-10 flex-1 rounded-full border border-line-strong bg-surface text-sm font-semibold text-danger hover:bg-danger-soft">
                          Reject
                        </button>
                        <button name="decision" value="approve" className="h-10 flex-1 rounded-full bg-brand glow text-sm font-semibold text-white hover:opacity-95">
                          Approve
                        </button>
                      </div>
                    </ActionForm>
                    <p className="text-[11px] text-faint">Approving applies the change immediately and records who approved what, when.</p>
                  </div>
                ) : (
                  <Notice tone="accent">With the founders.</Notice>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Decided" />
        {decided.length === 0 ? (
          <Empty title="No decisions yet" />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {decided.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start gap-3 px-6 py-3.5">
                <Badge tone={STATUS_TONE[a.status] ?? "muted"}>{a.status === "executed" ? "Approved" : a.status}</Badge>
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-text">{a.title}</div>
                  <div className="mt-0.5 text-xs text-faint">
                    {a.decided_by ? `${who(a.decided_by)} · ${dateTime(a.decided_at)}` : `Requested ${dateTime(a.requested_at)}`}
                    {a.decision_note && <> · “{a.decision_note}”</>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

type Fmt = "money" | "date" | "rate" | "text";
const DIFF_ROWS: Record<string, [string, string, Fmt][]> = {
  offer_price_version: [["Price", "price_usd", "money"], ["Billing", "billing", "text"], ["Effective", "effective_date", "date"], ["Version", "version", "text"]],
  budget: [["Amount", "amount", "money"], ["Per", "period", "text"], ["Effective", "effective_date", "date"]],
  partner_agreement: [
    ["Model", "model", "text"], ["Money flow", "settlement", "text"], ["Commission", "commission_rate", "rate"], ["Bulk price", "bulk_price", "money"],
    ["Effective", "effective_date", "date"], ["Ends", "end_date", "date"], ["Version", "version", "text"],
  ],
};
const WORDS: Record<string, string> = { monthly: "month", total: "whole campaign / event", co_sell: "co-sell commission", bulk: "bulk price", none: "none" };

function Diff({ kind, payload, old, extra }: { kind: string; payload: Record<string, unknown>; old: Record<string, unknown> | null; extra?: React.ReactNode }) {
  const spec = DIFF_ROWS[kind];
  if (!spec) return null;
  const currency = (row: Record<string, unknown> | null) => String(row?.currency ?? payload.currency ?? "USD");
  const fmt = (f: Fmt, v: unknown, row: Record<string, unknown> | null) => {
    if (v === null || v === undefined || v === "") return "—";
    if (f === "money") return kind === "offer_price_version" ? usd(Number(v), { cents: Number(v) % 1 !== 0 }) : money(Number(v), currency(row));
    if (f === "date") return shortDate(String(v));
    if (f === "rate") return `${Math.round(Number(v) * 1000) / 10}%`;
    return WORDS[String(v)] ?? String(v).replaceAll("_", " ");
  };
  return (
    <>
      {kind !== "offer_price_version" && <div className="mt-2 text-xs text-muted">{kind === "budget" ? `For ${String(payload.entity_type)} “${String(payload.name ?? "")}”` : `With ${String(payload.partner ?? "")}`}</div>}
      <table className="mt-3 w-full max-w-md text-[13px]">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
            <th className="py-1 font-medium"></th>
            <th className="py-1 font-medium">{old ? "Current" : ""}</th>
            <th className="py-1 font-medium">Requested</th>
          </tr>
        </thead>
        <tbody>
          {spec.map(([label, key, f]) => {
            const a = old ? fmt(f, old[key], old) : "";
            const b = fmt(f, payload[key], payload);
            return (
              <tr key={key}>
                <td className="py-1 pr-3 text-muted">{label}</td>
                <td className="py-1 pr-3 tabular text-muted">{a}</td>
                <td className={`py-1 tabular font-medium ${old && a !== b ? "text-accent" : "text-text"}`}>{b}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {extra}
    </>
  );
}

/** Payments sales recorded; they count only once a founder (with two-factor sign-in) confirms them. */
async function PaymentsToConfirm() {
  const crm = await getCrm();
  const rows = crm.collections.filter((c) => c.status === "unconfirmed").sort((a, b) => a.created_at.localeCompare(b.created_at));
  return (
    <Card className="mb-6" id="payments">
      <CardHeader title="Payments to confirm" subtitle={rows.length ? `${rows.length} recorded by sales. Check them against the processor or bank before confirming.` : "Recorded payments land here."} />
      {rows.length === 0 ? (
        <Empty title="Nothing to confirm" />
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {rows.map((c) => {
            const a = crm.accountById.get(c.account_id);
            const e = c.engagement_id ? crm.engagements.find((x) => x.id === c.engagement_id) : null;
            return (
              <li key={c.id} className="grid gap-5 px-6 py-5 lg:grid-cols-[1fr_340px]">
                <div className="min-w-0">
                  <div className="tabular text-2xl font-extrabold tracking-[-0.03em] text-ink">{money(c.amount, c.currency)}</div>
                  <div className="mt-1 text-sm text-text">
                    {a ? <Link href={`/customers/${a.id}?tab=money`} className="font-semibold hover:text-accent">{a.name}</Link> : "Customer"}
                    {e && <> · {crm.offerById.get(e.offer_id)?.name ?? e.offer_id} (sold for {money(e.sold_amount, e.currency)})</>}
                  </div>
                  <div className="mt-1 text-xs text-faint">
                    Received {shortDate(c.received_on)} · {c.method ? PAYMENT_METHODS[c.method] : "—"}
                    {c.reference ? ` · ref ${c.reference}` : ""} · entered by {c.entered_by ? crm.personById.get(c.entered_by)?.name ?? "—" : "—"} {dateTime(c.created_at)}
                  </div>
                  {c.note && <p className="mt-2 text-xs text-muted">“{c.note}”</p>}
                </div>
                <div className="rounded-2xl border border-line bg-[#f8f7fe] p-5">
                  <ActionForm action={decidePayment} className="space-y-3">
                    <input type="hidden" name="id" value={c.id} />
                    <Field label="Note" htmlFor={`pnote-${c.id}`} hint="Required when rejecting.">
                      <input id={`pnote-${c.id}`} name="note" className={inputClass} />
                    </Field>
                    <div className="flex gap-2">
                      <button name="decision" value="reject" className="h-10 flex-1 rounded-full border border-line-strong bg-surface text-sm font-semibold text-danger hover:bg-danger-soft">
                        Reject
                      </button>
                      <button name="decision" value="confirm" className="h-10 flex-1 rounded-full bg-brand glow text-sm font-semibold text-white hover:opacity-95">
                        Confirm
                      </button>
                    </div>
                  </ActionForm>
                  <p className="mt-2 text-[11px] text-faint">Confirming also completes the customer&apos;s “payment received” onboarding step. Nothing is posted to accounting.</p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/** The plain-words terms a founder is approving, read from the agreement itself. */
async function AgreementText({ id, partnerId }: { id: string; partnerId: string }) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("pulse_partner_agreements").select("terms_summary,document_url").eq("id", id).maybeSingle();
  if (!data) return null;
  return (
    <div className="mt-3 max-w-xl rounded-xl border border-line bg-canvas/50 p-3 text-[13px] text-text">
      <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-faint">Terms</div>
      <p className="whitespace-pre-wrap">{data.terms_summary}</p>
      <div className="mt-2 text-xs">
        <Link href={`/partners/${partnerId}`} className="text-accent hover:underline">Open partner</Link>
        {data.document_url && <> · <a href={data.document_url} target="_blank" rel="noreferrer" className="text-accent hover:underline">Document</a></>}
      </div>
    </div>
  );
}

function BudgetLink({ type, id }: { type: string; id: string }) {
  const href = type === "campaign" ? `/marketing/campaigns/${id}` : type === "event" ? `/events/${id}` : null;
  return href ? <Link href={href} className="mt-2 inline-block text-xs text-accent hover:underline">Open the {type}</Link> : null;
}
