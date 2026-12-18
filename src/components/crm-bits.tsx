import Link from "next/link";
import { CalendarClock, CircleAlert } from "lucide-react";
import { Avatar, Badge, cn } from "./ui";
import { ACCOUNT_STATUS, CONSENT, ENGAGEMENT_STATUS, HEALTH, PAYMENT_STATUS, STAGE, type AccountStatus, type Consent, type EngagementStatus, type Health, type PaymentStatus, type Stage } from "@/lib/crm-labels";
import { dateTime, relativeDue } from "@/lib/format";
import type { Person } from "@/lib/data";
import type { OpportunityView } from "@/lib/crm";

export function StageBadge({ stage }: { stage: Stage }) {
  const s = STAGE[stage];
  return <Badge tone={s.tone} title={s.hint}>{s.label}</Badge>;
}
export function AccountStatusBadge({ status }: { status: AccountStatus }) {
  const s = ACCOUNT_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function HealthBadge({ health }: { health: Health | null }) {
  if (!health) return <Badge tone="muted" title="Not assessed yet">Health unknown</Badge>;
  const h = HEALTH[health];
  return <Badge tone={h.tone}>{h.label}</Badge>;
}
export function ConsentBadge({ consent }: { consent: Consent }) {
  const c = CONSENT[consent];
  return <Badge tone={c.tone}>{c.label}</Badge>;
}
export function EngagementBadge({ status }: { status: EngagementStatus }) {
  const e = ENGAGEMENT_STATUS[status];
  return <Badge tone={e.tone}>{e.label}</Badge>;
}
export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const p = PAYMENT_STATUS[status];
  return <Badge tone={p.tone}>{p.label}</Badge>;
}

export function money(v: number | null | undefined, currency = "USD") {
  if (v === null || v === undefined) return "—";
  const s = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v % 1 ? 2 : 0 }).format(v);
  return currency === "USD" ? s : `${currency} ${s.replace("$", "")}`;
}

export function PersonOptions({ people, roles }: { people: Person[]; roles?: string[] }) {
  const list = people.filter((p) => p.status !== "revoked" && (!roles || roles.includes(p.role)));
  return (
    <>
      {list.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
          {p.title ? ` · ${p.title}` : ""}
        </option>
      ))}
    </>
  );
}

/** A compact deal card for the pipeline board and lists. */
export function DealCard({ o, showStage }: { o: OpportunityView; showStage?: boolean }) {
  const due = o.next_step_due ? relativeDue(o.next_step_due) : null;
  return (
    <Link
      href={`/sales/${o.id}`}
      className="block rounded-2xl border border-line bg-surface p-4 shadow-[var(--shadow-card)] transition-all hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[var(--shadow-pop)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="eyebrow text-faint">{o.key}</div>
          <div className="mt-1 truncate text-[14px] font-bold text-ink">{o.account?.name ?? "Customer hidden"}</div>
          <div className="truncate text-xs text-muted">{o.offerName}</div>
        </div>
        <span title={o.owner?.name ?? "Unassigned"}>
          <Avatar name={o.owner?.name ?? "?"} size={24} />
        </span>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {showStage && <StageBadge stage={o.stage} />}
        <span className="tabular text-[13px] font-bold text-ink">{o.quoted_amount === null ? <span className="font-medium text-faint">No quote</span> : money(o.quoted_amount, o.currency)}</span>
        {o.no_shows > 0 && <Badge tone="warn">{o.no_shows} no-show{o.no_shows > 1 ? "s" : ""}</Badge>}
      </div>
      {o.stage === "booked" && o.call_at && (
        <div className={cn("mt-2 flex items-center gap-1.5 text-xs", o.callMissing ? "font-semibold text-danger" : "text-muted")}>
          {o.callMissing ? <CircleAlert size={13} /> : <CalendarClock size={13} />}
          {o.callMissing ? `Outcome missing · call was ${dateTime(o.call_at)}` : `Call ${dateTime(o.call_at)}`}
        </div>
      )}
      {o.next_step && o.stage !== "won" && o.stage !== "lost" && (
        <div className="mt-2 text-xs text-muted">
          <span className="text-ink-3">Next:</span> {o.next_step}
          {due && <span className={cn("ml-1", due.tone === "danger" ? "font-semibold text-danger" : "text-faint")}>· {due.label}</span>}
        </div>
      )}
    </Link>
  );
}

export function KeyValue({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <dt className="text-xs font-semibold text-faint">{i.label}</dt>
          <dd className="mt-0.5 truncate text-sm text-text">{i.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
