import Link from "next/link";
import { Handshake, ListChecks, Wallet } from "lucide-react";
import type { OpportunityView } from "@/lib/crm";
import type { BadgeTone } from "@/lib/crm-labels";
import { budgetInForce, type BudgetRow } from "@/lib/ops-labels";
import type { Person, TaskView } from "@/lib/data";
import { shortDate, todayISO } from "@/lib/format";
import { Badge, Card, CardHeader, Empty, Field, Notice, inputClass } from "./ui";
import { ActionForm, SubmitButton } from "./action-form";
import { DealCard, PersonOptions, money } from "./crm-bits";
import { TaskList, byUrgency } from "./task-bits";
import { createLinkedTask, proposeBudget } from "@/app/(app)/ops-actions";

export function LabelBadge({ map, value }: { map: Record<string, { label: string; tone: BadgeTone; hint?: string }>; value: string }) {
  const m = map[value];
  return <Badge tone={m?.tone ?? "muted"} title={m?.hint}>{m?.label ?? value}</Badge>;
}

/** Options for a <select> from a label map. */
export function Options({ map }: { map: Record<string, string | { label: string }> }) {
  return (
    <>
      {Object.entries(map).map(([k, v]) => (
        <option key={k} value={k}>{typeof v === "string" ? v : v.label}</option>
      ))}
    </>
  );
}

export const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;

/** Small count with a link to the deals behind it. */
export function DealCount({ n, won, href }: { n: number; won: number; href?: string }) {
  const body = (
    <span className="tabular">
      {n} deal{n === 1 ? "" : "s"}
      {won > 0 && <span className="text-good"> · {won} won</span>}
    </span>
  );
  return href && n > 0 ? <Link href={href} className="hover:text-accent hover:underline">{body}</Link> : body;
}

/** Approved budget in force, anything pending, history, and a form to ask for a new one. */
export function BudgetPanel({
  entityType, entityId, rows, currency, canPropose, periodChoice, currencyChoice,
}: { entityType: "campaign" | "event"; entityId: string; rows: BudgetRow[]; currency: "USD" | "CAD"; canPropose: boolean; periodChoice: boolean; currencyChoice?: boolean }) {
  const today = todayISO();
  const { current, upcoming, pending } = budgetInForce(rows, today);
  const label = (b: BudgetRow) => `${money(b.amount, b.currency)}${b.period === "monthly" ? " / month" : " total"}`;
  return (
    <Card>
      <CardHeader title="Budget" icon={<Wallet size={16} />} tile="green" subtitle="Approved by a founder, from an effective date. PULSE never spends money itself." />
      <div className="space-y-3 border-t border-line px-6 py-4 text-sm">
        {current ? (
          <div>
            <div className="tabular text-2xl font-extrabold tracking-[-0.03em] text-ink">{label(current)}</div>
            <div className="text-xs text-muted">Approved, in effect since {shortDate(current.effective_date)}</div>
          </div>
        ) : (
          <div className="text-muted">{upcoming ? "No budget in effect yet." : "No approved budget yet."}</div>
        )}
        {upcoming && <Notice tone="plan" title={`From ${shortDate(upcoming.effective_date)}`}>{label(upcoming)} (approved)</Notice>}
        {pending && <Notice tone="warn" title="Waiting for approval">{label(pending)} from {shortDate(pending.effective_date)}{pending.note ? ` · “${pending.note}”` : ""}</Notice>}
      </div>
      {rows.length > 0 && (
        <details className="border-t border-line px-6 py-3">
          <summary className="cursor-pointer text-xs font-semibold text-muted">History ({rows.length})</summary>
          <ul className="mt-2 space-y-1 text-xs">
            {rows.map((b) => (
              <li key={b.id} className="flex justify-between gap-2">
                <span className="tabular">{label(b)} from {shortDate(b.effective_date)}</span>
                <Badge tone={b.status === "approved" ? "good" : b.status === "pending" ? "warn" : "danger"}>{b.status}</Badge>
              </li>
            ))}
          </ul>
        </details>
      )}
      {canPropose && !pending && (
        <details className="border-t border-line px-6 py-4">
          <summary className="cursor-pointer text-sm font-semibold text-accent">{current || upcoming ? "+ Ask for a budget change" : "+ Ask for a budget"}</summary>
          <ActionForm action={proposeBudget} resetOnSuccess className="mt-3 space-y-3">
            {hidden("entity_type", entityType)}
            {hidden("entity_id", entityId)}
            {!currencyChoice && hidden("currency", currency)}
            <div className={periodChoice || currencyChoice ? "grid grid-cols-2 gap-3" : ""}>
              <Field label={currencyChoice ? "Amount" : `Amount (${currency})`} htmlFor={`b-amt-${entityId}`}>
                <input id={`b-amt-${entityId}`} name="amount" inputMode="decimal" required className={inputClass} placeholder="0" />
              </Field>
              {periodChoice && (
                <Field label="Per" htmlFor={`b-per-${entityId}`}>
                  <select id={`b-per-${entityId}`} name="period" className={inputClass} defaultValue="monthly">
                    <option value="monthly">Month</option>
                    <option value="total">Whole campaign</option>
                  </select>
                </Field>
              )}
              {currencyChoice && (
                <Field label="Currency" htmlFor={`b-cur-${entityId}`}>
                  <select id={`b-cur-${entityId}`} name="currency" className={inputClass} defaultValue={currency}>
                    <option>CAD</option>
                    <option>USD</option>
                  </select>
                </Field>
              )}
            </div>
            <Field label="Takes effect" htmlFor={`b-eff-${entityId}`}>
              <input id={`b-eff-${entityId}`} name="effective_date" type="date" required defaultValue={today} className={inputClass} />
            </Field>
            <Field label="Why" htmlFor={`b-note-${entityId}`}>
              <input id={`b-note-${entityId}`} name="note" maxLength={1000} className={inputClass} placeholder="What this pays for" />
            </Field>
            <SubmitButton size="sm">Send for approval</SubmitButton>
          </ActionForm>
        </details>
      )}
    </Card>
  );
}

/** Tasks tied to a partner, campaign, event or tool, with a quick way to add one. */
export function LinkedTasks({
  tasks, linkType, linkId, people, canAssign, meId, businessId, title = "Tasks", subtitle,
}: {
  tasks: TaskView[]; linkType: "partner" | "campaign" | "event" | "tool"; linkId: string; people: Person[]; canAssign: boolean; meId: string;
  businessId?: string | null; title?: string; subtitle?: string;
}) {
  const open = tasks.filter((t) => t.state !== "done" && t.state !== "cancelled").sort(byUrgency);
  const closed = tasks.filter((t) => t.state === "done" || t.state === "cancelled");
  return (
    <Card>
      <CardHeader title={title} icon={<ListChecks size={16} />} tile="blue" subtitle={subtitle ?? `${open.length} open · ${closed.length} done`} />
      <div className="border-t border-line">
        {tasks.length === 0 ? <Empty title="No tasks yet" /> : <TaskList tasks={[...open, ...closed]} compact />}
      </div>
      <details className="border-t border-line px-6 py-4">
        <summary className="cursor-pointer text-sm font-semibold text-accent">+ Add a task</summary>
        <ActionForm action={createLinkedTask} resetOnSuccess className="mt-3 space-y-3">
          {hidden("link_type", linkType)}
          {hidden("link_id", linkId)}
          {businessId && hidden("business_id", businessId)}
          <Field label="Task" htmlFor={`lt-title-${linkId}`}>
            <input id={`lt-title-${linkId}`} name="title" required maxLength={300} className={inputClass} placeholder="What needs doing" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Due" htmlFor={`lt-due-${linkId}`}>
              <input id={`lt-due-${linkId}`} name="due_date" type="date" className={inputClass} />
            </Field>
            <Field label="Owner" htmlFor={`lt-owner-${linkId}`} hint={canAssign ? undefined : "Assigned to you."}>
              <select id={`lt-owner-${linkId}`} name="owner_person_id" disabled={!canAssign} defaultValue={meId} className={inputClass}>
                <PersonOptions people={people} />
              </select>
            </Field>
          </div>
          <SubmitButton size="sm">Add task</SubmitButton>
        </ActionForm>
      </details>
    </Card>
  );
}

/** Number or a dash for unknown. Unknown is never shown as zero. */
export function n(v: number | null | undefined) {
  return v == null ? "—" : v.toLocaleString("en-US");
}
export function rate(v: number | null | undefined) {
  return v == null ? "—" : `${Math.round(v * 1000) / 10}%`;
}

/** Deals whose source is this campaign, workshop, partner or event (only the ones the viewer may see). */
export function CreditedDeals({ deals, href, what }: { deals: OpportunityView[]; href: string; what: string }) {
  const won = deals.filter((d) => d.stage === "won").length;
  return (
    <Card>
      <CardHeader title="Deals credited" icon={<Handshake size={16} />} tile="violet" subtitle={`${deals.length} deal${deals.length === 1 ? "" : "s"} · ${won} won. Set on the deal under "Where it came from".`} />
      {deals.length === 0 ? (
        <Empty title="None yet">When a deal comes from this {what}, pick it on the deal so it shows here.</Empty>
      ) : (
        <div className="grid gap-3 border-t border-line p-4 sm:grid-cols-2">
          {deals.slice(0, 6).map((d) => <DealCard key={d.id} o={d} showStage />)}
        </div>
      )}
      {deals.length > 6 && (
        <div className="border-t border-line px-6 py-3 text-sm">
          <Link href={href} className="font-semibold text-accent hover:underline">See all {deals.length} on the Sales board</Link>
        </div>
      )}
    </Card>
  );
}
